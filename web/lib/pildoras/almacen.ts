// Lectura y escritura de `pildoras` (append-only). Cada cambio de estado = una fila nueva; se lee con pildoras_vigentes.
// Escribe con el cliente de la app (lib/ch.ts); la API pública lee con el cliente de solo lectura (lib/publico).
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente, q } from "../ch.ts";
import { NO_SIMULADA } from "../emergencias.ts";
import type { Datos } from "./hechos.ts";
import type { Estado } from "./estados.ts";
import type { TextoClaude } from "./verificar.ts";

export type Pildora = TextoClaude & {
  id: string; emergencia_id: string; estado: Estado; ts: string; creada_ts: string; usuario: string; motivo: string;
  origen: "EVENTO" | "RESUMEN"; evento_id: string; fecha_resumen: string; generada_por: string;
  datos: string; modelo: string; mp4: string;
};

export type Fila = Omit<Pildora, "ts" | "creada_ts">;

const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");

export async function insertarEstado(f: Fila, c: ClickHouseClient = cliente()) {
  await c.insert({ table: "pildoras", format: "JSONEachRow", values: [{ ...f, ts: ahora() }] });
}

export const filaNueva = (p: {
  id: string; emergencia_id: string; estado: Estado; usuario: string; motivo?: string; origen: Fila["origen"];
  evento_id?: string; fecha_resumen?: string; generada_por: string; texto: TextoClaude; datos: Datos; modelo: string; mp4?: string;
}): Fila => ({
  id: p.id, emergencia_id: p.emergencia_id, estado: p.estado, usuario: p.usuario, motivo: p.motivo ?? "", origen: p.origen,
  evento_id: p.evento_id ?? "", fecha_resumen: p.fecha_resumen ?? "", generada_por: p.generada_por,
  titular: p.texto.titular, frase: p.texto.frase, regla_en_claro: p.texto.regla_en_claro,
  datos: JSON.stringify(p.datos), modelo: p.modelo, mp4: p.mp4 ?? "",
});

const COLS = `id, emergencia_id, toString(estado) AS estado, toString(ts) AS ts, toString(creada_ts) AS creada_ts, usuario, motivo,
  toString(origen) AS origen, evento_id, fecha_resumen, generada_por, titular, frase, regla_en_claro, datos, modelo, mp4`;
// Lectura fuerte: la cola tiene que ver el estado que se acaba de insertar.
const FUERTE = { select_sequential_consistency: "1" } as const;

export async function leerPildora(id: string, c: ClickHouseClient = cliente()): Promise<Pildora | undefined> {
  const rs = await c.query({ query: `SELECT ${COLS} FROM pildoras_vigentes WHERE id = {id:String}`, query_params: { id }, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return (await rs.json<Pildora>())[0];
}

export const listarPildoras = (f: { emergencia_id?: string; estados?: Estado[] } = {}) =>
  q<Pildora>(
    `SELECT ${COLS} FROM pildoras_vigentes
     WHERE (emergencia_id = {e:String} OR ({e:String} = '' AND ${NO_SIMULADA})) AND (length({est:Array(String)}) = 0 OR has({est:Array(String)}, toString(estado)))
     ORDER BY ts DESC, id LIMIT 200`,
    { e: f.emergencia_id ?? "", est: f.estados ?? [] },
  );
