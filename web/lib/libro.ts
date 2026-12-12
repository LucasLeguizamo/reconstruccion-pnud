// La compuerta con estado: cola por emergencia + lectura del libro + registro. La decisión es de evaluar() (pura).
// ClickHouse no tiene transacciones: leer disponible e insertar en dos pasos solo es seguro si nadie más asigna en
// medio, así que todo pasa por una cola por emergencia dentro de este proceso.
// ponytail: cola en memoria, vale para UN proceso Node (SPEC §5). Con varias instancias hace falta un lock
// distribuido (ClickHouse Keeper o un Postgres pequeño como dueño del cupo).
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente } from "./ch.ts";
import { evaluar, montoDe, rubroDe, type Asignacion, type Decision, type Estado, type Evento, type Prm, type Proveedor, type Solicitud } from "./compuerta.ts";

const colas = new Map<string, Promise<unknown>>();

export function enCola<T>(emergencia: string, fn: () => Promise<T>): Promise<T> {
  const previa = colas.get(emergencia) ?? Promise.resolve();
  const turno = previa.then(fn, fn);
  colas.set(emergencia, turno.catch(() => undefined));
  return turno;
}

// Lectura fuerte: la compuerta tiene que ver el INSERT anterior aunque lo haya atendido otra réplica.
const FUERTE = { select_sequential_consistency: "1" } as const;
const NUM = ["umbral_alerta", "umbral_critico", "umbral_bloqueo", "aprobaciones_critico", "aprobaciones_reserva",
  "aprobaciones_proveedor_alerta", "aprobaciones_sobregiro", "reserva_absorbe_reducciones_primero",
  "monto_max_temprano", "monto_max_tardio", "dias_inscripcion_temprana"] as const;

async function filas<T>(c: ClickHouseClient, query: string, query_params: Record<string, unknown>) {
  const rs = await c.query({ query, query_params, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return rs.json<T>();
}

export async function leerEstado(c: ClickHouseClient, emergencia_id: string): Promise<Estado> {
  const p = { e: emergencia_id };
  const [prm, emer, cuadre, pesos, sobregiros, asignaciones] = await Promise.all([
    filas<{ clave: string; v: number; t: string }>(c,
      `SELECT clave, toFloat64(argMax(valor_num, (emergencia_id != '*', vigente_desde, version))) AS v,
              argMax(valor_txt, (emergencia_id != '*', vigente_desde, version)) AS t
       FROM parametros WHERE emergencia_id IN ({e:String}, '*') GROUP BY clave`, p),
    filas<{ d: string }>(c, `SELECT toString(toDate(declaratoria_ts)) AS d FROM emergencias FINAL WHERE id = {e:String}`, p),
    filas<{ rubro: string; comprometido: string; total: string }>(c,
      `SELECT rubro, sum(comprometido) AS comprometido, sum(total_delta) AS total FROM cuadre_rubro
       WHERE emergencia_id = {e:String} GROUP BY rubro`, p),
    filas<{ m: Record<string, number>; d: string }>(c,
      `SELECT argMax(pesos, (ts, id)) AS m, argMax(detalle, (ts, id)) AS d FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'REPROGRAMACION'`, p),
    // Última marca SOBREGIRO por rubro: si es la aceptación (regla ACEPTADO), su monto es lo aceptado.
    filas<{ r: string; regla_ultima: string; monto_ultimo: string }>(c,
      `SELECT rubro AS r, argMax(regla, (ts, id)) AS regla_ultima, argMax(monto, (ts, id)) AS monto_ultimo FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'SOBREGIRO' GROUP BY rubro`, p),
    filas<{ a: string; r: string; nit: string; neto: string; fac: string; caus: string; pag: string }>(c,
      `SELECT asignacion_id AS a, anyIf(rubro, tipo = 'ASIGNACION') AS r, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS nit,
              sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS neto, sumIf(monto, tipo = 'FACTURA') AS fac,
              sumIf(monto, tipo = 'RECIBIDO') AS caus, sumIf(monto, tipo = 'PAGO') AS pag
       FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != ''
         AND tipo IN ('ASIGNACION', 'LIBERACION', 'FACTURA', 'RECIBIDO', 'PAGO')
       GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0`, p),
  ]);
  if (!emer.length) throw new Error(`emergencia ${emergencia_id} no existe`);
  const pv = Object.fromEntries(prm.map((r) => [r.clave, r]));
  const falta = [...NUM, "rubro_reserva"].filter((k) => !pv[k]);
  if (falta.length) throw new Error(`faltan parámetros: ${falta.join(", ")}`); // falla cerrado, nunca un default aquí
  return {
    emergencia_id,
    declaratoria: emer[0].d,
    total: cuadre.reduce((a, r) => a + Number(r.total), 0),
    pesos: numeros(pesos[0]?.m ?? {}),
    // Pesos base: los guarda cada REPROGRAMACION en `detalle` (ADR 0005); la inicial de la semilla no los trae y vale la suya.
    pesos_base: numeros(base(pesos[0]?.d) ?? pesos[0]?.m ?? {}),
    comprometido: Object.fromEntries(cuadre.filter((r) => r.rubro !== "GLOBAL").map((r) => [r.rubro, Number(r.comprometido)])),
    sobregiro_aceptado: Object.fromEntries(sobregiros.filter((x) => x.regla_ultima === "ACEPTADO").map((x) => [x.r, Number(x.monto_ultimo)])),
    asignaciones: Object.fromEntries(asignaciones.map((x): [string, Asignacion] => [x.a, {
      rubro: x.r, proveedor_nit: x.nit, monto: Number(x.neto), facturado: Number(x.fac), causado: Number(x.caus), pagado: Number(x.pag),
    }])),
    prm: { ...Object.fromEntries(NUM.map((k) => [k, pv[k].v])), rubro_reserva: pv.rubro_reserva.t } as Prm,
  };
}

const numeros = (m: Record<string, number | string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v)]));
function base(detalle: string | undefined): Record<string, number> | undefined {
  if (!detalle) return undefined;
  try { return JSON.parse(detalle).pesos_base; } catch { return undefined; }
}

