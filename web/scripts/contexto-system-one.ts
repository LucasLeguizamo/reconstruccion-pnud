// Prueba de contexto largo para System One (ADR 0020): documento denso (normativa, parámetros, auditoría y control de precios,
// ~54k tokens, 48 secciones sin título) y preguntas Choice que eligen la sección que responde o NO_CONSTA. Compara Jev
// (con y sin el header TypeSafe-Danger-Zone-Long-Context) con SubQ Snap. Ojo: en Jev cada corrida gasta ~55k tokens del tope
// diario de PARAMETROS §15; en Snap no tiene costo. Uso (desde web/): node scripts/contexto-system-one.ts [--solo snap]
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(import.meta.dirname, "../../.env")); } catch {}
const R = resolve(import.meta.dirname, "../../docs") + "/";
const solo = process.argv.includes("--solo") ? process.argv[process.argv.indexOf("--solo") + 1] : undefined;
const secciones: { f: string; titulo: string; texto: string }[] = [];
for (const f of ["NORMATIVA.md", "PARAMETROS.md", "AUDITORIA_CRISIS.md", "CONTROL_PRECIOS.md"])
  for (const parte of readFileSync(R + f, "utf8").split(/\n(?=## )/).slice(1)) secciones.push({ f, titulo: parte.split("\n")[0], texto: parte });
const etiqueta = (i: number) => `S${String(i + 1).padStart(2, "0")}`;
// Títulos fuera: la sección se identifica solo por su etiqueta, hay que leer el contenido.
const doc = secciones.map((s, i) => `--- [${etiqueta(i)}] ---\n${s.texto.split("\n").slice(1).join("\n")}`).join("\n\n");
const buscar = (re: RegExp) => secciones.map((s, i) => (re.test(s.texto) ? etiqueta(i) : null)).filter(Boolean);
const P: [string, string, RegExp | null][] = [
  ["timeout", "¿En qué sección se fija cuántos milisegundos se espera por intento al evaluador semántico externo?", /jev_timeout_ms/],
  ["hogares", "¿Qué sección trata los subsidios o ayudas económicas a familias afectadas, que quedan fuera de la demo?", /^## 4\. Apoyos a hogares/m],
  ["recibido", "¿Qué sección define el soporte que prueba que los bienes efectivamente llegaron antes de causar la factura?", /^## 6\. Constancia de recibido/m],
  ["creditos", "¿Qué sección fija el gasto máximo en la plataforma de datos públicos de terceros que se consulta por créditos?", /^## 11\. Croma/m],
  ["videos", "¿Qué sección regula los videos cortos que se publican para la ciudadanía?", /^## 19\. Píldoras/m],
  ["dos_actores", "¿Qué sección trata el caso de que dos organizaciones distintas paguen el mismo gasto?", /^## 9\. Gasto duplicado/m],
  ["salario", "¿Qué sección fija el salario del alcalde de Cali?", null],
  ["rues", "¿Qué sección explica la penalización a una empresa matriculada hace menos de 90 días que contrata en la emergencia?", /^## 5\. Proveedor atípico/m],
];
const criteria = Object.fromEntries([...secciones.map((_, i) => [etiqueta(i), `La sección marcada [${etiqueta(i)}] del documento.`]), ["NO_CONSTA", "Ninguna sección del documento lo dice."]]);
const questions = Object.fromEntries(P.map(([id, q]) => [id, { type: "choice", instructions: `${q} Lee el contenido de \`documento\`; responde con la etiqueta de la sección.`, criteria }]));
const esperado = Object.fromEntries(P.map(([id, , re]) => [id, re ? buscar(re) : ["NO_CONSTA"]]));
const PROV = {
  jev: { url: "https://api.typesafe.ai/v1/systemone", key: process.env.TYPESAFE_API_KEY ?? process.env.JEV_KEY, model: "jev-1.14.0" },
  snap: { url: "https://api.subq.ai/v1/systemone", key: process.env.SUBQ_API_KEY ?? process.env.SUBQ_KEY, model: "subq-snap-1.3" },
};
console.log(`documento: ${doc.length} caracteres, ${secciones.length} secciones; esperado:`, JSON.stringify(esperado));
for (const [nombre, p] of Object.entries(PROV).filter(([n]) => !solo || n === solo)) {
  for (const largo of [false, true]) {
    if (nombre === "snap" && largo) continue;
    const t0 = performance.now();
    const res = await fetch(p.url, { method: "POST", signal: AbortSignal.timeout(180000),
      headers: { authorization: `Bearer ${p.key}`, "content-type": "application/json", ...(largo ? { "TypeSafe-Danger-Zone-Long-Context": "true" } : {}) },
      body: JSON.stringify({ model: p.model, state: { documento: doc }, questions }) });
    const ms = Math.round(performance.now() - t0);
    if (!res.ok) { console.log(`${nombre}${largo ? "+largo" : ""}: HTTP ${res.status} ${(await res.text()).slice(0, 200)} (${ms} ms)`); continue; }
    const b = await res.json(); let ok = 0;
    const det = P.map(([id]) => { const a = b.answers[id]; const bien = esperado[id].includes(a.choice); ok += Number(bien); return `${id}:${a.choice}${bien ? "" : "✗"}(${a.probabilities[a.choice].toFixed(2)})`; });
    console.log(`${nombre}${largo ? "+largo" : ""} ${b.model}: ${ok}/${P.length} en ${ms} ms, ${b.usage.input_tokens} tokens\n  ${det.join(" ")}`);
  }
}
