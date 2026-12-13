// Arnés de Jev (lib/jev): validación de respuestas, composición determinista y métricas. Sin red. Correr: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { preguntar, validar, ErrorJev } from "../lib/jev/client.ts";
import { PREGUNTAS, composicion, ATRIBUTOS, caso } from "../lib/jev/comparabilidad.ts";
import * as vinc from "../lib/jev/vinculacion.ts";
import { metricas } from "../lib/jev/arnes.ts";

const ans = (choice: string, p = 1) => ({ type: "choice" as const, choice, confidence: p, probabilities: { COINCIDE: 0, DIFIERE: 0, INSUFICIENTE: 0, [choice]: p, ...(p < 1 ? { INSUFICIENTE: choice === "INSUFICIENTE" ? p : 1 - p } : {}) } });
const todos = (c: string, p = 1) => Object.fromEntries(ATRIBUTOS.map((a) => [a, ans(c, p)])) as Record<(typeof ATRIBUTOS)[number], ReturnType<typeof ans>>;

test("composición: INSUFICIENTE manda a revisión aunque el resto coincida; DIFIERE → NO_COMPARABLE", () => {
  assert.equal(composicion(todos("COINCIDE")).recomendacion, "CANDIDATO_COMPARABLE");
  assert.equal(composicion({ ...todos("COINCIDE"), entrega: ans("INSUFICIENTE") }).recomendacion, "REQUIERE_REVISION");
  assert.equal(composicion({ ...todos("COINCIDE"), modalidad: ans("DIFIERE") }).recomendacion, "NO_COMPARABLE");
  assert.equal(composicion({ ...todos("DIFIERE"), servicios: ans("INSUFICIENTE") }).recomendacion, "REQUIERE_REVISION");
});

test("composición: con umbral, una coincidencia poco probable no se acepta", () => {
  const r = composicion(todos("COINCIDE", 0.6), 0.8);
  assert.equal(r.recomendacion, "REQUIERE_REVISION");
  assert.match(r.motivos[0], /p=0.60 < 0.8/);
});

test("validar: respuesta parcial, opción ajena o probabilidades que no suman 1 son error", () => {
  const ok = { model: "jev-1.14.0", usage: { input_tokens: 1, output_tokens: 1 }, answers: todos("COINCIDE") };
  assert.equal(validar(PREGUNTAS, ok).modelo, "jev-1.14.0");
  assert.throws(() => validar(PREGUNTAS, { ...ok, answers: { especificacion: ans("COINCIDE") } }), ErrorJev);
  assert.throws(() => validar(PREGUNTAS, { ...ok, answers: { ...todos("COINCIDE"), modalidad: ans("SI") } }), /no permitida/);
  const mal = { ...ans("COINCIDE"), probabilities: { COINCIDE: 0.9, DIFIERE: 0.5, INSUFICIENTE: 0 } };
  assert.throws(() => validar(PREGUNTAS, { ...ok, answers: { ...todos("COINCIDE"), entrega: mal } }), /suman/);
});

test("preguntar: sin key no llama; 401 no se reintenta; 429 sí, una vez", async () => {
  await assert.rejects(preguntar({}, PREGUNTAS, { key: "" }), /desactivado/);
  let n = 0;
  const f401 = (async () => { n++; return new Response("x", { status: 401 }); }) as typeof fetch;
  await assert.rejects(preguntar({}, PREGUNTAS, { key: "k", fetcher: f401 }), (e: ErrorJev) => e.status === 401);
  assert.equal(n, 1);
  n = 0;
  const body = { model: "jev-1.14.0", usage: { input_tokens: 1, output_tokens: 1 }, answers: todos("COINCIDE") };
  const f429 = (async () => (++n === 1 ? new Response("", { status: 429 }) : Response.json(body))) as typeof fetch;
  assert.equal((await preguntar({}, PREGUNTAS, { key: "k", fetcher: f429 })).modelo, "jev-1.14.0");
  assert.equal(n, 2);
});

