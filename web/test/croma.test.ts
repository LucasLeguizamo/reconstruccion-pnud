// Score del proveedor desde respuestas de Croma (lib/croma/senales.ts). Respuestas mínimas con la forma del OpenAPI de
// Croma (RuesEntityData, SecopProfileData); CI nunca llama a Croma. Parámetros = valores por defecto de PARAMETROS §5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { anioExigible, decidir, evaluarSenales, normalizarNit, presupuesto, type Perfil, type PrmScore, type Rues } from "../lib/croma/senales.ts";
import { cost, createCroma } from "../lib/croma/cliente.ts";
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

// Reputación de los contratistas de la crisis (lib/croma/reputacion.ts, ADR 0023). Respuestas mínimas con la forma del OpenAPI.
import { alcance, antecedentes, antecedentesContratista, cedulaRepresentante, clavesVinculo, detalleContratista, detalleVinculos, hash, nitConsulta, sinDv, vinculos } from "../lib/croma/reputacion.ts";

test("reputación: la cédula del representante sale de RUES, luego Supersociedades, y nunca es el NIT", () => {
  assert.equal(cedulaRepresentante("900111222", rues(SANA.entity!, [{ document_type: "CC", document_number: "12.345.678", role: "Representante Legal - Principal" }]), null, PERFIL_OK), "12345678");
  const prop = { found: true, filing: { officers: [{ role: "legal_representative", document_type: "CEDULA DE CIUDADANIA", document_number: "55555555" }] } };
  assert.equal(cedulaRepresentante("900111222", { found: false }, prop, null), "55555555");
  const perfilNit = { ...PERFIL_OK, supplier: { ...PERFIL_OK.supplier, legal_rep_document: "900111222", legal_rep_document_type: "Cédula de Ciudadanía" } };
  assert.equal(cedulaRepresentante("900111222", { found: false }, null, perfilNit), null);
  // un revisor fiscal no es representante
  assert.equal(cedulaRepresentante("900111222", rues(SANA.entity!, [{ document_type: "CC", document_number: "99999999", role: "Revisor Fiscal - Principal" }]), null, null), null);
});

test("reputación: vínculos por representante, socio ≥ 5 %, teléfono y domicilio; uniones temporales fuera; sin PII en el texto", () => {
  const a = clavesVinculo("900000001", rues(SANA.entity!, [{ document_type: "CC", document_number: "12345678", role: "Representante Legal - Suplente" }]), null,
    { ...PERFIL_OK, supplier: { ...PERFIL_OK.supplier, phone: "(602) 300-0000", address: "Calle 1 # 2-3", city: "Cali" } }, 0.05);
  const b = clavesVinculo("9000000027", rues(SANA.entity!, [{ document_type: "CC", document_number: "12.345.678", role: "Representante Legal - Principal" }]), null, null, 0.05);
  const c = clavesVinculo("900000003", null, { found: true, filing: { shareholders: [{ document_number: "900000001", participation_pct: 60 }, { document_number: "77777777", participation_pct: 1 }] } },
    { ...PERFIL_OK, supplier: { ...PERFIL_OK.supplier, phone: "6023000000", address: "CALLE 1 NO 2-3", city: "CALI" } }, 0.05);
  const ut = clavesVinculo("900000004", rues(SANA.entity!, [{ document_type: "CC", document_number: "12345678", role: "Representante Legal" }]), null, null, 0.05);
  assert.equal(b.nit, "900000002");
  assert.equal(c.socio.length, 1); // el socio de 1 % no cuenta
  const v = vinculos([{ nit: "900000001", claves: a, asociativa: false }, { nit: "9000000027", claves: b, asociativa: false },
    { nit: "900000003", claves: c, asociativa: false }, { nit: "900000004", claves: ut, asociativa: true }]);
  assert.deepEqual(v.get("900000001"), [{ nit: "9000000027", tipos: ["representante legal"] }, { nit: "900000003", tipos: ["socio", "teléfono", "domicilio"] }]);
  assert.equal(v.has("900000004"), false);
  const txt = detalleVinculos(v.get("900000001")!);
  assert.equal(txt, "9000000027 (representante legal); 900000003 (socio, teléfono, domicilio)");
  assert.doesNotMatch(txt, /12345678|3000000|Calle/);
  assert.ok(!JSON.stringify(a).includes("12345678")); // solo hashes
  // marcadores de SECOP y teléfonos de relleno no son un domicilio ni un teléfono
  const nada = clavesVinculo("900000009", null, null, { ...PERFIL_OK, supplier: { ...PERFIL_OK.supplier, phone: "0000000", address: "No Provisto", city: "No Provisto" } }, 0.05);
  assert.deepEqual([nada.tel, nada.dir], [[], []]);
  // representante sin tipo de documento en RUES: cuenta como cédula si no tiene forma de NIT
  assert.equal(cedulaRepresentante("900111222", rues(SANA.entity!, [{ document_type: "", document_number: "87654321", role: "Representante Legal - Principal" }]), null, null), "87654321");
  assert.equal(a.rep[0], hash("12345678"));
});

