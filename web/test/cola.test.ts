// Integración con ClickHouse: crea una base temporal, lanza 50 asignaciones simultáneas al mismo rubro y comprueba
// que la cola nunca deja pasar más que el tope. Correr: pnpm test:cola (necesita ../.env). Borra la base al final.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";
import { cliente } from "../lib/ch.ts";
import { leerEstado, rechazoPorFirma, registrar, registrarRechazoAccion, type Pedido } from "../lib/libro.ts";
import { pendienteDeResolver, sobregiro, tope } from "../lib/compuerta.ts";
import { SinTurno, TURNO, conTurno, tomarTurno, soltarTurno } from "../lib/turno.ts";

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
  const resolver = (id: string, aprobaciones: string[], motivo = "Cotización de emergencia con flete fluvial", reenvio_de?: string) =>
    reg({ tipo: "RESOLVER_ALERTA", id, alerta_id: spAl.id, resolucion: "RESUELTA", usuario: "compras2", aprobaciones, motivo, reenvio_de });
  assert.equal((await resolver("res-0", [])).regla, "FIRMAS");
  assert.equal((await resolver("res-1", ["compras1"])).regla, "R1");
  // Ataque C: quien cargó la factura (compras1) pide la resolución y la firma aprob1 → R1.
  assert.equal((await reg({ tipo: "RESOLVER_ALERTA", id: "res-1b", alerta_id: spAl.id, resolucion: "RESUELTA", usuario: "compras1", aprobaciones: ["aprob1"],
    motivo: "Cotización de emergencia con flete fluvial" })).regla, "R1");
  // La resolución firmada reenvía el RECHAZO FIRMAS sin firma (res-0): el modal manda su id como reenvio_de y la RESOLUCION lo lleva en el detalle.
  const res = await resolver("res-2", ["aprob1"], undefined, "res-0");
  assert.ok(res.aceptado, res.motivo);
  const [enlace] = await sql<{ tipo: string; detalle: string }>(`SELECT toString(tipo) AS tipo, detalle FROM eventos_libro WHERE emergencia_id = '${F}' AND id = 'res-2'`);
  assert.equal(enlace.tipo, "RESOLUCION");
  assert.deepEqual([JSON.parse(enlace.detalle).reenvio_de, JSON.parse(enlace.detalle).reenvio_regla], ["res-0", "FIRMAS"]);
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

// ── Regla 5 en la segunda firma (ADR 0026, AGENTS.md regla 5) ───────────────────────────────────────────────────
// Los ids de estas pruebas no repiten los de arriba: insert_deduplication_token es por tabla, no por emergencia.
// Caso real de S10: el contrato CO1.PCCNTR.10044137 (CRITICO 85) y su corrida se copian de la base del demo
// (FUENTE_DB, por defecto pnud) a la base temporal; el resto (emergencia, proveedor, pesos) es de la prueba.
const FUENTE = process.env.FUENTE_DB ?? "pnud";
if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(FUENTE)) throw new Error(`FUENTE_DB inválida: ${FUENTE}`);
const S = "firma", NIT = "901655627", CONTRATO = "CO1.PCCNTR.10044137";
const filasDe = async <T>(query: string) => (await c.query({ query, format: "JSONEachRow" })).json<T>();
// Copia por nombre de columna: la base del demo puede llevar columnas que esta base temporal aún no tiene (otra rama las agrega).
const copiar = async (tabla: string, donde: string, final = "") => {
  const cols = (await filasDe<{ name: string }>(`SELECT name FROM system.columns WHERE database = '${DB}' AND table = '${tabla}' ORDER BY position`)).map((x) => `\`${x.name}\``).join(", ");
  await c.command({ query: `INSERT INTO ${tabla} (${cols}) SELECT ${cols} FROM ${FUENTE}.${tabla} ${final} WHERE ${donde}` });
};
let preparada: Promise<void> | undefined;
const prepararS10 = () => (preparada ??= (async () => {
  const [corr] = await filasDe<{ id: string }>(`SELECT corrida_id AS id FROM ${FUENTE}.hallazgos_contrato WHERE id_contrato = '${CONTRATO}' ORDER BY ts DESC LIMIT 1`);
  assert.ok(corr, `${FUENTE} no tiene la corrida de ${CONTRATO}`);
  await copiar("contratos_observados", `id_contrato = '${CONTRATO}'`, "FINAL");
  await copiar("hallazgos_contrato", `id_contrato = '${CONTRATO}' AND corrida_id = '${corr.id}'`);
  await copiar("auditoria_corridas", `corrida_id = '${corr.id}'`);
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${S}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${S}', '${NIT}', 'ARQHOSP SAS', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${S}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  await actor(S);
  const add = await registrar({ emergencia_id: S, tipo: "ADICION", id: "s10-add", monto: 1_000_000_000, usuario: "coord1", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "CDP" }, c);
  assert.ok(add.aceptado, add.motivo);
})());
// Asignación de 10 M en ALB (tope 250 M, máximo temprano 12,5 M) al contratista con historial CRITICO.
const asigS10 = (id: string, extra: Partial<Extract<Pedido, { tipo: "ASIGNACION" }>> = {}): Pedido =>
  ({ emergencia_id: S, tipo: "ASIGNACION", id, rubro: "ALB", monto: 10_000_000, proveedor_nit: NIT, usuario: "coord1", motivo: "carpas", ...extra });
