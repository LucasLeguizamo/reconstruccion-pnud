// Vigía de prensa (PARAMETROS §27): solo noticias con URL vista en la búsqueda, orden público de selección, texto de la
// alerta y anexo de prensa en la PQR. Sin red ni base: el cliente de Claude es falso.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { buscadorClaude, depurar, type Hallazgo } from "../lib/vigia/prensa.ts";
import { detallePrensa, diaColombia, elegir, horaColombia, type Candidato } from "../lib/vigia/reglas.ts";
import { rastrosPii, redactar, type Hechos } from "../lib/pqr/borrador.ts";

const nota = (url: string, relacion = "MISMO_CONTRATISTA") => ({ titulo: `Título ${url}`, url, medio: "El Medio", fecha: "2026-11-02", resumen: "Informa que…", relacion });

test("depurar descarta URLs que no salieron de la búsqueda, repetidas o con relación inválida", () => {
  const r = depurar([
    nota("https://www.eltiempo.com/colombia/nota-1"),
    nota("https://eltiempo.com/colombia/nota-1/"),            // la misma, sin www y con barra
    nota("https://inventada.co/no-existe"),                   // el modelo la «recordó»: no estaba en los resultados
    nota("https://semana.com/x", "CULPABLE"),
    nota("https://lapatria.com/y", "CONTEXTO"),
  ], ["https://eltiempo.com/colombia/nota-1", "https://semana.com/x", "https://www.lapatria.com/y"], "Hay notas.");
  assert.deepEqual(r.noticias.map((x) => x.url), ["https://www.eltiempo.com/colombia/nota-1", "https://lapatria.com/y"]);
  assert.equal(r.descartadas, 3);
  assert.equal(r.relacion, "RESPALDA");
});

test("solo contexto no respalda; nada es SIN_NOTICIAS; basura no rompe", () => {
  assert.equal(depurar([nota("https://a.co/1", "CONTEXTO")], ["https://a.co/1"], "").relacion, "CONTEXTO");
  assert.equal(depurar([], ["https://a.co/1"], "").relacion, "SIN_NOTICIAS");
  assert.equal(depurar("no es lista", [], "").relacion, "SIN_NOTICIAS");
  assert.equal(depurar([{ url: "javascript:alert(1)", relacion: "MISMO_HECHO" }], ["javascript:alert(1)"], "").noticias.length, 0);
});

const cand = (o: Partial<Candidato>): Candidato => ({ origen: "RECHAZO", origen_id: "x", emergencia: "Sismo", municipio: "", rubro: "ALI", que_paso: "",
  regla: "D1", contratista: "", nit: "", fecha: "2026-12-01", monto: 0, grave: true, ...o });

test("elegir: graves primero, después monto, después el más reciente; respeta el tope", () => {
  const r = elegir([
    cand({ origen_id: "rep-leve", origen: "REPORTE", grave: false, monto: 9e9 }),
    cand({ origen_id: "chico", monto: 1e6 }),
    cand({ origen_id: "grande", monto: 5e8 }),
    cand({ origen_id: "grande-nuevo", monto: 5e8, fecha: "2026-12-05" }),
  ], 3);
  assert.deepEqual(r.map((x) => x.origen_id), ["grande-nuevo", "grande", "chico"]);
  assert.deepEqual(elegir([cand({})], 0), []);
});

test("hora y día de Colombia (UTC−5)", () => {
  const d = new Date("2026-12-14T04:30:00Z");
  assert.equal(diaColombia(d), "2026-12-13");
  assert.equal(horaColombia(d), 23);
  assert.equal(horaColombia(new Date("2026-12-14T11:00:00Z")), 6);
});

test("la alerta PRENSA cita medio, fecha y título de las noticias directas, sin la palabra corrupto", () => {
  const h = cand({ contratista: "Obras SAS", municipio: "Armenia" });
  const t = detallePrensa(h, [nota("https://a.co/1") as never, nota("https://b.co/2", "CONTEXTO") as never]);
  assert.match(t, /^1 noticia\(s\) de prensa sobre el proveedor Obras SAS relacionadas con la regla D1 en Armenia: El Medio \(2026-11-02\): «Título https:\/\/a\.co\/1»$/);
  assert.doesNotMatch(t, /corrup/i);
});

