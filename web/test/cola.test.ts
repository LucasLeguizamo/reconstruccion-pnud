// Integración con ClickHouse: crea una base temporal, lanza 50 asignaciones simultáneas al mismo rubro y comprueba
// que la cola nunca deja pasar más que el tope. Correr: npm run test:cola (necesita ../.env). Borra la base al final.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cliente } from "../lib/ch.ts";
import { registrar, type Pedido } from "../lib/libro.ts";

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