type Fila = { id: string; tipo: string; regla: string; motivo: string; monto: string; rubro: string; aprobaciones: string[]; detalle: string };
const libroDe = (ids: string[]) => filasDe<Fila>(`SELECT id, toString(tipo) AS tipo, regla, motivo, monto, rubro, aprobaciones, detalle FROM eventos_libro
  WHERE emergencia_id = '${S}' AND id IN (${ids.map((x) => `'${x}'`).join(", ")}) ORDER BY ts, id`);

test("S10 sin firma: el intento queda como RECHAZO S10 con la regla y el número antes del modal; cancelar no borra nada", async () => {
  await prepararS10();
  const d = await rechazoPorFirma(asigS10("s10-sin"), c);
  assert.ok(d && !d.aceptado);
  assert.equal(d.regla, "S10", d.motivo);
  // El coordinador cancela el modal: no hay segundo envío. El libro ya tiene el RECHAZO y el cuadre no se movió.
  const [r] = await libroDe(["s10-sin"]);
  assert.equal(r.tipo, "RECHAZO");
  assert.equal(r.regla, "S10");
  assert.match(r.motivo, new RegExp(`historial \\(S10\\): Dispara: historial: ${CONTRATO.replaceAll(".", "\\.")} CRITICO 85`));
  assert.match(r.motivo, /exige 2 firmas distintas, hay 1/);
  assert.equal(Number(r.monto), 10_000_000);
  const [s10] = await filasDe<{ disparada: number; fuente: string; detalle: string }>(
    `SELECT disparada, fuente, detalle FROM proveedor_senales WHERE emergencia_id = '${S}' AND evaluacion_id = 's10-sin' AND codigo = 'S10'`);
  assert.equal(Number(s10.disparada), 1, "la señal S10 queda en proveedor_senales con el id del rechazo");
  assert.equal(s10.fuente, "SECOP");
  assert.doesNotMatch(s10.detalle, new RegExp(NIT), "sin NIT (ADR 0024)");
  const [al] = await filasDe<{ valor: string; umbral: string }>(`SELECT valor, umbral FROM alertas FINAL WHERE emergencia_id = '${S}' AND entidad_id = 's10-sin' AND regla = 'S10'`);
  assert.deepEqual([Number(al.valor), Number(al.umbral)], [85, 40], "la alerta lleva el score y el corte");
  assert.equal((await leerEstado(c, S)).comprometido.ALB ?? 0, 0, "el rechazo no compromete cupo");
  // Un pedido que no pide firma no deja RECHAZO: rechazoPorFirma devuelve null y el llamador registra como siempre.
  assert.equal(await rechazoPorFirma(asigS10("s10-firmado-ya", { aprobaciones: ["aprob1"] }), c), null);
  assert.deepEqual(await libroDe(["s10-firmado-ya"]), []);
});

