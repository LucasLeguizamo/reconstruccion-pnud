// PQR a la Contraloría (ADR 0012): borrador determinístico (regla, número, evidencia, sin PII), elegibilidad,
// máquina de estados con separación de funciones, R1 al libro y redacción de /api/v1/pqr. Correr: npm test.
// La parte en vivo corre solo con PQR_DB=<base temporal con db/schema.sql aplicado>; nunca toca `pnud`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACCION_ROL, conflictoFunciones } from "../lib/permisos.ts";
import { asunto, noElegible, prmPqr, rastrosPii, redactar, type Hechos } from "../lib/pqr/borrador.ts";
import { transicion } from "../lib/pqr/estados.ts";
import { PII_PROHIBIDA, SALIDA, proyectar } from "../lib/publico/redaccion.ts";

const PRM = prmPqr(new Map([
  ["pqr_nivel_minimo", "BLOQUEA"], ["pqr_reglas_excluidas", "R1,P1"],
  ["pqr_destinatario", "Contraloría General de la República"], ["pqr_canal_url", "https://denuncie.contraloria.gov.co:8443/sipar/"],
]));

const H: Hechos = {
  pqr_id: "pqr-test1", base_url: "https://control.ejemplo.co",
  emergencia: { id: "sismo-demo", nombre: "Sismo del 10 de agosto — bolsa de demo", declaratoria: "2026-08-11 00:00:00.000" },
  origen: "ALERTA", origen_id: "ev-fac-9:SOBREPRECIO:0", regla: "SOBREPRECIO", nombre_regla: "Sobreprecio por línea", nivel: "BLOQUEA",
  ts: "2026-08-12 15:30:00.000", descripcion: "Carpa 4 personas a $1.850.000; techo $980.000 (1,89 veces)", valor: 1.8878, umbral: 1.5, unidad: "x techo",
  tipo_intentado: "", monto: 18_500_000, rubro: "ALB", asignacion_id: "asg-7", factura_id: "fac-9", factura_numero: "FE-1001",
  proveedor: { nit: "900100001", razon_social: "Carpas del Pacífico S.A.S." },
  parametros: [
    { clave: "sobreprecio_alerta", valor: "1.2", unidad: "ratio", version: 1, origen: "global" },
    { clave: "sobreprecio_bloqueo", valor: "1.5", unidad: "ratio", version: 1, origen: "global" },
  ],
  eventos: [
    { id: "asg-7", ts: "2026-08-12 09:00:00.000", tipo: "ASIGNACION", regla: "", monto: 40_000_000 },
    { id: "ev-fac-9", ts: "2026-08-12 15:30:00.000", tipo: "FACTURA", regla: "", monto: 18_500_000 },
    { id: "ev-pago-rech", ts: "2026-08-12 16:00:00.000", tipo: "RECHAZO", regla: "SOBREPRECIO", monto: 18_500_000 },
  ],
  destinatario: PRM.destinatario, canal: PRM.canal, preparada: "2026-12-12",
};

// ── Borrador ─────────────────────────────────────────────────────────────────────────────────────────────
test("borrador: trae la regla, el número observado, el umbral y los parámetros vigentes", () => {
  const t = redactar(H);
  assert.match(t, /Regla: SOBREPRECIO \(Sobreprecio por línea\)/);
  assert.match(t, /Número observado: 1\.8878 x techo; umbral de la regla: 1\.5 x techo/);
  assert.match(t, /sobreprecio_bloqueo = 1\.5 ratio \(versión 1, global\)/);
  assert.match(t, /Carpa 4 personas a \$1\.850\.000/);
  assert.match(t, /proveedor NIT 900100001, Carpas del Pacífico S\.A\.S\./);
  assert.match(t, /factura FE-1001 \(id fac-9\)/);
  assert.match(t, /2026-08-12 15:30:00 UTC/);
});

