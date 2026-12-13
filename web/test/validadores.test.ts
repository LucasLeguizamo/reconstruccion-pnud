// Controles sobre validadores (PARAMETROS §26): reglas puras de proyectos, asignación, conflicto, patrones y auditoría.
import { test } from "node:test";
import assert from "node:assert/strict";
import { conflictoValidador, elegirValidador, estadisticas, horaLocal, idAnonimo, muestraAuditoria, patrones, siguientes, transicion,
  separacionPago, vinculadosPep, type Externos } from "../lib/proyectos/reglas.ts";

const p = (estado: Parameters<typeof transicion>[0]["estado"], extra = {}) => ({ estado, excepcion: "NINGUNA", bloqueos: [] as string[], ...extra });

test("kanban: solo pasos permitidos; el pago rápido exige excepción aprobada", () => {
  assert.equal(transicion(p("EN_REVISION"), "APROBADO", 1), null);
  assert.match(transicion(p("RADICADO"), "CERRADO", 1)!, /no pasa/);
  assert.match(transicion(p("EN_EJECUCION"), "PAGO_AUTORIZADO", 1)!, /excepción de pago rápido/);
  assert.equal(transicion(p("EN_EJECUCION", { excepcion: "APROBADA" }), "PAGO_AUTORIZADO", 1), null);
  assert.ok(!siguientes(p("EN_EJECUCION")).includes("PAGO_AUTORIZADO"));
});

test("un bloqueo automático no lo levanta un solo validador", () => {
  assert.match(transicion(p("BLOQUEADO", { bloqueos: ["empresa no habilitada"] }), "EN_REVISION", 1)!, /2 firmas/);
  assert.equal(transicion(p("BLOQUEADO", { bloqueos: ["empresa no habilitada"] }), "EN_REVISION", 2), null);
  assert.match(transicion(p("EN_REVISION", { bloqueos: ["sin cupo"] }), "APROBADO", 1)!, /2 firmas/);
  assert.equal(transicion(p("BLOQUEADO"), "RECHAZADO", 1), null, "rechazar no avanza: basta una firma");
});

test("asignación al azar: rota por carga y excluye conflictos", () => {
  const cs = [{ id: "a", carga: 2, conflicto: "" }, { id: "b", carga: 0, conflicto: "" }, { id: "c", carga: 0, conflicto: "" }, { id: "d", carga: 0, conflicto: "socio" }];
  assert.equal(elegirValidador(cs, 0, [], "R04").id, "b");
  assert.equal(elegirValidador(cs, 0.99, [], "R04").id, "c");
  assert.equal(elegirValidador(cs, 0, ["b"], "R04").id, "c");
  assert.match(elegirValidador(cs, 0, [], "R04").motivo, /1 excluido\(s\) por conflicto/);
  assert.equal(elegirValidador([{ id: "d", carga: 0, conflicto: "x" }], 0, [], "R04").id, "");
});

test("conflicto de interés: cédula en la Cámara, SECOP y SIGEP bloquean; PEP alerta", () => {
  const x: Externos = { secop: { nits: [], simulada: true }, sigep: { servidores: {}, simulada: true }, pep: { documentos: [], simulada: true } };
  const emp = { nit: "901456789", vinculados: [{ documento: "14555321", rol: "SOCIO", nombre: "J" }, { documento: "1", rol: "REPRESENTANTE", nombre: "R" }] };
  assert.equal(conflictoValidador({ id: "compras2", documento: "14.555.321", entidad: "UNGRD" }, emp, x)[0].fuente, "RUES");
  assert.deepEqual(conflictoValidador({ id: "compras1", documento: "80111005", entidad: "PNUD" }, emp, x), []);
  const y = { ...x, secop: { nits: ["901456789"], simulada: true }, sigep: { servidores: { "1": "PNUD" }, simulada: true }, pep: { documentos: ["1"], simulada: true } };
  const h = conflictoValidador({ id: "compras1", documento: "80111005", entidad: "PNUD" }, emp, y);
  assert.deepEqual(h.map((z) => [z.fuente, z.bloquea]), [["SECOP", true], ["SIGEP", true]]);
  assert.deepEqual(vinculadosPep(emp, y).map((z) => [z.fuente, z.bloquea]), [["PEP", false]]);
});

