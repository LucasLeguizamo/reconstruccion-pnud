// Score del proveedor desde respuestas de Croma (lib/croma/senales.ts). Respuestas mínimas con la forma del OpenAPI de
// Croma (RuesEntityData, SecopProfileData); CI nunca llama a Croma. Parámetros = valores por defecto de PARAMETROS §5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anioExigible, decidir, evaluarSenales, normalizarNit, presupuesto, type Perfil, type PrmScore, type Rues } from "../lib/croma/senales.ts";
import { cost } from "../lib/croma/cliente.ts";
import { PII_PROHIBIDA } from "../lib/publico/redaccion.ts";

const PRM: PrmScore = { s1_dias: 90, s1_puntos: 30, s3_puntos: 15, s7_puntos: 40, s8_puntos: 100, score_alerta_min: 30, score_no_validado_min: 60 };
const HOY = new Date("2026-12-12T15:00:00Z");
const base = { prm: PRM, declaratoria: "2026-08-10", hoy: HOY, rues_as_of: "2026-12-12 15:00:00.000" };
const rues = (entity: NonNullable<Rues["entity"]>, related_parties: Rues["related_parties"] = []): Rues => ({ found: true, entity, related_parties });
const SANA = rues({ name: "EMPRESA SANA SAS", registration_status: "ACTIVA", registration_date: "2001-03-15", last_renewed_year: "2026", primary_activity: { code: "4711" } },
  [{ document_type: "CC", document_number: "1234", name: "PERSONA PRIVADA", role: "Representante Legal - Principal" }]);
const PERFIL_OK: Perfil = { as_of: "2026-12-10T05:00:00Z", found: true,
  supplier: { name: "EMPRESA SANA SAS", address: "Calle 1 # 2-3", phone: "3000000000", email: "x@y.co", legal_rep_name: "PERSONA PRIVADA" },
  as_contractor: { contracts: 420, sanctions: 0, sanction_records: [] } };
const por = (s: ReturnType<typeof evaluarSenales>, c: string) => s.find((x) => x.codigo === c)!;

