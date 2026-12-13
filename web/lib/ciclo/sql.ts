// Corre un archivo .sql del ciclo de auditoría (db/ingesta, db/agentes, db/auditoria, db/queries) sentencia por sentencia,
// con parámetros de ClickHouse ({clave:Tipo}). Es el mismo contrato que db/sql.sh (ADR 0032): bash y el cron de Vercel leen
// los mismos archivos, el SQL vive en un solo lugar.
//   - Partir: se quitan los comentarios «--» y una línea que termina en «;» cierra la sentencia (igual que db/apply.sh).
//   - Un SELECT devuelve su resultado como líneas de texto (TSVRaw): así un paso deja en el log lo que encontró.
//   - __INCLUIR(db/ruta.sql)__ se reemplaza por ese archivo; __CONSULTA__, por opc.consulta (plantilla de los agentes C1–C5).
//   - opc.dedup pone insert_deduplication_token = <dedup>-<n> en la sentencia n: reintentar no duplica.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ClickHouseClient } from "@clickhouse/client";

// Raíz del repo: el servidor de Next corre desde web/ (igual que lib/publico/ch.ts); los .sql entran al despliegue por
// outputFileTracingIncludes (next.config.ts).
export const RAIZ = join(process.cwd(), "..");
// Los archivos los incluye outputFileTracingIncludes (next.config.ts): sin el ignore, la ruta dinámica arrastra todo el repo.
export const leer = (ruta: string) => readFileSync(join(/*turbopackIgnore: true*/ RAIZ, ruta), "utf8");

/** Parte un archivo .sql como db/apply.sh y db/sql.sh: sin comentarios «--», una línea que termina en «;» cierra la sentencia. */
export function sentencias(texto: string): string[] {
  const out: string[] = [];
  let buf = "";
  for (const linea of texto.split("\n")) {
    const l = linea.replace(/[ \t\r\f\v]*--.*$/, "");
    if (/\S/.test(l)) buf += `${l}\n`;
    if (/;\s*$/.test(l)) { out.push(buf.replace(/;\s*\n$/, "\n")); buf = ""; }
  }
  return out.filter((s) => /\S/.test(s));
}

const esSelect = (s: string) => /^\s*(SELECT|WITH)\b/i.test(s);

export function expandir(sentencia: string, consulta?: string): string {
  const s = consulta === undefined ? sentencia : sentencia.split("__CONSULTA__").join(consulta);
  return s.replace(/__INCLUIR\(([^)]+)\)__/g, (_, ruta: string) => leer(ruta));
}

export type OpcSql = { consulta?: string; dedup?: string };

/** Corre el archivo (ruta desde la raíz del repo) y devuelve las líneas que imprimieron sus SELECT. */
export async function correrSql(c: ClickHouseClient, ruta: string, params: Record<string, unknown> = {}, opc: OpcSql = {}): Promise<string[]> {
  const lineas: string[] = [];
  for (const [i, s] of sentencias(leer(ruta)).entries()) {
    const query = expandir(s, opc.consulta);
    const clickhouse_settings = opc.dedup ? { insert_deduplication_token: `${opc.dedup}-${i + 1}` } : undefined;
    try {
      if (esSelect(s)) {
        const rs = await c.query({ query, query_params: params, format: "TabSeparatedRaw", clickhouse_settings });
        lineas.push(...(await rs.text()).split("\n").filter((x) => x !== ""));
      } else {
        await c.command({ query, query_params: params, clickhouse_settings });
      }
    } catch (e) {
      throw new Error(`sentencia ${i + 1} de ${ruta}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return lineas;
}