test("patrones: descarta todo de un contratista, aprueba al límite del cupo, decide de madrugada", () => {
  const d = (a: string, ts = "2026-12-13 15:00:00", extra = {}) => ({ proyecto_id: "p", validador: "v1", contratista: "c1", a_estado: a, ts, monto: 1, disponible: 100, ...extra });
  assert.equal(horaLocal("2026-12-13 08:00:00"), 3);
  const r = patrones([d("RECHAZADO"), d("BLOQUEADO"), d("OBSERVADO"), d("APROBADO", "2026-12-13 07:30:00", { contratista: "c2", monto: 96 })]);
  assert.deepEqual(r.map((x) => x.regla).sort(), ["DESCARTE_TOTAL", "HORARIO", "LIMITE_CUPO"]);
  assert.deepEqual(patrones([d("RECHAZADO"), d("APROBADO"), d("RECHAZADO")]), []);
});

test("auditoría aleatoria: 10 % de los cerrados, al menos uno, determinista", () => {
  const ids = Array.from({ length: 25 }, (_, i) => `p${i}`);
  const m = muestraAuditoria(ids);
  assert.equal(m.length, 3);
  assert.deepEqual(muestraAuditoria([...ids].reverse()), m);
  assert.equal(muestraAuditoria(["x"]).length, 1);
  assert.equal(muestraAuditoria([]).length, 0);
});

test("estadísticas por validador con ID anónimo estable", () => {
  assert.equal(idAnonimo("compras1", "s"), idAnonimo("compras1", "s"));
  assert.notEqual(idAnonimo("compras1", "s"), idAnonimo("compras2", "s"));
  const e = estadisticas([
    { proyecto_id: "p1", tipo: "ASIGNADO", a_estado: "", usuario: "sistema", ts: "2026-12-13 10:00:00", detalle: "v1" },
    { proyecto_id: "p1", tipo: "DECISION", a_estado: "RECHAZADO", usuario: "v1", ts: "2026-12-13 12:00:00" },
    { proyecto_id: "p1", tipo: "EXCEPCION_SOLICITADA", a_estado: "", usuario: "v1", ts: "2026-12-13 12:30:00" },
  ]);
  assert.deepEqual(e, [{ validador: "v1", casos: 1, decisiones: 1, descartes: 1, excepciones: 1, horas_promedio: 2 }]);
});

test("rubros: la plantilla R01–R08 suma 100 % y los % pasan a ppm exactos", async () => {
  const { PLANTILLA_RUBROS, leerFilas, pesosDe } = await import("../lib/rubros.ts");
  const filas = leerFilas(JSON.stringify(PLANTILLA_RUBROS));
  assert.ok(Array.isArray(filas));
  assert.equal(pesosDe(filas).R01, 310_000);
  const tercios = pesosDe([{ codigo: "A1", nombre: "a", subrubros: "", pct: 100 / 3 }, { codigo: "B1", nombre: "b", subrubros: "", pct: 100 / 3 },
    { codigo: "C1", nombre: "c", subrubros: "", pct: 100 / 3 }]);
  assert.equal(Object.values(tercios).reduce((a, b) => a + b, 0), 1_000_000);
  assert.match((leerFilas(JSON.stringify([{ codigo: "R01", nombre: "x", pct: 90 }])) as { error: string }).error, /suman 90/);
  assert.match((leerFilas(JSON.stringify([{ codigo: "R01", nombre: "x", pct: 50 }, { codigo: "r01", nombre: "y", pct: 50 }])) as { error: string }).error, /repetido/);
});

test("separación de funciones: quien valida o firma la excepción no autoriza el pago", () => {
  const pr = { validador: "coord2", excepcion_firmas: ["coord2", "aprob1"] };
  assert.match(separacionPago("coord2", pr, ["coord2"])!, /quien valida no autoriza/);
  assert.match(separacionPago("compras1", pr, ["coord2", "compras1"])!, /quien valida no autoriza/);
  assert.match(separacionPago("aprob1", pr, ["coord2"])!, /excepción de pago rápido/);
  assert.equal(separacionPago("pagador1", pr, ["coord2"]), null);
});