test("borrador: cita los eventos del libro como evidencia y enlaza la API pública", () => {
  const t = redactar(H);
  for (const e of H.eventos) assert.ok(t.includes(e.id), `falta la evidencia ${e.id}`);
  assert.ok(t.includes(H.origen_id));
  assert.ok(t.includes("https://control.ejemplo.co/api/v1/pqr?id=pqr-test1"));
  assert.ok(t.includes("https://control.ejemplo.co/api/v1/emergencias/sismo-demo/alertas?regla=SOBREPRECIO"));
  const rech = redactar({ ...H, origen: "RECHAZO", origen_id: "ev-pago-rech", tipo_intentado: "PAGO", valor: null, umbral: null });
  assert.match(rech, /rechazó un movimiento de tipo PAGO por \$18\.500\.000/);
  assert.ok(rech.includes("/api/v1/emergencias/sismo-demo/libro?tipo=RECHAZO"));
});

test("borrador: canal oficial, destinatario y fundamento legal de NORMATIVA; no dice que se envió", () => {
  const t = redactar(H);
  assert.ok(t.startsWith("Señores Contraloría General de la República"));
  assert.ok(t.includes("https://denuncie.contraloria.gov.co:8443/sipar/"));
  assert.match(t, /art\. 267/);
  assert.match(t, /Ley 1755 de 2015, art\. 13/);
  assert.match(t, /Resolución CGR 0075 de 2026/);
  assert.match(t, /el sistema no lo radicó/);
  assert.match(redactar({ ...H, regla: "D1" }), /Resolución 000165 de 2023/);
  assert.match(asunto(H), /^Denuncia: SOBREPRECIO .* NIT 900100001$/);
});

test("borrador: determinístico y sin PII (ni personas ni datos de contacto)", () => {
  assert.equal(redactar(H), redactar(structuredClone(H)));
  const t = redactar(H);
  assert.deepEqual(rastrosPii(t), []);
  for (const quien of ["compras1", "coord1", "super1", "Carla", "Sofia"]) assert.ok(!t.includes(quien), `el borrador nombra a ${quien}`);
  assert.match(t, /no incluye datos personales/);
});

test("rastrosPii detecta correo, celular y documento", () => {
  assert.deepEqual(rastrosPii("escribir a ana.perez@correo.co"), ["un correo electrónico"]);
  assert.deepEqual(rastrosPii("llamar al 300 123 4567"), ["un número de celular"]);
  assert.deepEqual(rastrosPii("con C.C. 1020304050"), ["un documento de identidad"]);
  assert.deepEqual(rastrosPii("NIT 900100001 y monto $18.500.000"), [], "un NIT y un monto no son PII");
});

// ── Elegibilidad ─────────────────────────────────────────────────────────────────────────────────────────
test("elegible: BLOQUEA sí; ALERTA e INFO no; R1 y P1 son control interno", () => {
  assert.equal(noElegible({ regla: "SOBREPRECIO", nivel: "BLOQUEA" }, PRM), null);
  assert.equal(noElegible({ regla: "CUPO", nivel: "BLOQUEA" }, PRM), null);
  assert.match(noElegible({ regla: "SOBREPRECIO", nivel: "ALERTA" }, PRM)!, /pqr_nivel_minimo = BLOQUEA/);
  assert.match(noElegible({ regla: "R1", nivel: "BLOQUEA" }, PRM)!, /control interno/);
  assert.match(noElegible({ regla: "P1", nivel: "BLOQUEA" }, PRM)!, /control interno/);
  assert.equal(noElegible({ regla: "D4", nivel: "ALERTA" }, { ...PRM, nivel_minimo: "ALERTA" }), null, "el umbral es un parámetro");
  assert.match(noElegible({ regla: "D4", nivel: "BLOQUEA" }, { ...PRM, nivel_minimo: "" })!, /no es un nivel válido/);
});

// ── Estados y separación de funciones ────────────────────────────────────────────────────────────────────
const P = { id: "pqr-1", estado: "BORRADOR" as const, causantes: ["compras1"], firmada_ts: null };
const HOY = "2026-12-12";

