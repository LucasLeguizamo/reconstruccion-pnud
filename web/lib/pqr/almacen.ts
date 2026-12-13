// Lectura y escritura de `pqr` (append-only). Cada cambio de estado = una fila nueva con todo el contenido; se lee con
// pqr_vigentes. Escribe con el cliente de la app (lib/ch.ts); la API pública lee con el de solo lectura (lib/publico).
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente, q } from "../ch.ts";
import type { Estado } from "./estados.ts";

export type Pqr = {
  id: string; emergencia_id: string; estado: Estado; ts: string; preparada_ts: string; usuario: string; motivo: string;
  origen: "ALERTA" | "RECHAZO"; origen_id: string; regla: string; nivel: string; causantes: string[]; eventos_ids: string[];
  preparada_por: string; firmada_por: string; firmada_ts: string | null; radicado: string; radicado_fecha: string | null;
  destinatario: string; canal: string; asunto: string; texto: string; datos: string;
};
export type Fila = Omit<Pqr, "ts" | "preparada_ts">;

export const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");

export async function insertarEstado(f: Fila, c: ClickHouseClient = cliente()) {
  await c.insert({ table: "pqr", format: "JSONEachRow", values: [{ ...f, ts: ahora() }] });
}

const COLS = `id, emergencia_id, toString(estado) AS estado, toString(ts) AS ts, toString(preparada_ts) AS preparada_ts, usuario, motivo,
  toString(origen) AS origen, origen_id, regla, nivel, causantes, eventos_ids, preparada_por, firmada_por,
  if(isNull(firmada_ts), NULL, toString(firmada_ts)) AS firmada_ts, radicado,
  if(isNull(radicado_fecha), NULL, toString(radicado_fecha)) AS radicado_fecha, destinatario, canal, asunto, texto, datos`;
// Lectura fuerte: la decisión tiene que ver el estado que se acaba de insertar.
const FUERTE = { select_sequential_consistency: "1" } as const;

export async function leerPqr(id: string, c: ClickHouseClient = cliente()): Promise<Pqr | undefined> {
  const rs = await c.query({ query: `SELECT ${COLS} FROM pqr_vigentes WHERE id = {id:String}`, query_params: { id }, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return (await rs.json<Pqr>())[0];
}

// PQR viva (no DESCARTADA) de una anomalía: una sola por origen.
export async function vivaDe(emergencia_id: string, origen_id: string, c: ClickHouseClient = cliente()): Promise<Pqr | undefined> {
  const rs = await c.query({
    query: `SELECT ${COLS} FROM pqr_vigentes WHERE emergencia_id = {e:String} AND origen_id = {o:String} AND estado != 'DESCARTADA' ORDER BY ts DESC LIMIT 1`,
    query_params: { e: emergencia_id, o: origen_id }, format: "JSONEachRow", clickhouse_settings: FUERTE,
  });
  return (await rs.json<Pqr>())[0];
}

export const listarPqr = (f: { emergencia_id?: string } = {}) =>
  q<Pqr>(`SELECT ${COLS} FROM pqr_vigentes WHERE ({e:String} = '' OR emergencia_id = {e:String}) ORDER BY ts DESC, id LIMIT 200`,
    { e: f.emergencia_id ?? "" });

// Orígenes con PQR viva en una emergencia → estado, para que las pantallas muestren «PQR FIRMADA» en vez del botón.
export async function estadoPorOrigen(emergencia_id: string): Promise<Map<string, { id: string; estado: Estado }>> {
  const f = await q<{ origen_id: string; id: string; estado: Estado }>(
    `SELECT origen_id, id, toString(estado) AS estado FROM pqr_vigentes WHERE emergencia_id = {e:String} AND estado != 'DESCARTADA'`, { e: emergencia_id });
  return new Map(f.map((x) => [x.origen_id, { id: x.id, estado: x.estado }]));
}