test("reputación: antecedentes en firme (SECOP del NIT y del representante, Contraloría, Procuraduría) y alcance explícito", () => {
  assert.deepEqual(antecedentes({ sanNit: { total: 0, results: [] }, sanRep: null, fiscal: { is_fiscal_responsible: false }, disc: { has_records: false } }), []);
  const ant = antecedentes({
    sanNit: { total: 2, results: [{ entity: "ALCALDIA X", resolution_number: "045", final_date: "2024-05-02", value: 1500000 }] },
    sanRep: null,
    fiscal: { is_fiscal_responsible: true, records: [{ ruling_number: "F-1", ruling_date: "2020-01-01", amount: 10_000_000 }] },
    disc: { has_records: true, records: [{ category: "SANCIONES" }, { category: "SANCIONES" }] },
  });
  assert.deepEqual(ant.map((x) => x.fuente), ["SECOP", "CONTRALORIA", "PROCURADURIA"]);
  assert.match(ant[0].texto, /2 multas o sanciones en SECOP al NIT, p\. ej\. ALCALDIA X resolución 045 en firme 2024-05-02 por \$1\.500\.000/);
  assert.match(ant[1].texto, /responsable fiscal .*fallo F-1 del 2020-01-01 por \$10\.000\.000/);
  assert.match(ant[2].texto, /2 registros: SANCIONES/);
  assert.match(alcance({ sanNit: {}, sanRep: null, fiscal: null, disc: null, cedula: true }), /no consultado \(presupuesto\): sanciones SECOP del representante, Contraloría, Procuraduría/);
  assert.match(alcance({ sanNit: {}, sanRep: null, fiscal: null, disc: null, cedula: false }), /Contraloría y Procuraduría no aplican/);
});

test("reputación: NIT con guion o puntos se consulta normalizado (ADR 0034)", () => {
  assert.equal(nitConsulta("800215370-6"), "8002153706");
  assert.equal(sinDv("800215370-6"), "800215370");
  assert.equal(sinDv("800.215.370"), "800215370");
  assert.equal(sinDv("9002765777"), "900276577");
  assert.equal(sinDv("901409317"), "901409317");
});

test("reputación: antecedentes de la persona natural de A32 dicen «el contratista», sin documento (ADR 0034)", () => {
  const vacio = antecedentesContratista({ san: { total: 0, results: [] }, fiscal: { is_fiscal_responsible: false }, disc: { has_records: false } });
  assert.deepEqual(vacio, []);
  assert.equal(detalleContratista(vacio, { san: {}, fiscal: {}, disc: {} }), "sin antecedentes en firme (consultado por su documento: sanciones SECOP, Contraloría, Procuraduría)");
  const ant = antecedentesContratista({ san: { total: 1, results: [{ entity: "ALCALDIA X", resolution_number: "9" }] }, fiscal: null,
    disc: { has_records: true, records: [{ category: "INHABILIDAD" }] } });
  assert.deepEqual(ant.map((x) => x.fuente), ["SECOP", "PROCURADURIA"]);
  const d = detalleContratista(ant, { san: {}, fiscal: null, disc: {} });
  assert.match(d, /1 multas o sanciones en SECOP a su documento.*registra antecedentes disciplinarios.*INHABILIDAD.*no consultado: Contraloría/);
  assert.doesNotMatch(d, /representante|cédula \d/);
});

// ADR 0035: Procuraduría y Contraloría a veces responden 202 con un job; se consulta job.status_url (gratis) hasta que termina.
test("202 con job: consulta status_url hasta completed y cobra el precio una vez; failed es error", async () => {
  const llamadas: string[] = [];
  const job = (status: string, data: unknown = null, error: unknown = null) => ({ job: { id: "run_1", status, status_url: "https://api.croma.run/jobs/run_1" }, data, error });
  const resp = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const guion = (final: ReturnType<typeof job>) => {
    const cola = [resp(202, job("running")), resp(200, job("running")), resp(200, final)];
    return async (url: string | URL | Request) => { llamadas.push(String(url)); return cola.shift()!; };
  };
  const ok = createCroma({ apiKey: "k", store: null, ledgerPath: null, sleep: async () => {}, fetch: guion(job("completed", { found: true, has_records: false })) as typeof fetch });
  assert.deepEqual(await ok.call("/co/procuraduria/disciplinary-records/v1", { document_number: "1", document_type: "CC" }), { found: true, has_records: false });
  assert.deepEqual(llamadas.slice(1), ["https://api.croma.run/jobs/run_1", "https://api.croma.run/jobs/run_1"]);
  assert.equal(ok.summary().spent, 10);
  const mal = createCroma({ apiKey: "k", store: null, ledgerPath: null, sleep: async () => {}, fetch: guion(job("failed", null, { code: "procuraduria_upstream", message: "fuente caída" })) as typeof fetch });
  await assert.rejects(mal.call("/co/procuraduria/disciplinary-records/v1", { document_number: "2", document_type: "CC" }), /fuente caída/);
  assert.equal(mal.summary().spent, 0);
});