const H: Hechos = {
  pqr_id: "pqr-1", base_url: "https://control.example", emergencia: { id: "e1", nombre: "Sismo", declaratoria: "2026-10-01 00:00:00" },
  origen: "RECHAZO", origen_id: "ev-1", regla: "D1", nombre_regla: "Factura duplicada", nivel: "BLOQUEA", ts: "2026-11-01 10:00:00",
  descripcion: "Factura repetida.", valor: null, umbral: null, unidad: "", tipo_intentado: "PAGO", monto: 1e7, rubro: "ALI",
  asignacion_id: "", factura_id: "", factura_numero: "", proveedor: null, parametros: [], eventos: [], destinatario: "Contraloría General de la República",
  canal: "https://denuncie.contraloria.gov.co", preparada: "2026-12-13",
};

test("la PQR lleva las noticias como anexo y como contexto, no como prueba", () => {
  assert.doesNotMatch(redactar(H), /Medios de comunicación|búsqueda de prensa/);
  const t = redactar({ ...H, prensa: { fecha: "2026-12-13", noticias: [nota("https://eltiempo.com/n1")] } });
  assert.match(t, /3\.6\. Medios de comunicación publicaron 1 noticia\(s\).*no como prueba del hecho/);
  assert.match(t, /Noticias encontradas por la búsqueda de prensa del 2026-12-13.*\n\s+El Medio · 2026-11-02 · Título https:\/\/eltiempo\.com\/n1 · https:\/\/eltiempo\.com\/n1/);
  assert.deepEqual(rastrosPii(t), []);
});

const hallazgo: Hallazgo = { origen: "RECHAZO", origen_id: "ev-1", emergencia: "Sismo", municipio: "Armenia", rubro: "ALI", que_paso: "Rechazo",
  regla: "D1", contratista: "Obras SAS", nit: "900", fecha: "2026-12-01", monto: 1e7 };

test("buscadorClaude: une las URLs de los resultados, sigue un pause_turn y descarta lo no visto", async () => {
  const llamadas: unknown[] = [];
  const respuestas = [
    { stop_reason: "pause_turn", content: [{ type: "web_search_tool_result", content: [{ type: "web_search_result", url: "https://eltiempo.com/n1", title: "a" }] }] },
    { stop_reason: "end_turn", content: [
      { type: "web_search_tool_result", content: { type: "web_search_tool_result_error", error_code: "max_uses_exceeded" } },
      { type: "text", text: JSON.stringify({ noticias: [nota("https://eltiempo.com/n1"), nota("https://falsa.co/x")], conclusion: "Una nota." }) },
    ] },
  ];
  const falso = { beta: { messages: { create: async (b: unknown) => { llamadas.push(b); return respuestas.shift(); } } } } as unknown as Anthropic;
  const r = await buscadorClaude(falso).buscar(hallazgo, { busquedas_max: 2, noticias_dias: 30 });
  assert.equal(llamadas.length, 2);
  assert.deepEqual(r.noticias.map((x) => x.url), ["https://eltiempo.com/n1"]);
  assert.equal(r.descartadas, 1);
  const b = llamadas[0] as { tools: { type: string; max_uses: number }[]; messages: { content: string }[] };
  assert.equal(b.tools[0].type, "web_search_20260209");
  assert.equal(b.tools[0].max_uses, 2);
  assert.match(b.messages[0].content, /"contratista": "Obras SAS"/);
});

test("sin ANTHROPIC_API_KEY el buscador avisa qué falta", () => {
  const antes = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try { assert.throws(() => buscadorClaude(), /Falta ANTHROPIC_API_KEY/); }
  finally { if (antes !== undefined) process.env.ANTHROPIC_API_KEY = antes; }
});