test("estados: BORRADOR → FIRMADA → RADICADA, y DESCARTADA con justificación", () => {
  assert.equal(transicion(P, "FIRMAR", "super1", {}, HOY), null);
  const firmada = { ...P, estado: "FIRMADA" as const, firmada_ts: "2026-12-12 10:00:00.000" };
  assert.equal(transicion(firmada, "RADICAR", "super1", { radicado: "2026ER0123456", radicado_fecha: "2026-12-12" }, HOY), null);
  assert.equal(transicion(P, "DESCARTAR", "super1", { motivo: "error de carga corregido" }, HOY), null);
  assert.equal(transicion(firmada, "DESCARTAR", "super1", { motivo: "duplicada de otra PQR" }, HOY), null);
});

test("estados: no se salta ni se vuelve atrás", () => {
  assert.equal(transicion(P, "RADICAR", "super1", { radicado: "2026ER1", radicado_fecha: HOY }, HOY)?.regla, "ESTADO");
  assert.equal(transicion({ ...P, estado: "FIRMADA" }, "FIRMAR", "super1", {}, HOY)?.regla, "ESTADO");
  assert.equal(transicion({ ...P, estado: "RADICADA" }, "DESCARTAR", "super1", { motivo: "x" }, HOY)?.regla, "ESTADO");
  assert.equal(transicion({ ...P, estado: "DESCARTADA" }, "FIRMAR", "super1", {}, HOY)?.regla, "ESTADO");
});

test("estados: datos obligatorios (justificación, radicado y fecha válida, no futura ni anterior a la firma)", () => {
  const firmada = { ...P, estado: "FIRMADA" as const, firmada_ts: "2026-12-10 10:00:00.000" };
  assert.equal(transicion(P, "DESCARTAR", "super1", { motivo: "  " }, HOY)?.regla, "MOTIVO");
  assert.equal(transicion(firmada, "RADICAR", "super1", { radicado: "", radicado_fecha: HOY }, HOY)?.regla, "RADICADO");
  assert.equal(transicion(firmada, "RADICAR", "super1", { radicado: "<script>", radicado_fecha: HOY }, HOY)?.regla, "RADICADO");
  assert.equal(transicion(firmada, "RADICAR", "super1", { radicado: "2026ER1", radicado_fecha: "2026-02-30" }, HOY)?.regla, "RADICADO");
  assert.match(transicion(firmada, "RADICAR", "super1", { radicado: "2026ER1", radicado_fecha: "2026-12-13" }, HOY)!.motivo, /futura/);
  assert.match(transicion(firmada, "RADICAR", "super1", { radicado: "2026ER1", radicado_fecha: "2026-12-09" }, HOY)!.motivo, /anterior a la firma/);
});

test("separación de funciones: quien originó la anomalía no firma, radica ni descarta (R1)", () => {
  for (const paso of ["FIRMAR", "DESCARTAR"] as const) {
    const r = transicion(P, paso, "compras1", { motivo: "no fue nada" }, HOY);
    assert.equal(r?.regla, "R1");
    assert.match(r!.motivo, /compras1 originó la anomalía que reporta la PQR pqr-1/);
  }
  const firmada = { ...P, estado: "FIRMADA" as const, firmada_ts: "2026-12-12 10:00:00.000" };
  assert.equal(transicion(firmada, "RADICAR", "compras1", { radicado: "2026ER1", radicado_fecha: HOY }, HOY)?.regla, "R1");
  assert.equal(conflictoFunciones({ tipo: "PQR", pqr_id: "x", causantes: ["a", "b"], firmante: "c" }), null);
  assert.equal(ACCION_ROL.firmar_pqr, "SUPERVISOR");
  assert.equal(ACCION_ROL.radicar_pqr, "SUPERVISOR");
  assert.equal(ACCION_ROL.descartar_pqr, "SUPERVISOR");
});

