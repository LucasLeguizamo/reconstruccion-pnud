// Arnés de evaluación de Jev (docs/JEV.md, PARAMETROS §15): corre el corpus etiquetado de comparabilidad contra el
// modelo fijado y deja un informe reproducible (modelo devuelto, hash del corpus y de las preguntas, respuestas crudas).
// Modo OBSERVACION: no escribe en ClickHouse ni toca el libro.
//
// Uso (desde web/):
//   node scripts/evaluar-jev.ts [--corpus test/fixtures/jev-comparabilidad.json] [--prob-min 0.8] [--solo carpa-igual]
//   node scripts/evaluar-jev.ts --recalcular <respuestas.json> [--prob-min 0.8]   # re-mide sin llamar al modelo
// Lee ../.env o $ENV_FILE (TYPESAFE_API_KEY o JEV_KEY; TYPESAFE_MODEL opcional).
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env")); } catch {}
const { preguntar } = await import("../lib/jev/client.ts");
const { PREGUNTAS, VERSION_PREGUNTAS, estado } = await import("../lib/jev/comparabilidad.ts");
const { metricas } = await import("../lib/jev/arnes.ts");
type Corrida = import("../lib/jev/arnes.ts").Corrida;

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : undefined; };
const corpusRuta = resolve(import.meta.dirname, "..", opt("corpus") ?? "test/fixtures/jev-comparabilidad.json");
const probMin = opt("prob-min") ? Number(opt("prob-min")) : undefined;
const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

const crudo = readFileSync(corpusRuta, "utf8");
const corpus = JSON.parse(crudo) as { fuente: string; casos: (import("../lib/jev/arnes.ts").Caso & import("../lib/jev/comparabilidad.ts").Par)[] };
const casos = corpus.casos.filter((c) => !opt("solo") || c.id === opt("solo"));
const hashPreguntas = sha(JSON.stringify(PREGUNTAS));

let corridas: Corrida[];
let meta: { modelo_pedido: string; modelo: string; input_tokens: number; output_tokens: number; latencia_ms: number[] };
const recalc = opt("recalcular");
if (recalc) {
  const prev = JSON.parse(readFileSync(resolve(recalc), "utf8"));
  if (prev.hash_preguntas !== hashPreguntas) console.warn(`aviso: las preguntas cambiaron (${prev.hash_preguntas} → ${hashPreguntas}); re-mide la política, no las preguntas nuevas`);
  ({ corridas, meta } = prev);
} else {
  corridas = [];
  meta = { modelo_pedido: "", modelo: "", input_tokens: 0, output_tokens: 0, latencia_ms: [] };
  for (const c of casos) { // ponytail: secuencial (jev_concurrencia_max = 2 no hace falta para 14 casos)
    const r = await preguntar(estado(c), PREGUNTAS);
    corridas.push({ id: c.id, answers: r.answers as Corrida["answers"] });
    Object.assign(meta, { modelo_pedido: r.modelo_pedido, modelo: r.modelo });
    meta.input_tokens += r.usage.input_tokens; meta.output_tokens += r.usage.output_tokens; meta.latencia_ms.push(r.latencia_ms);
    process.stdout.write(".");
  }
  console.log();
}

const m = metricas(casos, corridas, probMin);
const fecha = new Date().toISOString().slice(0, 10);
const pct = (a: number, n: number) => (n ? `${((100 * a) / n).toFixed(0)} %` : "—");
const lat = [...meta.latencia_ms].sort((a, b) => a - b);
const informe = `# Evaluación de Jev — comparabilidad (${fecha})

Modo **OBSERVACION**: ninguna salida cambia la cohorte ni el libro. Corpus \`${corpus.fuente}\`, ${m.n} pares.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | \`${meta.modelo_pedido}\` → \`${meta.modelo}\` |
| Preguntas | \`${VERSION_PREGUNTAS}\` (sha ${hashPreguntas}) |
| Corpus | \`${corpusRuta.slice(RAIZ.length + 1)}\` (sha ${sha(crudo)}) |
| Umbral de probabilidad (\`--prob-min\`) | ${probMin ?? "sin fijar (PARAMETROS §15)"} |
| Tokens entrada / salida | ${meta.input_tokens} / ${meta.output_tokens} |
| Latencia p50 / máx | ${lat[Math.floor(lat.length / 2)] ?? "—"} ms / ${lat.at(-1) ?? "—"} ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
${Object.entries(m.atributos).map(([a, s]) => `| ${a} | ${s.aciertos}/${s.n} (${pct(s.aciertos, s.n)}) | ${s.brier.toFixed(3)} |`).join("\n")}

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | ${m.recomendacion.aciertos}/${m.n} (${pct(m.recomendacion.aciertos, m.n)}) |
| **Acepta un par no comparable** (error grave) | ${m.recomendacion.aceptaNoComparable} |
| Descarta un par comparable | ${m.recomendacion.descartaComparable} |
| Deriva a revisión humana | ${m.recomendacion.revision} |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
${m.calibracion.map((b) => `| [${b.desde}, ${Math.min(b.hasta, 1)}${b.hasta > 1 ? "]" : ")"} | ${b.n} | ${pct(b.aciertos, b.n)} |`).join("\n")}

## Fallos

${m.fallos.length ? m.fallos.map((f) => `- ${f}`).join("\n") : "Ninguno."}

Corpus sintético y chico: sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
`;

const dir = resolve(RAIZ, "docs/evaluaciones");
mkdirSync(dir, { recursive: true });
const base = resolve(dir, `jev-comparabilidad-${fecha}`);
writeFileSync(`${base}.md`, informe);
if (!recalc) writeFileSync(`${base}.json`, JSON.stringify({ hash_preguntas: hashPreguntas, meta, corridas }, null, 1));
console.log(informe);
console.log(`→ ${base}.md`);
