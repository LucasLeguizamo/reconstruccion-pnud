import { createClient, type ClickHouseClient } from "@clickhouse/client";

// Solo se importa desde código de servidor; las credenciales no llevan NEXT_PUBLIC_ y nunca llegan al navegador.
export const cliente = (database = process.env.PNUD_DB ?? "pnud") => // igual que db/*.sh; CLICKHOUSE_DATABASE del .env apunta a default
  createClient({
    url: process.env.CLICKHOUSE_URL,
    username: process.env.CLICKHOUSE_USER,
    password: process.env.CLICKHOUSE_PASSWORD,
    database,
    // La compuerta lee lo que acaba de escribir: inserts síncronos (libro.ts pide además lectura consistente).
    clickhouse_settings: { async_insert: 0 },
  });

const ch = cliente();

export async function q<T>(query: string, query_params: Record<string, unknown> = {}, c: ClickHouseClient = ch): Promise<T[]> {
  const rs = await c.query({ query, query_params, format: "JSONEachRow" });
  return rs.json<T>();
}
