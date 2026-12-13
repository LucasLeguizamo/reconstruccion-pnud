// Integración con ClickHouse: crea una base temporal, lanza 50 asignaciones simultáneas al mismo rubro y comprueba
// que la cola nunca deja pasar más que el tope. Correr: npm run test:cola (necesita ../.env). Borra la base al final.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { cliente } from "../lib/ch.ts";
import { leerEstado, registrar, registrarRechazoAccion, type Pedido } from "../lib/libro.ts";
import { pendienteDeResolver, sobregiro, tope } from "../lib/compuerta.ts";

process.loadEnvFile(process.env.ENV_FILE ?? "../.env"); // ENV_FILE: worktrees sin .env propio
// COLA_DB: otra base para correr en paralelo con otra sesión (cada corrida borra la suya al final).
const DB = process.env.COLA_DB ?? "pnud_cola_test";
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(DB)) throw new Error(`COLA_DB inválida: ${DB}`);
execFileSync("../db/apply.sh", [DB], { stdio: "ignore" });
const c = cliente(DB);
after(async () => { await c.command({ query: `DROP DATABASE IF EXISTS ${DB}` }); await c.close(); });

const E = "cola";
// Actor verificado con compromiso suficiente: desde ADR 0007 una ADICION exige actor VERIFICADO y, sobre
// adicion_monto_segunda_firma, segunda firma.
const actor = (e: string, id = "act-gob", compromiso = 5_000_000_000, estado = "VERIFICADO") => c.command({ query:
  `INSERT INTO actores (id, emergencia_id, nombre, tipo, compromiso_monto, estado, version) VALUES ('${id}', '${e}', 'Gobernacion', 'PUBLICO', ${compromiso}, '${estado}', 1)` });