test("S10 con firma: RECHAZO S10 y luego ASIGNACION firmada que lo referencia; una referencia ajena no se escribe", async () => {
  await prepararS10();
  const sin = await rechazoPorFirma(asigS10("s10-a"), c);
  assert.equal(sin?.regla, "S10");
  const ok = await registrar(asigS10("s10-a-firmada", { aprobaciones: ["aprob1"], reenvio_de: "s10-a" }), c);
  assert.ok(ok.aceptado, ok.motivo);
  const [rech, asig] = await libroDe(["s10-a", "s10-a-firmada"]);
  assert.deepEqual([rech.tipo, rech.regla, asig.tipo, asig.aprobaciones], ["RECHAZO", "S10", "ASIGNACION", ["aprob1"]]);
  assert.deepEqual(JSON.parse(asig.detalle), { reenvio_de: "s10-a", reenvio_regla: "S10" });
  // La consulta del video (video/capturar.ts) encuentra el par.
  const [par] = await filasDe<{ id: string; asignacion_id: string }>(`SELECT r.id AS id, a.id AS asignacion_id FROM eventos_libro AS r
    INNER JOIN (SELECT id, JSONExtractString(detalle, 'reenvio_de') AS de FROM eventos_libro WHERE emergencia_id = '${S}' AND tipo = 'ASIGNACION' AND JSONHas(detalle, 'reenvio_de')) AS a ON a.de = r.id
    WHERE r.emergencia_id = '${S}' AND r.tipo = 'RECHAZO' AND r.regla = 'S10' ORDER BY r.ts DESC LIMIT 1`);
  assert.deepEqual(par, { id: "s10-a", asignacion_id: "s10-a-firmada" });
  // Referencia que no es un RECHAZO de este usuario por esta operación: la asignación pasa, la referencia no queda.
  const ajena = await registrar(asigS10("s10-b-firmada", { aprobaciones: ["aprob1"], reenvio_de: "s10-add" }), c);
  assert.ok(ajena.aceptado, ajena.motivo);
  assert.equal((await libroDe(["s10-b-firmada"]))[0].detalle, "");
});

test("tras el flujo de firma, las 4 invariantes del libro siguen en verde (13_integridad_libro, I5 con S10)", async (t) => {
  await prepararS10();
  // Lo que quedó en el libro de la prueba, para el reporte: cada RECHAZO y la asignación que lo resolvió.
  for (const f of await filasDe<Record<string, unknown>>(`SELECT id, toString(tipo) AS tipo, regla, rubro, monto, aprobaciones, detalle,
      substring(motivo, 1, 140) AS motivo FROM eventos_libro WHERE emergencia_id = '${S}' AND tipo IN ('RECHAZO', 'ASIGNACION') ORDER BY ts, id`))
    t.diagnostic(JSON.stringify(f));
  const e = await leerEstado(c, S);
  for (const rubro of Object.keys(e.pesos)) assert.ok((e.comprometido[rubro] ?? 0) <= tope(e, rubro), `I1 comprometido ≤ tope en ${rubro}`);
  for (const [id, a] of Object.entries(e.asignaciones)) {
    assert.ok(a.causado <= a.monto, `I2 causado ≤ comprometido en ${id}`);
    assert.ok(a.pagado <= a.causado, `I3 pagado ≤ causado en ${id}`);
  }
  for (const [id, f] of Object.entries(e.facturas)) assert.equal(e.asignaciones[f.asignacion_id]?.proveedor_nit, f.nit, `I4 en ${id}`);
  const q13 = readFileSync("../db/queries/13_integridad_libro.sql", "utf8");
  const inv = await (await c.query({ query: q13, query_params: { emergencia_id: S }, format: "JSONEachRow" })).json<{ invariante: string; ok: number; entidad: string }>();
  assert.ok(inv.length > 0);
  assert.deepEqual(inv.filter((r) => !r.ok), [], "13_integridad_libro en verde: ninguna ASIGNACION con S10 disparada sin sus dos firmas");
});

