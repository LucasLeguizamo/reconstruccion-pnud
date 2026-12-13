// Prioriza la revisión de A19 con Jev (lib/jev/vinculacion.ts): cada contrato de urgencia del DL 1420 cuyo objeto no
// nombra el sismo recibe una PRIORIDAD (FUNCIONAMIENTO → PRIORIDAD_ALTA, OTRO_EVENTO → REVISAR_REGIMEN, …).
// Modo OBSERVACION: no cambia puntos ni hallazgos; deja un informe para el auditor.
//
// Una llamada por objeto distinto (muchos contratos repiten objeto), de mayor a menor número de contratos, con
// presupuesto duro de tokens de entrada (PARAMETROS §15 jev_presupuesto_tokens_entrada_dia; descontá lo ya gastado en
// el día). Reanudable: las respuestas se guardan en docs/evaluaciones/jev-vinculacion-a19.cache.json y no se repiten.
//
// Uso (desde web/): node scripts/jev-vinculacion.ts [--presupuesto 100000] [--proveedor typesafe|subq] [--guardar]
// --guardar: además deja la corrida en evaluaciones_semanticas (append-only), una fila por contrato evaluado; es lo que
// leen /auditoria/a19 y /api/v1/contratos/auditoria/a19. Sale de la caché: no hace llamadas nuevas al modelo.
// La caché y el informe van por modelo: respuestas de Jev y de Snap nunca se mezclan en una misma corrida.
// Lee ../.env o $ENV_FILE (ClickHouse y TYPESAFE_API_KEY/JEV_KEY).
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
const { cliente } = await import("../lib/ch.ts");
const { preguntar, PROVEEDORES } = await import("../lib/jev/client.ts");
const { PREGUNTAS, VERSION_PREGUNTAS, estado, componer } = await import("../lib/jev/vinculacion.ts");
type RespuestaChoice = import("../lib/jev/client.ts").RespuestaChoice;

const args = process.argv.slice(2);
const i = args.indexOf("--presupuesto");
const presupuesto = i >= 0 ? Number(args[i + 1]) : 100_000; // jev_presupuesto_tokens_entrada_dia
const j = args.indexOf("--proveedor");
const proveedor = (j >= 0 ? args[j + 1] : process.env.JEV_PROVEEDOR ?? "typesafe") as import("../lib/jev/client.ts").Proveedor;
if (!PROVEEDORES[proveedor]) throw new Error(`--proveedor desconocido: ${proveedor}`);
const modelo = PROVEEDORES[proveedor].modelo();
const ESTIMADO_POR_LLAMADA = 1_000; // medido: ~940 tokens de entrada por objeto en el arnés; se reserva antes de llamar

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);
const cacheRuta = resolve(RAIZ, "docs/evaluaciones/jev-vinculacion-a19.cache.json");
const clave = (objeto: string) => sha(`${modelo}|${VERSION_PREGUNTAS}|${objeto}`);
type Entrada = { version: string; modelo: string; relacion: RespuestaChoice };
const cache: Record<string, Entrada> = existsSync(cacheRuta) ? JSON.parse(readFileSync(cacheRuta, "utf8")) : {};

// Misma población que A19 en db/queries/30_auditoria_reglas.sql.
const r = await cliente().query({
  query: `SELECT objeto, any(tipo_de_contrato) AS tipo, any(entidad_std) AS entidad, any(departamento_std_nombre) AS departamento,
                 toString(min(fecha_firma)) AS fecha_firma, count() AS n, sum(valor) AS valor, groupArray(id_contrato) AS ids
          FROM v_contratos_std WHERE crisis_estado = 'CANDIDATO' AND regimen = 'URGENCIA_MANIFIESTA_DL1420'
          GROUP BY objeto ORDER BY n DESC, valor DESC`,
  format: "JSONEachRow",
});
const grupos = (await r.json()) as { objeto: string; tipo: string; entidad: string; departamento: string; fecha_firma: string; n: string; valor: string; ids: string[] }[];

let gastado = 0, llamadas = 0;
for (const g of grupos) {
  const k = clave(g.objeto);
  if (cache[k]) continue;
  if (gastado + ESTIMADO_POR_LLAMADA > presupuesto) { console.log(`presupuesto alcanzado (${gastado}/${presupuesto} tokens): se para; correr de nuevo mañana`); break; }
  const res = await preguntar(estado({ ...g, fecha_firma: g.fecha_firma.slice(0, 10) }), PREGUNTAS, { proveedor });
  gastado += res.usage.input_tokens; llamadas++;
  cache[k] = { version: VERSION_PREGUNTAS, modelo: res.modelo, relacion: res.answers.relacion as RespuestaChoice };
  writeFileSync(cacheRuta, JSON.stringify(cache)); // persistir cada respuesta: una caída no repite inferencia pagada
  process.stdout.write(".");
}
console.log(`\n${llamadas} llamadas, ${gastado} tokens de entrada`);

