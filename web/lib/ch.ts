import { createClient, type ClickHouseClient, type ClickHouseClientConfigOptions } from "@clickhouse/client";

// Solo se importa desde código de servidor; las credenciales no llevan NEXT_PUBLIC_ y nunca llegan al navegador.
// extra: opciones del cliente para un uso puntual (el ciclo de auditoría pide un request_timeout largo, ADR 0032).
export const cliente = (database = process.env.PNUD_DB ?? "pnud", extra: ClickHouseClientConfigOptions = {}) => // igual que db/*.sh; CLICKHOUSE_DATABASE del .env apunta a default
  createClient({
    url: process.env.CLICKHOUSE_URL,
    username: process.env.CLICKHOUSE_USER,
    password: process.env.CLICKHOUSE_PASSWORD,
    database,
    // La compuerta lee lo que acaba de escribir: inserts síncronos (libro.ts pide además lectura consistente).
    clickhouse_settings: { async_insert: 0 },
    ...extra,
  });

const ch = cliente();

export async function q<T>(query: string, query_params: Record<string, unknown> = {}, c: ClickHouseClient = ch): Promise<T[]> {
  const rs = await c.query({ query, query_params, format: "JSONEachRow" });
  return rs.json<T>();
}