// ── Concurrencia (ADR 0027): dos asignaciones a la vez contra el mismo rubro, dentro de un proceso ────────────────
test("dos asignaciones simultáneas por el último disponible del rubro: pasa una, la otra es RECHAZO CUPO y el tope se sostiene", async () => {
  const D = "par";
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${D}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${D}', '900', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${D}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  await actor(D);
  assert.ok((await registrar({ emergencia_id: D, tipo: "ADICION", id: "par-add", monto: 1_000_000_000, usuario: "u", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "CDP" }, c)).aceptado);
  // AGUA: tope 200 M. 19 × 10 M en serie dejan 10 M de disponible; las dos siguientes caben solas, no juntas.
  for (let i = 0; i < 19; i++)
    assert.ok((await registrar({ emergencia_id: D, tipo: "ASIGNACION", id: `par-${i}`, rubro: "AGUA", monto: 10_000_000, proveedor_nit: "900", usuario: "u1", aprobaciones: ["aprob1"], motivo: "carrotanques" }, c)).aceptado);
  const antes = await leerEstado(c, D);
  assert.equal(tope(antes, "AGUA") - antes.comprometido.AGUA, 10_000_000);
  const par = (id: string): Pedido => ({ emergencia_id: D, tipo: "ASIGNACION", id, rubro: "AGUA", monto: 10_000_000, proveedor_nit: "900", usuario: "u1", aprobaciones: ["aprob1"], motivo: "carrotanques" });
  const [x, y] = await Promise.all([registrar(par("par-x"), c), registrar(par("par-y"), c)]);
  assert.deepEqual([x.aceptado, y.aceptado].sort(), [false, true], "pasa exactamente una");
  assert.equal((x.aceptado ? y : x).regla, "CUPO");
  const e = await leerEstado(c, D);
  assert.equal(e.comprometido.AGUA, tope(e, "AGUA"), "comprometido = tope, nunca más");
  const [rech] = await filasDe<{ n: string }>(`SELECT count() AS n FROM eventos_libro WHERE emergencia_id = '${D}' AND tipo = 'RECHAZO' AND id IN ('par-x', 'par-y')`);
  assert.equal(Number(rech.n), 1, "la perdedora queda en el libro como RECHAZO");
});

// ── Concurrencia entre procesos (ADR 0031): el turno en ClickHouse, no la cola en memoria, es lo que excluye ──────────
// Emergencia con el rubro AGUA a 10 M del tope; `n` pedidos de 10 M (todos caben solos, ninguno junto a otro).
// ts de ClickHouse (UTC, milisegundos) a partir de ahora: lo que se inserta crudo va después de la ADICION de la prueba.
const tsCH = (ms = 0) => new Date(Date.now() + ms).toISOString().replace("T", " ").replace("Z", "");
const preparar10M = async (D: string) => {
  await c.command({ query: `INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('${D}', 'prueba', '2026-08-10 08:00:00', 1)` });
  await c.command({ query: `INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_inscripcion, estado, vinculos, version) VALUES ('${D}', '900', 'P', '2026-08-12', 'VALIDADO', [], 1)` });
  await c.command({ query: `INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, ts, usuario, motivo, pesos) VALUES ('rep', '${D}', 'GLOBAL', 'REPROGRAMACION', '2026-08-10 09:00:00', 'u', 'inicial', map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000))` });
  await actor(D);
  assert.ok((await registrar({ emergencia_id: D, tipo: "ADICION", id: `${D}-add`, monto: 1_000_000_000, usuario: "u", actor_id: "act-gob", aprobaciones: ["aprob1"], motivo: "CDP" }, c)).aceptado);
  await c.insert({ table: "eventos_libro", format: "JSONEachRow", values: Array.from({ length: 19 }, (_, i) => ({
    id: `${D}-base-${i}`, emergencia_id: D, rubro: "AGUA", tipo: "ASIGNACION", monto: 10_000_000, ts: tsCH(), usuario: "u1",
    motivo: "carrotanques", proveedor_nit: "900", asignacion_id: `${D}-base-${i}`, aprobaciones: ["aprob1"], pesos: {} })) });
  const e = await leerEstado(c, D);
  assert.equal(tope(e, "AGUA") - e.comprometido.AGUA, 10_000_000);
};
const asig10 = (D: string, id: string): Pedido => ({ emergencia_id: D, tipo: "ASIGNACION", id, rubro: "AGUA", monto: 10_000_000, proveedor_nit: "900", usuario: "u1", aprobaciones: ["aprob1"], motivo: "carrotanques" });
const integridad = async (D: string) => {
  const q13 = readFileSync("../db/queries/13_integridad_libro.sql", "utf8");
  const inv = await (await c.query({ query: q13, query_params: { emergencia_id: D }, format: "JSONEachRow" })).json<{ invariante: string; ok: number; entidad: string }>();
  return inv.filter((r) => !Number(r.ok));
};

