// CSV público del tablero (ADR 0003 y 0009): cuadre por rubro, alertas activas por regla y bloqueos por regla.
// Sin datos personales: solo columnas de la allowlist de lib/publico/redaccion.ts más conteos agregados.
import { leer } from "@/lib/publico/ch.ts";
import { proyectar } from "@/lib/publico/redaccion.ts";
import { cuadre, emergencia } from "@/lib/paneles.ts";

const celda = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export async function GET(req: Request) {
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const e = await emergencia(sp);
  const [rubros, alertas, bloqueos] = await Promise.all([
    cuadre(e),
    leer<{ regla: string; nivel: string; n: string }>(
      `SELECT regla, toString(nivel) AS nivel, count() AS n FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA' AND regla != 'R1'
       GROUP BY regla, nivel ORDER BY regla`, { e }),
    leer<{ regla: string; n: string; monto: string }>(
      `SELECT regla, count() AS n, sum(monto) AS monto FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' GROUP BY regla ORDER BY regla`, { e }),
  ]);
  const filas: unknown[][] = [["seccion", "rubro", "nombre", "tope", "asignado", "ejecutado", "pagado", "saldo", "uso_pct", "estado", "regla", "nivel", "cantidad", "monto_bloqueado"]];
  for (const r of proyectar("cuadre", rubros))
    filas.push(["cuadre", r.rubro, r.nombre, r.tope, r.comprometido, r.causado, r.pagado, r.disponible, r.uso_pct, r.estado, "", "", "", ""]);
  for (const a of alertas) filas.push(["alertas_activas", "", "", "", "", "", "", "", "", "", a.regla, a.nivel, a.n, ""]);
  for (const b of bloqueos) filas.push(["bloqueos", "", "", "", "", "", "", "", "", "", b.regla, "", b.n, b.monto]);
  const csv = "﻿" + filas.map((f) => f.map(celda).join(",")).join("\n") + "\n";
  return new Response(csv, { headers: {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="transparencia-${e}-${new Date().toISOString().slice(0, 10)}.csv"`,
  } });
}