test("empresa sana: S1–S8 en orden, score 0 → VALIDADO, señales no evaluadas lo dicen", () => {
  const s = evaluarSenales({ ...base, rues: SANA, perfil: PERFIL_OK });
  assert.deepEqual(s.map((x) => x.codigo), ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"]);
  assert.deepEqual(decidir(s, PRM), { score: 0, estado: "VALIDADO" });
  assert.equal(por(s, "S1").valor_num, 9279);
  assert.match(por(s, "S1").detalle, /Matrícula 2001-03-15: 9\.279 días antes de la declaratoria \(no dispara: umbral < 90 días\) \(RUES vía Croma, al 2026-12-12\)/);
  assert.match(por(s, "S7").detalle, /ACTIVA y renovada para 2026 \(exigible 2026\)/);
  for (const c of ["S2", "S4", "S5", "S6"]) { assert.equal(por(s, c).evaluada, false); assert.match(por(s, c).detalle, /^No evaluada: /); }
  assert.match(por(s, "S8").detalle, /Contraloría y Procuraduría no se consultaron/);
});

test("S1: matrícula < 90 días antes de la declaratoria (o después) dispara 30 → VALIDADO_CON_ALERTA", () => {
  const nueva = rues({ ...SANA.entity, registration_date: "2026-07-29" });
  const s = evaluarSenales({ ...base, rues: nueva, perfil: PERFIL_OK });
  assert.equal(por(s, "S1").puntos, 30);
  assert.equal(por(s, "S1").valor_num, 12);
  assert.deepEqual(decidir(s, PRM), { score: 30, estado: "VALIDADO_CON_ALERTA" });
  const despues = evaluarSenales({ ...base, rues: rues({ ...SANA.entity, registration_date: "2026-08-20" }), perfil: PERFIL_OK });
  assert.match(por(despues, "S1").detalle, /10 días después de la declaratoria/);
  // exactamente 90 días: no dispara (< 90)
  assert.equal(por(evaluarSenales({ ...base, rues: rues({ ...SANA.entity, registration_date: "2026-05-12" }), perfil: PERFIL_OK }), "S1").disparada, false);
});

test("S7: cancelada, no renovada o sin matrícula dispara 40; hasta el 31 de marzo basta el año anterior", () => {
  const cancelada = evaluarSenales({ ...base, rues: rues({ ...SANA.entity, registration_status: "CANCELADA", cancellation_date: "2025-02-01", cancellation_reason: "CANCELADA POR DEPURACION" }), perfil: PERFIL_OK });
  assert.equal(por(cancelada, "S7").puntos, 40);
  assert.match(por(cancelada, "S7").detalle, /matrícula CANCELADA desde 2025-02-01 \(CANCELADA POR DEPURACION\)/);
  const atrasada = evaluarSenales({ ...base, rues: rues({ ...SANA.entity, last_renewed_year: "2025" }), perfil: PERFIL_OK });
  assert.match(por(atrasada, "S7").detalle, /renovada por última vez para 2025; exigible 2026/);
  assert.equal(anioExigible(new Date("2026-03-31T12:00:00Z")), 2025);
  assert.equal(anioExigible(new Date("2026-04-01T00:00:00Z")), 2026);
  const sin = evaluarSenales({ ...base, rues: { found: false, entity: null }, perfil: PERFIL_OK });
  assert.equal(por(sin, "S7").puntos, 40);
  assert.equal(por(sin, "S1").evaluada, false);
  assert.deepEqual(decidir(sin, PRM), { score: 40, estado: "VALIDADO_CON_ALERTA" });
});

test("S8 sanción SECOP = 100 → NO_VALIDADO; S3 sin contratos = 15; el score se topa en 100", () => {
  const perfil: Perfil = { ...PERFIL_OK, as_contractor: { contracts: 0, sanctions: 2, sanction_records: [{ entity: "ALCALDIA X", resolution_number: "045", final_date: "2024-05-02" }] } };
  const s = evaluarSenales({ ...base, rues: rues({ ...SANA.entity, registration_date: "2026-08-01" }), perfil });
  assert.equal(por(s, "S8").puntos, 100);
  assert.match(por(s, "S8").detalle, /2 multas o sanciones en SECOP, p\. ej\. ALCALDIA X resolución 045 en firme 2024-05-02/);
  assert.equal(por(s, "S3").puntos, 15);
  assert.deepEqual(decidir(s, PRM), { score: 100, estado: "NO_VALIDADO" });
});

test("ninguna señal lleva PII de RUES/SECOP (rep. legal, teléfono, email, dirección)", () => {
  const s = JSON.stringify(evaluarSenales({ ...base, rues: SANA, perfil: PERFIL_OK }));
  for (const dato of ["PERSONA PRIVADA", "3000000000", "x@y.co", "Calle 1"]) assert.ok(!s.includes(dato), dato);
  assert.ok(PII_PROHIBIDA.includes("response_json" as never), "croma_cache.response_json es PII y no sale por /api/v1");
});

test("presupuesto: no llama si pasaría el tope; costos del OpenAPI (dataset 1, live 10)", () => {
  assert.equal(presupuesto(989, 11, 1000).ok, true);
  const no = presupuesto(995, 10, 1000);
  assert.equal(no.ok, false);
  assert.match(no.motivo, /van 995 de 1000 \(croma_creditos_tope_demo\) y esta consulta cuesta 10; no se llamó a Croma/);
  assert.equal(cost("/co/secop/profile/v1"), 1);
  assert.equal(cost("/co/rues/entity-by-nit/v1"), 10);
});

test("NIT: dígitos sin DV", () => {
  assert.equal(normalizarNit("890.900.608-9"), "890900608");
  assert.equal(normalizarNit(" 890900608 "), "890900608");
  assert.equal(normalizarNit("abc"), null);
  assert.equal(normalizarNit("12"), null);
});