async function leerProveedor(c: ClickHouseClient, emergencia_id: string, nit: string): Promise<Proveedor | undefined> {
  const r = await filas<Proveedor>(c,
    `SELECT nit, toString(estado) AS estado, toString(fecha_inscripcion) AS fecha_inscripcion
     FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e: emergencia_id, n: nit });
  return r[0];
}

export type Pedido = Solicitud & { emergencia_id: string; proveedor_nit?: string };

const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");

// Evalúa y registra un pedido. Una sola operación = un solo INSERT (atómico en ClickHouse) con token = id del pedido:
// un reintento no duplica ni la operación ni el cuadre. Los rechazos también quedan en el libro.
export function registrar(pedido: Pedido, c: ClickHouseClient = cliente()): Promise<Decision & { repetido?: boolean }> {
  return enCola(pedido.emergencia_id, async () => {
    const previo = await filas<{ tipo: string; regla: string; motivo: string }>(c,
      `SELECT toString(tipo) AS tipo, regla, motivo FROM eventos_libro WHERE emergencia_id = {e:String} AND id = {id:String}`,
      { e: pedido.emergencia_id, id: pedido.id });
    if (previo.length) // fuera de la ventana de deduplicación también: se consulta el id antes de reenviar (SCHEMA.md)
      return { aceptado: previo[0].tipo !== "RECHAZO", regla: previo[0].regla, motivo: previo[0].motivo, eventos: [], repetido: true };

    const estado = await leerEstado(c, pedido.emergencia_id);
    const solicitud = pedido.tipo === "ASIGNACION" && pedido.proveedor_nit
      ? { ...pedido, proveedor: await leerProveedor(c, pedido.emergencia_id, pedido.proveedor_nit) }
      : pedido;
    const d = evaluar(estado, solicitud);
    const ts = ahora();
    await c.insert({
      table: "eventos_libro",
      format: "JSONEachRow",
      values: d.eventos.map((v) => ({ ...v, emergencia_id: pedido.emergencia_id, ts, pesos: v.pesos ?? {}, aprobaciones: v.aprobaciones ?? [] })),
      clickhouse_settings: { insert_deduplication_token: pedido.id },
    });
    return d;
  });
}

// Evalúa sin registrar, fuera de la cola: solo sirve para que la UI sepa si debe pedir la segunda firma antes de
// enviar. La decisión que cuenta es la de registrar(), que vuelve a leer el estado dentro de la cola.
export async function simular(pedido: Pedido, c: ClickHouseClient = cliente()): Promise<Decision> {
  const estado = await leerEstado(c, pedido.emergencia_id);
  const solicitud = pedido.tipo === "ASIGNACION" && pedido.proveedor_nit
    ? { ...pedido, proveedor: await leerProveedor(c, pedido.emergencia_id, pedido.proveedor_nit) }
    : pedido;
  return evaluar(estado, solicitud);
}

// RECHAZO de una acción que no es un evento del libro (p. ej. cambiar un parámetro) por rol o separación de funciones.
// Monto 0 y rubro GLOBAL: no toca el cuadre; tipo_intentado = la acción, para la línea de tiempo de auditoría.
export async function registrarRechazoAccion(
  r: { emergencia_id: string; usuario: string; accion: string; regla: string; motivo: string }, c: ClickHouseClient = cliente(),
): Promise<void> {
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: [{ id: crypto.randomUUID(), emergencia_id: r.emergencia_id, tipo: "RECHAZO", rubro: "GLOBAL", monto: 0, ts: ahora(),
      usuario: r.usuario, motivo: r.motivo, regla: r.regla, tipo_intentado: r.accion, pesos: {}, aprobaciones: [] }],
  });
}

// Rechazo que no decide la compuerta (rol o separación de funciones, regla R1) pero que igual queda en el libro.
// No mueve cupo, así que no pasa por la cola; el token de deduplicación es su id.
export async function registrarRechazo(pedido: Pedido, regla: string, motivo: string, c: ClickHouseClient = cliente()): Promise<Decision> {
  const v: Evento = {
    id: pedido.id, tipo: "RECHAZO", rubro: rubroDe(pedido), monto: montoDe(pedido),
    usuario: pedido.usuario, motivo, regla, tipo_intentado: pedido.tipo, actor_id: pedido.actor_id,
    proveedor_nit: pedido.tipo === "ASIGNACION" ? pedido.proveedor_nit : undefined,
    asignacion_id: pedido.tipo === "LIBERACION" ? pedido.asignacion_id : undefined,
  };
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: [{ ...v, emergencia_id: pedido.emergencia_id, ts: ahora(), pesos: {}, aprobaciones: "aprobaciones" in pedido ? pedido.aprobaciones ?? [] : [] }],
    clickhouse_settings: { insert_deduplication_token: pedido.id },
  });
  return { aceptado: false, regla, motivo, eventos: [v] };
}