test("R1 de separación de funciones queda como alerta R1 y RECHAZO R1 en el libro", async () => {
  process.env.CLICKHOUSE_URL ||= "http://localhost:1"; // servicio.ts crea clientes al importar; esta prueba no los usa
  const { decidirConR1 } = await import("../lib/pqr/servicio.ts");
  const alertas: unknown[] = [], rechazos: { regla: string; accion: string; usuario: string; motivo: string }[] = [];
  const v = await decidirConR1(
    { emergencia_id: "sismo-demo", id: "pqr-1", paso: "FIRMAR", quien: "compras1", rol: "SUPERVISOR", accion: "firmar PQR", datos: {} },
    {
      decidir: async (id, paso, quien, d) => {
        const no = transicion(P, paso, quien, d, HOY);
        return no ? { ok: false, ...no, pqr: { ...P, causantes: P.causantes } as never } : { ok: true, pqr: P as never };
      },
      alertaR1: async (a) => { alertas.push(a); },
      rechazo: async (r) => { rechazos.push(r); },
    });
  assert.equal(v.ok, false);
  assert.equal(alertas.length, 1);
  assert.deepEqual(rechazos.map((r) => [r.regla, r.accion, r.usuario]), [["R1", "firmar PQR", "compras1"]]);
  assert.match(rechazos[0].motivo, /originó la anomalía/);
  // Un paso válido no escribe ningún rechazo.
  rechazos.length = 0;
  const ok = await decidirConR1({ emergencia_id: "sismo-demo", id: "pqr-1", paso: "FIRMAR", quien: "super1", rol: "SUPERVISOR", accion: "firmar PQR", datos: {} },
    { decidir: async () => ({ ok: true, pqr: P as never }), alertaR1: async () => { throw new Error("no debía"); }, rechazo: async () => { throw new Error("no debía"); } });
  assert.equal(ok.ok, true);
});

// ── Lectura pública ──────────────────────────────────────────────────────────────────────────────────────
test("API pública: la allowlist de pqr no saca causantes, motivo, quién preparó ni PII", () => {
  for (const c of SALIDA.pqr) assert.ok(!(PII_PROHIBIDA as readonly string[]).includes(c), `pqr.${c} es PII`);
  const fila = {
    id: "pqr-1", estado: "FIRMADA", regla: "D1", texto: redactar(H), radicado: "", firmada_por: "super1",
    causantes: ["compras1"], motivo: "x", usuario: "super1", preparada_por: "coord1", datos: "{}", evidencia: "{}", nombre: "Sofia Supervisora",
  };
  const [p] = proyectar("pqr", [fila]);
  for (const k of ["causantes", "motivo", "usuario", "preparada_por", "datos", "evidencia", "nombre"]) assert.ok(!(k in p), `${k} no debe salir`);
  assert.equal(p.firmada_por, "super1");
  assert.deepEqual(rastrosPii(String(p.texto)), []);
});