test("50 asignaciones simultáneas: pasan exactamente las que caben en el tope", async () => {
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${E}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${E}', '900', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${E}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  await actor(E);
  await actor(E, "act-anun", 5_000_000_000, "ANUNCIADO");
  // Ataque 1 del jurado contra la base real: sin actor, actor anunciado o sin segunda firma no entra presupuesto.
  const sinActor = await registrar({ emergencia_id: E, tipo: "ADICION", id: "add-0", monto: 50_000_000_000_000, usuario: "u", motivo: "inventada" }, c);
  assert.equal(sinActor.regla, "ACTOR");
  assert.equal((await registrar({ emergencia_id: E, tipo: "ADICION", id: "add-1", monto: 1_000_000_000, usuario: "u", actor_id: "act-anun", motivo: "sin soporte" }, c)).regla, "ACTOR");
  assert.equal((await registrar({ emergencia_id: E, tipo: "ADICION", id: "add-2", monto: 1_000_000_000, usuario: "u", actor_id: "act-gob", motivo: "CDP" }, c)).regla, "FIRMAS");
  const add = await registrar({ emergencia_id: E, tipo: "ADICION", id: "add", monto: 1_000_000_000, usuario: "u", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "CDP" }, c);
  assert.ok(add.aceptado, add.motivo);
  assert.equal((await leerEstado(c, E)).actores["act-gob"].aportado, 1_000_000_000, "lo aportado se relee del libro");

  // tope AGUA = 200 M, 10 M por asignación (= máximo temprano, 5 % del tope): caben exactamente 20.
  const pedidos: Pedido[] = Array.from({ length: 50 }, (_, i) => ({
    emergencia_id: E, tipo: "ASIGNACION", id: `a${i}`, rubro: "AGUA", monto: 10_000_000, proveedor_nit: "900",
    usuario: "u1", aprobaciones: ["aprob1"], motivo: "carrotanques",
  }));
  const r = await Promise.all(pedidos.map((p) => registrar(p, c)));
  assert.equal(r.filter((d) => d.aceptado).length, 20);
  assert.ok(r.filter((d) => !d.aceptado).every((d) => d.regla === "CUPO"));

  const [l] = await (await c.query({ query: `SELECT sumIf(monto, tipo = 'ASIGNACION') AS comp, countIf(tipo = 'RECHAZO') AS rech FROM eventos_libro WHERE emergencia_id = '${E}'`, format: "JSONEachRow" })).json<{ comp: string; rech: string }>();
  assert.equal(Number(l.comp), 200_000_000);
  assert.equal(Number(l.rech), 30 + 3); // los rechazos también quedan en el libro (30 de cupo + 3 adiciones)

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
  await actor(R);
  await ok({ tipo: "ADICION", id: "r-add", monto: 2_000_000_000, usuario: "coord1", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "CDP" });
  // SAL al 95 % (dos firmas) en 4 asignaciones de 95 M (máximo temprano = 10 % de 400 M = 40 M → usar 38 M x 10).
  for (let i = 0; i < 10; i++)
    await ok({ tipo: "ASIGNACION", id: `r-s${i}`, rubro: "SAL", monto: 38_000_000, proveedor_nit: "900", usuario: "coord1", aprobaciones: ["aprob1"], motivo: "brigadas" });
  // Consumir la reserva pide sus dos firmas (ADR 0008): sin aprob1 queda RECHAZO FIRMAS en el libro.
  const sola = await registrar({ emergencia_id: R, tipo: "REDUCCION", id: "r-red0", monto: 400_000_000, usuario: "coord1", motivo: "retiro" }, c);
  assert.equal(sola.regla, "FIRMAS");
  assert.match(sola.motivo, /consume \$[\d.]+ de la reserva RES/);
  // Firma de alguien sin rol APROBADOR en roles_vigentes (compras1): R1 desde la compuerta.
  const sinRol = await registrar({ emergencia_id: R, tipo: "REDUCCION", id: "r-red1", monto: 400_000_000, usuario: "coord1", aprobaciones: ["compras1"], motivo: "retiro" }, c);
  assert.equal(sinRol.regla, "R1");
  await ok({ tipo: "REDUCCION", id: "r-red", monto: 400_000_000, usuario: "coord1", aprobaciones: ["aprob1"], motivo: "retiro" });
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

  await ok({ tipo: "ADICION", id: "r-add2", monto: 700_000_000, usuario: "coord1", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "nuevo aporte" });
  e = await leerEstado(c, R);
  assert.ok(e.pesos.RES > 0 && Math.abs(tope(e, "RES") - 35_000_000) <= e.total / 1_000_000, `RES recuperada: ${tope(e, "RES")}`);
  // El cuadre SQL (01) lee los mismos pesos que la compuerta.
  const [r] = await (await c.query({ query: `SELECT argMax(pesos, (ts, id))['RES'] AS res FROM eventos_libro WHERE emergencia_id = '${R}' AND tipo = 'REPROGRAMACION'`, format: "JSONEachRow" })).json<{ res: number }>();
  assert.equal(Number(r.res), e.pesos.RES);
});

