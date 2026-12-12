// Cliente de ClickHouse SOLO LECTURA para la API pública. Nunca llama a Croma: solo lee lo que ya está en la base.
// readonly=2: ClickHouse rechaza cualquier escritura o DDL aunque el SQL la pidiera, y deja fijar los topes de abajo.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@clickhouse/client";

// ponytail: límites operativos (no son reglas de negocio, por eso no viven en PARAMETROS.md).
export const LIMITES = {
  max_execution_time: 10, // s por consulta
  max_result_rows: 5000, // filas por consulta; la paginación nunca pide más que LIMITE_PAGINA_MAX
};

const ch = createClient({
  url: process.env.CLICKHOUSE_URL,
  username: process.env.CLICKHOUSE_USER,
  password: process.env.CLICKHOUSE_PASSWORD,
  database: process.env.PNUD_DB ?? "pnud",
  clickhouse_settings: {
    readonly: "2",
    max_execution_time: LIMITES.max_execution_time,
    max_result_rows: String(LIMITES.max_result_rows),
    result_overflow_mode: "throw",
    // Montos COP < 2^53: salen como número JSON, no como texto.
    output_format_json_quote_64bit_integers: 0,
    output_format_json_quote_decimals: 0,
  },
});

export async function leer<T = Record<string, unknown>>(query: string, query_params: Record<string, unknown> = {}): Promise<T[]> {
  const rs = await ch.query({ query, query_params, format: "JSONEachRow" });
  return rs.json<T>();
}

// Las consultas de db/queries se leen del disco tal cual (misma fuente que db/query.sh y verificar.sh).
// next.config.ts las incluye en el trazado de archivos para el despliegue.
const cache = new Map<string, string>();
export function sql(archivo: string): string {
  let s = cache.get(archivo);
  if (!s) {
    s = readFileSync(join(process.cwd(), "..", "db", "queries", archivo), "utf8");
    cache.set(archivo, s);
  }
  return s;
}

// Paginar una consulta de db/queries sin tocar su texto.
export const paginada = (archivo: string) => `SELECT * FROM (\n${sql(archivo)}\n) LIMIT {limite:UInt32} OFFSET {offset:UInt32}`;