test("métricas: un par no comparable aceptado cuenta como error grave", () => {
  const esperado = { especificacion: "DIFIERE", modalidad: "COINCIDE", presentacion: "COINCIDE", servicios: "COINCIDE", entrega: "COINCIDE" } as const;
  const m = metricas(caso, [{ id: "x", esperado }], [{ id: "x", answers: todos("COINCIDE") }]);
  assert.equal(m.recomendacion.aceptaIndebido, 1);
  assert.equal(m.atributos.especificacion.aciertos, 0);
  assert.equal(m.fallos.length, 1);
});

test("evaluarComparabilidad: siempre OBSERVACION y sin efecto operativo; la recomendación sale del código", async () => {
  const falso = (async () => ({ modelo_pedido: "m", modelo: "m", answers: { ...todos("COINCIDE"), modalidad: ans("DIFIERE") }, usage: { input_tokens: 1, output_tokens: 1 }, latencia_ms: 1 })) as never;
  const { evaluarComparabilidad } = await import("../lib/jev/comparabilidad.ts");
  const r = await evaluarComparabilidad({ a: { descripcion: "x" }, b: { descripcion: "x" } }, { preguntar: falso });
  assert.equal(r.modo, "OBSERVACION");
  assert.equal(r.efecto_operativo, "NINGUNO");
  assert.equal(r.recomendacion, "NO_COMPARABLE");
});

test("vinculación: cada relación da su prioridad; bajo umbral va a revisión; nunca toca puntos", () => {
  const r = (choice: string, p = 0.9) => ({ relacion: { choice, probabilities: { [choice]: p } } });
  assert.equal(vinc.componer(r("FUNCIONAMIENTO")).recomendacion, "PRIORIDAD_ALTA");
  assert.equal(vinc.componer(r("OTRO_EVENTO")).recomendacion, "REVISAR_REGIMEN");
  assert.equal(vinc.componer(r("GENERICO_RIESGO")).recomendacion, "REVISAR_ESTUDIOS_PREVIOS");
  assert.equal(vinc.componer(r("ATENCION_DESASTRE")).recomendacion, "CONEXIDAD_PLAUSIBLE");
  assert.equal(vinc.componer(r("ATENCION_DESASTRE", 0.55), 0.8).recomendacion, "REQUIERE_REVISION");
  assert.deepEqual(vinc.caso.opciones, ["ATENCION_DESASTRE", "OTRO_EVENTO", "GENERICO_RIESGO", "FUNCIONAMIENTO"]);
  const m = metricas(vinc.caso, [{ id: "y", esperado: { relacion: "FUNCIONAMIENTO" } }], [{ id: "y", answers: { relacion: { type: "choice", choice: "ATENCION_DESASTRE", confidence: 0.9, probabilities: { ATENCION_DESASTRE: 0.9, OTRO_EVENTO: 0, GENERICO_RIESGO: 0, FUNCIONAMIENTO: 0.1 } } } }]);
  assert.equal(m.recomendacion.aceptaIndebido, 1);
});

test("proveedor: mismo contrato, otra URL y otra key; proveedor desconocido es error", async () => {
  let url = "";
  const body = { model: "subq-snap-1.3", usage: { input_tokens: 1, output_tokens: 0 }, answers: todos("COINCIDE") };
  const f = (async (u: string) => { url = u; return Response.json(body); }) as unknown as typeof fetch;
  const r = await preguntar({}, PREGUNTAS, { proveedor: "subq", key: "k", fetcher: f });
  assert.equal(url, "https://api.subq.ai/v1/systemone");
  assert.equal(r.modelo_pedido, "subq-snap-1.3");
  await assert.rejects(preguntar({}, PREGUNTAS, { proveedor: "otro" as never, key: "k", fetcher: f }), /proveedor desconocido/);
});
