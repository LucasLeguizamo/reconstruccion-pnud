// Escritura y lectura de parámetros sin dependencias de Next: la usan los paneles (vía paneles.ts), el programador y
// los scripts de terminal.
import { cliente, q } from "./ch.ts";

export const aCH = (d: Date = new Date()) => d.toISOString().replace("T", " ").replace("Z", "");

export const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");

// Parámetros vigentes de la emergencia (única fuente de números, PARAMETROS.md). Falla cerrado si falta alguno.
export async function prm<K extends string>(e: string, claves: readonly K[]): Promise<Record<K, number>> {
  const r = await q<{ clave: string; v: number }>(
    `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) WHERE clave IN {k:Array(String)}`,
    { e, k: [...claves] });
  const m = Object.fromEntries(r.map((x) => [x.clave, Number(x.v)]));
  const falta = claves.filter((k) => m[k] === undefined);
  if (falta.length) throw new Error(`faltan parámetros: ${falta.join(", ")} (aplicá db/schema.sql)`);
  return m as Record<K, number>;
}

export async function insertar(table: string, values: Record<string, unknown>[]) {
  await cliente().insert({ table, values, format: "JSONEachRow", clickhouse_settings: { async_insert: 0 } });
}

// Alerta explicable (tabla `alertas`): regla, nivel, entidad, el número y el umbral, y si la fuente fue simulada.
export async function alerta(e: string, a: { regla: string; nivel: "INFO" | "ALERTA" | "BLOQUEA"; entidad_tipo: string; entidad_id: string;
  detalle: string; valor?: number; umbral?: number; unidad?: string; evidencia?: unknown; simulada?: boolean; id?: string }) {
  await insertar("alertas", [{ id: a.id ?? crypto.randomUUID(), emergencia_id: e, regla: a.regla, nivel: a.nivel, entidad_tipo: a.entidad_tipo,
    entidad_id: a.entidad_id, valor: a.valor ?? 0, umbral: a.umbral ?? 0, unidad: a.unidad ?? "", detalle: a.detalle,
    evidencia: a.evidencia === undefined ? "" : JSON.stringify(a.evidencia), fuente_simulada: a.simulada ? 1 : 0, estado: "ABIERTA",
    resuelta_por: "", version: Date.now(), ts: aCH() }]);
}
