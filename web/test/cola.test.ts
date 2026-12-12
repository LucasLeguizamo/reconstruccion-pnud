// Integración con ClickHouse: crea una base temporal, lanza 50 asignaciones simultáneas al mismo rubro y comprueba
// que la cola nunca deja pasar más que el tope. Correr: npm run test:cola (necesita ../.env). Borra la base al final.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cliente } from "../lib/ch.ts";
import { leerEstado, registrar, registrarRechazoAccion, type Pedido } from "../lib/libro.ts";
import { pendienteDeResolver, sobregiro, tope } from "../lib/compuerta.ts";

process.loadEnvFile("../.env");
const DB = "pnud_cola_test";
execFileSync("../db/apply.sh", [DB], { stdio: "ignore" });
const c = cliente(DB);
after(async () => { await c.command({ query: `DROP DATABASE IF EXISTS ${DB}` }); await c.close(); });

const E = "cola";
test("50 asignaciones simultáneas: pasan exactamente las que caben en el tope", async () => {
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${E}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${E}', '900', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${E}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  const add = await registrar({ emergencia_id: E, tipo: "ADICION", id: "add", monto: 1_000_000_000, usuario: "u", motivo: "CDP" }, c);
  assert.ok(add.aceptado);

  // tope AGUA = 200 M, 10 M por asignación (= máximo temprano, 5 % del tope): caben exactamente 20.
  const pedidos: Pedido[] = Array.from({ length: 50 }, (_, i) => ({
    emergencia_id: E, tipo: "ASIGNACION", id: `a${i}`, rubro: "AGUA", monto: 10_000_000, proveedor_nit: "900",
    usuario: "u1", aprobaciones: ["u2"], motivo: "carrotanques",
  }));
  const r = await Promise.all(pedidos.map((p) => registrar(p, c)));
  assert.equal(r.filter((d) => d.aceptado).length, 20);
  assert.ok(r.filter((d) => !d.aceptado).every((d) => d.regla === "CUPO"));

  const [l] = await (await c.query({ query: `SELECT sumIf(monto, tipo = 'ASIGNACION') AS comp, countIf(tipo = 'RECHAZO') AS rech FROM eventos_libro WHERE emergencia_id = '${E}'`, format: "JSONEachRow" })).json<{ comp: string; rech: string }>();
  assert.equal(Number(l.comp), 200_000_000);
  assert.equal(Number(l.rech), 30); // los rechazos también quedan en el libro

  const otra = await registrar(pedidos[0], c); // reintento del mismo id: no se duplica
  assert.equal(otra.repetido, true);
  const [n] = await (await c.query({ query: `SELECT count() AS n FROM eventos_libro WHERE emergencia_id = '${E}' AND id = 'a0'`, format: "JSONEachRow" })).json<{ n: string }>();
  assert.equal(Number(n.n), 1);
});

test("rechazo por rol de una acción sin evento propio queda en el libro como RECHAZO R1 y no toca el cuadre", async () => {
  const antes = async () => (await (await c.query({ query: `SELECT sumIf(monto, tipo = 'ASIGNACION') AS comp FROM eventos_libro WHERE emergencia_id = '${E}'`, format: "JSONEachRow" })).json<{ comp: string }>())[0].comp;
  const comp = await antes();
  await registrarRechazoAccion({ emergencia_id: E, usuario: "coord1", accion: "cambiar parámetro", regla: "R1", motivo: "requiere rol SUPERVISOR" }, c);
  const [r] = await (await c.query({ query: `SELECT tipo, regla, tipo_intentado, monto, rubro, usuario FROM eventos_libro WHERE emergencia_id = '${E}' AND tipo_intentado = 'cambiar parámetro'`, format: "JSONEachRow" })).json<Record<string, string | number>>();
  assert.deepEqual({ ...r, monto: Number(r.monto) }, { tipo: "RECHAZO", regla: "R1", tipo_intentado: "cambiar parámetro", monto: 0, rubro: "GLOBAL", usuario: "coord1" });
  assert.equal(await antes(), comp);
});

test("reserva y salidas del sobregiro releídas del libro: recorte → aceptar → liberar → adición recupera la reserva", async () => {
  const R = "reserva";
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${R}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${R}', '900', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${R}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  const ok = async (p: { tipo: Pedido["tipo"]; id: string; usuario: string; motivo: string; [k: string]: unknown }) => {
    const d = await registrar({ ...p, emergencia_id: R } as unknown as Pedido, c);
    assert.ok(d.aceptado, `${p.tipo}: ${d.regla} ${d.motivo}`);
    return d;
  };
  await ok({ tipo: "ADICION", id: "r-add", monto: 2_000_000_000, usuario: "coord1", motivo: "CDP" });
  // SAL al 95 % (dos firmas) en 4 asignaciones de 95 M (máximo temprano = 10 % de 400 M = 40 M → usar 38 M x 10).
  for (let i = 0; i < 10; i++)
    await ok({ tipo: "ASIGNACION", id: `r-s${i}`, rubro: "SAL", monto: 38_000_000, proveedor_nit: "900", usuario: "coord1", aprobaciones: ["aprob1"], motivo: "brigadas" });
  await ok({ tipo: "REDUCCION", id: "r-red", monto: 400_000_000, usuario: "coord1", motivo: "retiro" });
  let e = await leerEstado(c, R);
  assert.equal(e.pesos.RES, 0);
  assert.equal(e.pesos_base.RES, 50_000, "los pesos base se releen del detalle de la REPROGRAMACION");
  assert.ok(sobregiro(e, "SAL") > 0 && pendienteDeResolver(e, "SAL"));

  await ok({ tipo: "ACEPTAR_SOBREGIRO", id: "r-ac", rubro: "SAL", usuario: "coord1", aprobaciones: ["aprob1"], motivo: "brigadas en terreno" });
  e = await leerEstado(c, R);
  assert.ok(!pendienteDeResolver(e, "SAL"), "la aceptación se relee del libro");

  await ok({ tipo: "LIBERACION", id: "r-lib", asignacion_id: "r-s0", monto: 38_000_000, usuario: "coord1", motivo: "no se ejecutó" });
  e = await leerEstado(c, R);
  assert.equal(e.asignaciones["r-s0"].monto, 0);
  assert.equal(e.comprometido.SAL, 342_000_000);

  await ok({ tipo: "ADICION", id: "r-add2", monto: 700_000_000, usuario: "coord1", motivo: "nuevo aporte" });
  e = await leerEstado(c, R);
  assert.ok(e.pesos.RES > 0 && Math.abs(tope(e, "RES") - 35_000_000) <= e.total / 1_000_000, `RES recuperada: ${tope(e, "RES")}`);
  // El cuadre SQL (01) lee los mismos pesos que la compuerta.
  const [r] = await (await c.query({ query: `SELECT argMax(pesos, (ts, id))['RES'] AS res FROM eventos_libro WHERE emergencia_id = '${R}' AND tipo = 'REPROGRAMACION'`, format: "JSONEachRow" })).json<{ res: number }>();
  assert.equal(Number(r.res), e.pesos.RES);
});