test("dos procesos node, 4 asignaciones cada uno por los últimos 10 M del rubro: pasa exactamente una y el tope se sostiene", async (t) => {
  const D = "multi";
  await preparar10M(D);
  const PROCESOS = 2, POR_PROCESO = 4;
  const salida = Date.now() + 3_000; // tiempo para que los dos procesos arranquen y salgan juntos
  const correr = promisify(execFile);
  const hijos = await Promise.all(Array.from({ length: PROCESOS }, (_, p) => correr(process.execPath,
    ["test/cola-proceso.ts", DB, JSON.stringify(Array.from({ length: POR_PROCESO }, (_, i) => asig10(D, `multi-p${p}-${i}`))), String(salida)],
    { env: process.env, timeout: 120_000 })));
  const r = hijos.flatMap((h) => JSON.parse(h.stdout) as { id: string; aceptado: boolean; regla: string; motivo: string; pid: number }[]);
  for (const x of r) t.diagnostic(JSON.stringify(x));
  assert.equal(new Set(r.map((x) => x.pid)).size, PROCESOS, "las decisiones vienen de procesos distintos");
  assert.equal(r.length, PROCESOS * POR_PROCESO);
  assert.equal(r.filter((x) => x.aceptado).length, 1, "pasa exactamente una");
  assert.deepEqual([...new Set(r.filter((x) => !x.aceptado).map((x) => x.regla))], ["CUPO"], "las demás son CUPO, decididas con el saldo ya ocupado");
  const e = await leerEstado(c, D);
  assert.equal(e.comprometido.AGUA, tope(e, "AGUA"), "comprometido = tope, nunca más");
  const [l] = await filasDe<{ asig: string; rech: string; rev: string }>(`SELECT countIf(tipo = 'ASIGNACION' AND id LIKE 'multi-p%') AS asig,
    countIf(tipo = 'RECHAZO' AND id LIKE 'multi-p%') AS rech, countIf(regla = 'CONCURRENCIA') AS rev FROM eventos_libro WHERE emergencia_id = '${D}'`);
  assert.deepEqual([Number(l.asig), Number(l.rech), Number(l.rev)], [1, PROCESOS * POR_PROCESO - 1, 0], "una ASIGNACION, el resto RECHAZO en el libro, sin reversos");
  // Las dos instancias pidieron el mismo turno: la exclusión la dio compuerta_turnos.
  const [tu] = await filasDe<{ inst: string; pide: string; suelta: string }>(`SELECT uniqExact(instancia) AS inst, countIf(tipo = 'PIDE') AS pide,
    countIf(tipo = 'SUELTA') AS suelta FROM compuerta_turnos WHERE clave = '${D}' AND instancia NOT LIKE '%:${process.pid}'`);
  t.diagnostic(`turnos de los hijos: ${JSON.stringify(tu)}`);
  assert.equal(Number(tu.inst), PROCESOS);
  assert.ok(Number(tu.pide) >= PROCESOS * POR_PROCESO && Number(tu.suelta) === Number(tu.pide), "cada PIDE tiene su SUELTA");
  assert.deepEqual(await integridad(D), [], "13_integridad_libro en verde");
});