test("ciclo de pago en la cola: misma factura dos veces a la vez → una sola pasa; I2 con 10 facturas simultáneas; R1; sobreprecio retiene", async () => {
  const F = "facturas";
  const sql = async <T,>(query: string) => (await c.query({ query, format: "JSONEachRow" })).json<T>();
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${F}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${F}', '900100001', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${F}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  await c.command({ query: `INSERT INTO catalogo_items (codigo, nombre, rubro, unidad, unspsc_code, precio_techo, techo_responsable, techo_vigente_desde, alias, embedding, version)
    VALUES ('CARPA_4P', 'Carpa familiar 4 personas', 'ALB', 'unidad', '56101500', 980000, 'compras1', '2026-01-01', [], [], 1)` });
  const reg = (p: Record<string, unknown>) => registrar({ emergencia_id: F, motivo: "prueba", ...p } as unknown as Pedido, c);
  await actor(F);
  assert.ok((await reg({ tipo: "ADICION", id: "f-add", monto: 2_000_000_000, usuario: "coord1", actor_id: "act-gob", aprobaciones: ["aprob1"] })).aceptado);
  assert.ok((await reg({ tipo: "ASIGNACION", id: "f-a1", rubro: "ALB", monto: 50_000_000, proveedor_nit: "900100001", usuario: "coord1" })).aceptado);
  // Segunda asignación al mismo NIT y rubro en la ventana: supera el máximo por asignación sumada → D5 pide firma.
  assert.equal((await reg({ tipo: "ASIGNACION", id: "f-a2x", rubro: "ALB", monto: 50_000_000, proveedor_nit: "900100001", usuario: "coord1" })).regla, "D5");
  assert.ok((await reg({ tipo: "ASIGNACION", id: "f-a2", rubro: "ALB", monto: 50_000_000, proveedor_nit: "900100001", usuario: "coord1", aprobaciones: ["aprob1"] })).aceptado);
  const factura = (id: string, numero: string, cufe: string, cantidad: number, precio = 980_000, asignacion_id = "f-a1") =>
    ({ tipo: "FACTURA", id: `ev-${id}`, factura_id: id, asignacion_id, nit: "900100001", numero, cufe, fecha_emision: "2026-08-11",
       lineas: [{ linea: 1, item: "CARPA_4P", cantidad, precio_unitario: precio }], usuario: "compras1" });

  // Misma factura (mismo CUFE y número) cargada dos veces a la vez, con ids distintos: D1 se decide dentro de la cola.
  const dos = await Promise.all([reg(factura("fx-1", "FE-1001", "cufe-1001", 10)), reg(factura("fx-2", "FE-1001", "cufe-1001", 10))]);
  assert.deepEqual(dos.map((d) => d.aceptado).sort(), [false, true]);
  assert.equal(dos.find((d) => !d.aceptado)!.regla, "D1");
  const [al] = await sql<{ n: string }>(`SELECT count() AS n FROM alertas WHERE emergencia_id = '${F}' AND regla = 'D1' AND nivel = 'BLOQUEA'`);
  assert.equal(Number(al.n), 1, "el D1 queda como alerta");
  const est = await sql<{ estado: string }>(`SELECT estado FROM v_facturas_estado WHERE emergencia_id = '${F}' AND id IN ('fx-1', 'fx-2') ORDER BY estado`);
  assert.deepEqual(est.map((x) => x.estado), ["PENDIENTE_SOPORTE", "RECHAZADA"], "las dos quedan cargadas; una aceptada sin soporte, otra rechazada");

  // 10 facturas distintas de $9,8 M a la vez contra f-a2 ($50 M): caben 5 (invariante 2 por asignación).
  const diez = await Promise.all(Array.from({ length: 10 }, (_, i) => reg(factura(`fy-${i}`, `FE-2${i}`, `cufe-2${i}`, 10, 980_000, "f-a2"))));
  assert.equal(diez.filter((d) => d.aceptado).length, 5);
  assert.ok(diez.filter((d) => !d.aceptado).every((d) => d.regla === "I2"));

  // Pago sin recibido, recibido, receptor que paga (si tuviera el rol), pagador.
  const aceptada = dos.find((d) => d.aceptado)!.eventos[0].factura_id!;
  assert.equal((await reg({ tipo: "PAGO", id: "p-0", factura_id: aceptada, monto: 9_800_000, usuario: "pagador1" })).regla, "I3");
  assert.ok((await reg({ tipo: "RECIBIDO", id: "r-1", factura_id: aceptada, lugar: "Bodega Quibdó", evidencia: "foto.jpg", cantidades: { 1: 10 }, usuario: "receptor1" })).aceptado);
  assert.equal((await reg({ tipo: "PAGO", id: "p-1", factura_id: aceptada, monto: 9_800_000, usuario: "receptor1" })).regla, "R1");
  assert.ok((await reg({ tipo: "PAGO", id: "p-2", factura_id: aceptada, monto: 9_800_000, usuario: "pagador1" })).aceptado);

  // Sobreprecio: la factura entra con alerta BLOQUEA y el pago se retiene con el número.
  assert.ok((await reg(factura("fz-1", "FE-1090", "cufe-1090", 10, 1_850_000))).aceptado);
  assert.ok((await reg({ tipo: "RECIBIDO", id: "r-2", factura_id: "fz-1", lugar: "Bodega", evidencia: "firma", cantidades: { 1: 10 }, usuario: "receptor1" })).aceptado);
  const sp = await reg({ tipo: "PAGO", id: "p-3", factura_id: "fz-1", monto: 18_500_000, usuario: "pagador1" });
  assert.equal(sp.regla, "SOBREPRECIO");
  assert.match(sp.motivo, /Carpa familiar 4 personas a \$1\.850\.000; techo \$980\.000 \(\+89 %\)/);

  // Ataque 5: la única salida es RESOLVER_ALERTA con dos firmas; quien cargó la factura no firma. RESUELTA libera.
  const [spAl] = await sql<{ id: string }>(`SELECT id FROM alertas FINAL WHERE emergencia_id = '${F}' AND entidad_id = 'fz-1' AND regla = 'SOBREPRECIO'`);
  const resolver = (id: string, aprobaciones: string[], motivo = "Cotización de emergencia con flete fluvial") =>
    reg({ tipo: "RESOLVER_ALERTA", id, alerta_id: spAl.id, resolucion: "RESUELTA", usuario: "compras2", aprobaciones, motivo });
  assert.equal((await resolver("res-0", [])).regla, "FIRMAS");
  assert.equal((await resolver("res-1", ["compras1"])).regla, "R1");
  // Ataque C: quien cargó la factura (compras1) pide la resolución y la firma aprob1 → R1.
  assert.equal((await reg({ tipo: "RESOLVER_ALERTA", id: "res-1b", alerta_id: spAl.id, resolucion: "RESUELTA", usuario: "compras1", aprobaciones: ["aprob1"],
    motivo: "Cotización de emergencia con flete fluvial" })).regla, "R1");
  const res = await resolver("res-2", ["aprob1"]);
  assert.ok(res.aceptado, res.motivo);
  const [v] = await sql<{ estado: string; resuelta_por: string; n: string }>(
    `SELECT toString(argMax(estado, version)) AS estado, argMax(resuelta_por, version) AS resuelta_por, count() AS n FROM alertas WHERE id = '${spAl.id}'`);
  assert.deepEqual([v.estado, v.resuelta_por], ["RESUELTA", "compras2,aprob1"]);
  assert.equal((await resolver("res-3", ["aprob1"])).regla, "ALERTA", "ya resuelta");
  // Proveedor sancionado después de la asignación: el pago se retiene aunque la alerta esté resuelta.
  const prov = (estado: string, version: number) => c.command({ query:
    `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${F}', '900100001', 'P', '2026-08-12', '${estado}', [], ${version})` });
  await prov("NO_VALIDADO", 2);
  assert.equal((await reg({ tipo: "PAGO", id: "p-4", factura_id: "fz-1", monto: 18_500_000, usuario: "pagador1" })).regla, "PROVEEDOR");
  await prov("VALIDADO", 3);
  const libre = await reg({ tipo: "PAGO", id: "p-5", factura_id: "fz-1", monto: 18_500_000, usuario: "pagador1" });
  assert.ok(libre.aceptado, libre.motivo);
  const [resol] = await sql<{ n: string }>(`SELECT count() AS n FROM eventos_libro WHERE emergencia_id = '${F}' AND tipo = 'RESOLUCION' AND factura_id = 'fz-1'`);
  assert.equal(Number(resol.n), 1, "la resolución queda en el libro");

  // El cuadre SQL ve lo mismo y la consulta de integridad (13) queda en verde.
  const [cu] = await sql<{ caus: string; pag: string }>(`SELECT sum(causado) AS caus, sum(pagado) AS pag FROM cuadre_rubro WHERE emergencia_id = '${F}' AND rubro = 'ALB'`);
  assert.deepEqual([Number(cu.caus), Number(cu.pag)], [9_800_000 + 18_500_000, 9_800_000 + 18_500_000]);
  const q13 = readFileSync("../db/queries/13_integridad_libro.sql", "utf8");
  const inv = await (await c.query({ query: q13, query_params: { emergencia_id: F }, format: "JSONEachRow" })).json<{ invariante: string; ok: number; entidad: string }>();
  assert.deepEqual(inv.filter((r) => !r.ok), [], "13_integridad_libro en verde");
  const [rech] = await sql<{ n: string }>(`SELECT count() AS n FROM eventos_libro WHERE emergencia_id = '${F}' AND tipo = 'RECHAZO' AND factura_id != ''`);
  assert.equal(Number(rech.n), 1 + 5 + 1 + 1 + 1 + 1 + 4, "cada rechazo (D1, 5 I2, I3, R1, SOBREPRECIO, PROVEEDOR y 4 resoluciones) del ciclo queda en el libro colgado de su factura");
});