// Informe: distribución por prioridad (contratos y valor) y la cola PRIORIDAD_ALTA / REVISAR_REGIMEN con su porqué.
const cop = (v: number) => `$${Math.round(v / 1e6).toLocaleString("es-CO")} M`;
const filas = grupos.map((g) => {
  const e = cache[clave(g.objeto)];
  const c = e ? componer({ relacion: e.relacion }) : null;
  return { ...g, n: Number(g.n), valor: Number(g.valor), e, prioridad: c?.recomendacion ?? "SIN_EVALUAR" };
});
const total = { n: filas.reduce((s, f) => s + f.n, 0), valor: filas.reduce((s, f) => s + f.valor, 0) };
const por = new Map<string, { objetos: number; n: number; valor: number }>();
for (const f of filas) { const x = por.get(f.prioridad) ?? { objetos: 0, n: 0, valor: 0 }; x.objetos++; x.n += f.n; x.valor += f.valor; por.set(f.prioridad, x); }
const ORDEN = ["PRIORIDAD_ALTA", "REVISAR_REGIMEN", "REVISAR_ESTUDIOS_PREVIOS", "CONEXIDAD_PLAUSIBLE", "SIN_EVALUAR"];
const cola = filas.filter((f) => f.prioridad === "PRIORIDAD_ALTA" || f.prioridad === "REVISAR_REGIMEN")
  .sort((a, b) => ORDEN.indexOf(a.prioridad) - ORDEN.indexOf(b.prioridad) || b.valor - a.valor);
const modelos = modelo;
const fecha = new Date().toISOString().slice(0, 10);
const recorta = (s: string) => { const t = s.split(/\s+/).join(" "); return t.length > 160 ? `${t.slice(0, 160)}…` : t; };

const informe = `# A19 priorizada con Jev (${fecha})

Población: contratos de urgencia del DL 1420 en la crisis cuyo objeto no nombra el sismo (regla A19, ${total.n} contratos, ${cop(total.valor)}).
Jev lee cada objeto y dice qué necesidad describe; el código lo convierte en prioridad de revisión. **Modo OBSERVACION:** A19 y sus puntos no cambian;
esto ordena la cola del auditor. Preguntas \`${VERSION_PREGUNTAS}\`, modelo \`${modelos}\`. Arnés de la pregunta: [jev-vinculacion](jev-vinculacion-${fecha}.md).

| Prioridad | Qué dijo Jev del objeto | Objetos | Contratos | Valor |
|---|---|---:|---:|---:|
${ORDEN.filter((p) => por.has(p)).map((p) => { const x = por.get(p)!; const que = { PRIORIDAD_ALTA: "gasto ordinario de la entidad (FUNCIONAMIENTO)", REVISAR_REGIMEN: "atribuye la necesidad a otro evento (OTRO_EVENTO)", REVISAR_ESTUDIOS_PREVIOS: "personal de gestión del riesgo sin actividad concreta (GENERICO_RIESGO)", CONEXIDAD_PLAUSIBLE: "acción concreta de atención de daños (ATENCION_DESASTRE)", SIN_EVALUAR: "pendiente por presupuesto" }[p]; return `| ${p} | ${que} | ${x.objetos} | ${x.n} (${((100 * x.n) / total.n).toFixed(0)} %) | ${cop(x.valor)} |`; }).join("\n")}

Etiquetas del arnés propuestas por desarrollo y probabilidades sin calibrar: cada fila es una **hipótesis para revisar**, no un hallazgo.
CONEXIDAD_PLAUSIBLE no prueba la conexidad: el objeto la sugiere y los estudios previos la tienen que sostener.

## Cola de revisión (PRIORIDAD_ALTA y REVISAR_REGIMEN, por valor)

| Prioridad | p | Contratos | Valor | Entidad | Objeto | Ejemplo |
|---|---:|---:|---:|---|---|---|
${cola.map((f) => `| ${f.prioridad} | ${(f.e!.relacion.probabilities[f.e!.relacion.choice] ?? 0).toFixed(2)} | ${f.n} | ${cop(f.valor)} | ${f.entidad.trim()} | ${recorta(f.objeto).replaceAll("|", "/")} | \`${f.ids[0]}\` |`).join("\n")}
`;
const base = resolve(RAIZ, `docs/evaluaciones/jev-vinculacion-a19-${fecha}${proveedor === "typesafe" ? "" : `-${proveedor}`}`);
// Sin llamadas nuevas el informe no cambia: no pisarlo (puede tener notas de revisión manual agregadas a mano).
const pisar = llamadas > 0 || !existsSync(`${base}.md`);
if (pisar) writeFileSync(`${base}.md`, informe);
if (pisar) writeFileSync(`${base}.json`, JSON.stringify(filas.map(({ ids, prioridad, e, n, valor }) => ({ ids, prioridad, n, valor, relacion: e?.relacion.choice ?? null, p: e ? e.relacion.probabilities[e.relacion.choice] : null })), null, 1));
console.log(informe.split("## Cola")[0]);

if (args.includes("--guardar")) {
  const ts = new Date().toISOString().replace("T", " ").replace("Z", "");
  const corrida_id = `vinculacion-${modelo}-${VERSION_PREGUNTAS}-${Date.now()}`;
  const values = filas.filter((f) => f.e).flatMap((f) => {
    const rel = f.e!.relacion;
    const c = componer({ relacion: rel });
    return f.ids.map((id_contrato) => ({
      corrida_id, ts, caso: "vinculacion", version_preguntas: VERSION_PREGUNTAS, proveedor, modelo: f.e!.modelo, id_contrato,
      objeto_hash: createHash("sha256").update(f.objeto).digest("hex").slice(0, 16), eleccion: rel.choice,
      probabilidad: rel.probabilities[rel.choice] ?? 0, probabilidades: rel.probabilities, prioridad: c.recomendacion, motivo: c.motivos.join("; "),
    }));
  });
  await cliente().insert({ table: "evaluaciones_semanticas", values, format: "JSONEachRow" });
  console.log(`evaluaciones_semanticas: ${values.length} filas, corrida ${corrida_id}`);
}
console.log(`→ ${base}.md`);