test("turno: uno vivo de otra instancia bloquea hasta vencer; uno vencido o soltado no bloquea", async () => {
  const rapido = { ...TURNO, duracion_ms: 8_000, margen_ms: 500, espera_max_ms: 1_000 };
  const a = await tomarTurno(c, "t-prueba", rapido);
  await assert.rejects(tomarTurno(c, "t-prueba", rapido), SinTurno, "con el turno de otro vivo, se agota la espera");
  assert.ok(a.restante() > rapido.margen_ms, `el turno sigue siendo de a (${Math.round(a.restante())} ms)`);
  a.exigir();
  await new Promise((r) => setTimeout(r, a.restante() + 200)); // a vence sin soltar (la instancia murió)
  assert.throws(() => a.exigir(), /venció/, "el que lo tenía ya no puede escribir");
  const b = await tomarTurno(c, "t-prueba", rapido);
  await soltarTurno(c, b);
  assert.equal(await conTurno(c, "t-prueba", async (t) => { t.exigir(); return "ok"; }, rapido), "ok", "soltado, el siguiente entra");
});

test("reverso por concurrencia en la base: dos asignaciones que entraron sin turno; el reintento de la última la revierte y deja el RECHAZO", async () => {
  const D = "reverso";
  await preparar10M(D);
  // Dos instancias con el turno vencido escribieron a la vez (lo que la valla impide): AGUA queda 10 M sobre el tope.
  await c.insert({ table: "eventos_libro", format: "JSONEachRow", values: ["rev-a", "rev-b"].map((id, i) => ({
    id, emergencia_id: D, rubro: "AGUA", tipo: "ASIGNACION", monto: 10_000_000, ts: tsCH(i + 1), usuario: "u1", motivo: "carrotanques",
    proveedor_nit: "900", asignacion_id: id, aprobaciones: ["aprob1"], pesos: {} })) });
  const sobre = await leerEstado(c, D);
  assert.equal(sobre.comprometido.AGUA - tope(sobre, "AGUA"), 10_000_000);
  // La instancia de rev-b cayó antes de releer; el reintento del mismo pedido hace la relectura y revierte rev-b.
  const d = await registrar(asig10(D, "rev-b"), c);
  assert.equal(d.aceptado, false);
  assert.equal(d.regla, "CONCURRENCIA");
  assert.match(d.motivo, /comprometido quedó en \$210\.000\.000 de un tope de \$200\.000\.000/);
  const e = await leerEstado(c, D);
  assert.equal(e.comprometido.AGUA, tope(e, "AGUA"), "I1 recuperada");
  assert.equal(e.asignaciones["rev-b"].monto, 0);
  const libro = await filasDe<{ id: string; tipo: string; regla: string; asignacion_id: string }>(`SELECT id, toString(tipo) AS tipo, regla, asignacion_id
    FROM eventos_libro WHERE emergencia_id = '${D}' AND asignacion_id = 'rev-b' ORDER BY id`);
  assert.deepEqual(libro.map((x) => [x.id, x.tipo, x.regla]), [["rev-b", "ASIGNACION", ""], ["rev-b:concurrencia", "RECHAZO", "CONCURRENCIA"], ["rev-b:reverso", "LIBERACION", "CONCURRENCIA"]],
    "append-only: la asignación sigue en el libro, el reverso son eventos nuevos");
  // rev-a, con el rubro ya en el tope, no ve exceso: su reintento no la toca. Y el reintento de rev-b es idempotente.
  assert.equal((await registrar(asig10(D, "rev-a"), c)).aceptado, true);
  const otra = await registrar(asig10(D, "rev-b"), c);
  assert.deepEqual([otra.repetido, otra.regla], [true, "CONCURRENCIA"]);
  assert.deepEqual(await integridad(D), [], "13_integridad_libro en verde: I1 no cuenta la revertida");
});
