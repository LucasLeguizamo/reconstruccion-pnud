// Tests de la compuerta pura. Correr: npm test (node --test, sin dependencias).
import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicar, evaluar, semaforo, tope, PPM, type Estado, type Proveedor } from "../lib/compuerta.ts";

// Mismos valores que la semilla v1 de `parametros` (PARAMETROS §2 y §5).
const prm = {
  umbral_alerta: 0.8, umbral_critico: 0.95, umbral_bloqueo: 1, aprobaciones_critico: 2, aprobaciones_reserva: 2,
  aprobaciones_proveedor_alerta: 2, monto_max_temprano: 0.1, monto_max_tardio: 0.03, dias_inscripcion_temprana: 30, rubro_reserva: "RES",
};
const PESOS = { AGUA: 200000, ALB: 250000, SAL: 200000, ALI: 200000, LOG: 100000, RES: 50000 };
const base = (comprometido: Record<string, number> = {}): Estado =>
  ({ emergencia_id: "t", declaratoria: "2026-08-10", total: 2_000_000_000, pesos: { ...PESOS }, comprometido, prm });
const prov = (estado: Proveedor["estado"] = "VALIDADO", fecha_inscripcion = "2026-08-12"): Proveedor => ({ nit: "900", estado, fecha_inscripcion });
const asig = (rubro: string, monto: number, extra = {}) =>
  ({ tipo: "ASIGNACION" as const, id: "a", rubro, monto, proveedor: prov(), usuario: "u1", motivo: "m", ...extra });

test("recorte de $400 M del escenario: reserva absorbe, pesos del libro y SAL sobregirado", () => {
  const e = base({ ALB: 350_000_000, SAL: 380_000_000, LOG: 168_420_800 });
  const d = evaluar(e, { tipo: "REDUCCION", id: "r", monto: 400_000_000, usuario: "u", motivo: "retiro" });
  assert.ok(d.aceptado);
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["REDUCCION", "REPROGRAMACION", "SOBREGIRO"]);
  assert.deepEqual(d.eventos[1].pesos, { AGUA: 210526, ALB: 263159, SAL: 210526, ALI: 210526, LOG: 105263, RES: 0 });
  assert.equal(d.eventos[2].rubro, "SAL");
  assert.equal(d.eventos[2].monto, 43_158_400);
  const despues = aplicar(e, d.eventos);
  assert.equal(semaforo(despues, "LOG"), "BLOQUEADO");

  const a = evaluar(despues, { tipo: "ADICION", id: "x", monto: 300_000_000, usuario: "u", motivo: "adición" });
  assert.deepEqual(a.eventos.filter((v) => v.tipo === "DESBLOQUEO").map((v) => v.rubro).sort(), ["LOG", "SAL"]);
});

test("asignación: cada regla rechaza con su número y queda como RECHAZO", () => {
  const e = base({ SAL: 380_000_000 });
  const casos: [ReturnType<typeof asig>, string][] = [
    [asig("XXX", 1), "RUBRO"],
    [asig("ALB", 1, { proveedor: prov("NO_VALIDADO") }), "PROVEEDOR"],
    [asig("ALB", 1, { proveedor: undefined }), "PROVEEDOR"],
    [asig("AGUA", 450_000_000), "CUPO"],
    [asig("ALB", 50_000_001), "MONTO_MAX"], // 10 % de 500 M
    [asig("ALB", 15_000_001, { proveedor: prov("VALIDADO", "2026-10-01") }), "MONTO_MAX"], // tardía: 3 %
    [asig("SAL", 1), "FIRMAS"], // queda en 95 %
    [asig("ALB", 1, { proveedor: prov("VALIDADO_CON_ALERTA") }), "FIRMAS"],
    [asig("RES", 1), "FIRMAS"],
    [asig("ALB", 0), "MONTO"],
  ];
  for (const [s, regla] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.aceptado, false, regla);
    assert.equal(d.regla, regla, d.motivo);
    assert.equal(d.eventos[0].tipo, "RECHAZO");
  }
  assert.match(evaluar(e, asig("AGUA", 450_000_000)).motivo, /\$450\.000\.000 > disponible \$400\.000\.000/);
  assert.ok(evaluar(e, asig("SAL", 1, { aprobaciones: ["u2"] })).aceptado);
  assert.ok(evaluar(e, asig("ALB", 50_000_000)).aceptado);
  assert.equal(evaluar(e, asig("SAL", 1, { aprobaciones: ["u1"] })).regla, "FIRMAS"); // firmas distintas
});

test("reducción que deja el total en 0 o menos se rechaza", () => {
  assert.equal(evaluar(base(), { tipo: "REDUCCION", id: "r", monto: 2_000_000_000, usuario: "u", motivo: "m" }).regla, "TOTAL");
});

test("propiedad: 3.000 eventos al azar nunca dejan una asignación sobre el tope ni pesos que no sumen 100 %", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const rubros = Object.keys(PESOS);
  let e = base();
  for (let i = 0; i < 3000; i++) {
    const x = rnd();
    const s = x < 0.7
      ? asig(rubros[Math.floor(rnd() * rubros.length)], 1 + Math.floor(rnd() * 60_000_000), { id: `a${i}`, aprobaciones: rnd() < 0.5 ? ["u2"] : [] })
      : { tipo: (x < 0.85 ? "ADICION" : "REDUCCION") as "ADICION" | "REDUCCION", id: `p${i}`, monto: 1 + Math.floor(rnd() * 500_000_000), usuario: "u", motivo: "m" };
    const antes = e;
    const d = evaluar(e, s);
    e = d.aceptado ? aplicar(e, d.eventos) : e;
    assert.ok(e.total > 0);
    assert.equal(Object.values(e.pesos).reduce((a, b) => a + b, 0), PPM);
    if (d.aceptado && s.tipo === "ASIGNACION") assert.ok(e.comprometido[s.rubro] <= tope(e, s.rubro), `I1 en ${s.id}`);
    if (d.aceptado && s.tipo === "REDUCCION")
      for (const r of rubros) // todo rubro sobre el tope quedó marcado: ahora o ya estaba sobregirado
        if ((e.comprometido[r] ?? 0) > tope(e, r))
          assert.ok(d.eventos.some((v) => v.tipo === "SOBREGIRO" && v.rubro === r) || semaforo(antes, r) === "SOBREGIRADO", `SOBREGIRO de ${r} en ${s.id}`);
  }
});