// ── En vivo (solo con PQR_DB: una base temporal, nunca pnud) ──────────────────────────────────────────────
try { process.loadEnvFile("../.env"); } catch {}
const DB = process.env.PQR_DB ?? "";
if (DB && DB !== "pnud") process.env.PNUD_DB = DB; // antes de que cualquier import cree clientes
test("en vivo: preparar → R1 → firmar → radicar, y /api/v1/pqr lo publica sin PII", { skip: (!DB || DB === "pnud") && "sin PQR_DB (base temporal con el esquema)" }, async () => {
  const { cliente } = await import("../lib/ch.ts");
  const c = cliente(DB);
  const e = `pqr-vivo-${Date.now()}`;
  const ts = "2026-08-12 15:30:00.000";
  await c.insert({ table: "emergencias", format: "JSONEachRow", values: [{ id: e, nombre: "Emergencia de prueba PQR", declaratoria_ts: "2026-08-11 00:00:00.000", version: 1 }] });
  await c.insert({ table: "proveedores", format: "JSONEachRow", values: [{ emergencia_id: e, nit: "900100001", razon_social: "Carpas de Prueba SAS", fecha_inscripcion: "2026-08-11", estado: "VALIDADO", vinculos: [], version: 1 }] });
  await c.insert({ table: "eventos_libro", format: "JSONEachRow", clickhouse_settings: { async_insert: 0 }, values: [
    { id: "asg-1", emergencia_id: e, rubro: "ALB", tipo: "ASIGNACION", monto: 40_000_000, ts: "2026-08-12 09:00:00.000", usuario: "coord1", motivo: "carpas", proveedor_nit: "900100001", asignacion_id: "asg-1", pesos: {}, aprobaciones: [] },
    { id: "fac-ev", emergencia_id: e, rubro: "ALB", tipo: "FACTURA", monto: 18_500_000, ts, usuario: "compras1", motivo: "factura", proveedor_nit: "900100001", asignacion_id: "asg-1", factura_id: "fac-1", pesos: {}, aprobaciones: [] },
  ] });
  await c.insert({ table: "facturas", format: "JSONEachRow", values: [{ id: "fac-1", emergencia_id: e, asignacion_id: "asg-1", nit: "900100001", numero_factura: "FE-1001", fecha_emision: "2026-08-12", total: 18_500_000, ia_confianza: {} }] });
  await c.insert({ table: "alertas", format: "JSONEachRow", values: [{ id: "fac-ev:SOBREPRECIO:0", emergencia_id: e, regla: "SOBREPRECIO", nivel: "BLOQUEA", entidad_tipo: "FACTURA", entidad_id: "fac-1", valor: 1.8878, umbral: 1.5, unidad: "x techo", detalle: "Carpa a $1.850.000; techo $980.000", version: 1, ts }] });

  const { preparar, decidir } = await import("../lib/pqr/servicio.ts");
  const p = await preparar({ emergencia_id: e, origen: "ALERTA", origen_id: "fac-ev:SOBREPRECIO:0", quien: "coord1", base_url: "https://x.co" });
  assert.ok(p.ok, JSON.stringify(p));
  if (!p.ok) return;
  assert.equal(p.pqr.estado, "BORRADOR");
  assert.deepEqual(p.pqr.causantes, ["compras1"]);
  assert.deepEqual([...p.pqr.eventos_ids].sort(), ["asg-1", "fac-ev"]);
  assert.match(p.pqr.texto, /sobreprecio_bloqueo = 1\.5/);
  assert.match(p.pqr.texto, /NIT 900100001, Carpas de Prueba SAS/);
  const otra = await preparar({ emergencia_id: e, origen: "ALERTA", origen_id: "fac-ev:SOBREPRECIO:0", quien: "coord1", base_url: "https://x.co" });
  assert.ok(otra.ok && otra.repetida && otra.pqr.id === p.pqr.id, "una sola PQR viva por anomalía");

  const r1 = await decidir(p.pqr.id, "FIRMAR", "compras1", {});
  assert.equal(r1.ok ? "" : r1.regla, "R1");
  const f = await decidir(p.pqr.id, "FIRMAR", "super1", {});
  assert.ok(f.ok, JSON.stringify(f));
  const hoy = new Date().toISOString().slice(0, 10);
  const r = await decidir(p.pqr.id, "RADICAR", "super1", { radicado: "2026ER0000001", radicado_fecha: hoy });
  assert.ok(r.ok, JSON.stringify(r));

  const { pqrPublicas } = await import("../lib/publico/pqr.ts");
  const pub = await pqrPublicas(new URLSearchParams(`emergencia=${e}`));
  assert.equal(pub.datos.length, 1);
  const d = pub.datos[0] as Record<string, unknown>;
  assert.equal(d.estado, "RADICADA");
  assert.equal(d.radicado, "2026ER0000001");
  assert.match(String(d.firmada_por), /^SUPERVISOR super1$/);
  assert.ok(!("causantes" in d) && !("motivo" in d));
  const filas = await (await c.query({ query: `SELECT count() AS n FROM pqr WHERE emergencia_id = {e:String}`, query_params: { e }, format: "JSONEachRow" })).json<{ n: string }>();
  assert.equal(Number(filas[0].n), 3, "append-only: BORRADOR, FIRMADA, RADICADA");
  await c.close();
});
