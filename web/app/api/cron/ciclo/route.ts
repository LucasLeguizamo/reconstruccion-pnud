// Cron de Vercel del ciclo de auditoría (ADR 0032, PARAMETROS §21 «Ciclo de auditoría»). web/vercel.json lo llama dos veces al
// día: ?fase=ingesta y, una hora después, ?fase=auditoria. A mano (con el mismo Bearer):
//   GET /api/cron/ciclo?fase=todo&presupuesto=0&forzar=1
//   fase        ingesta | auditoria | todo (por defecto todo)
//   presupuesto créditos de Croma para este ciclo, reemplaza ciclo_croma_presupuesto (0 = no consulta Croma)
//   forzar=1    corre aunque la fase ya haya corrido OK hace menos de las horas de PARAMETROS §21
// Responde 200 si el ciclo terminó OK (o ya había corrido), 409 si otro ciclo está en curso y 500 si algún paso falló; el
// cuerpo trae los pasos, el delta y el resumen. La compuerta (instanciaUnica, ADR 0027) no interviene: el ciclo no escribe
// en el libro, solo en las tablas de observación y auditoría.
import { cliente } from "@/lib/ch.ts";
import { autorizarCron } from "@/lib/ciclo/autorizacion.ts";
import { correrCiclo, FASES, type Fase } from "@/lib/ciclo/ciclo.ts";

// PARAMETROS §21: tope de la función (300 s es el máximo del plan Hobby y el valor por defecto en todos los planes) y margen
// antes del tope en que no se empieza un paso nuevo.
export const maxDuration = 300;
const MARGEN_S = 45;
const HORAS_ENTRE_CICLOS = 12;

export async function GET(req: Request) {
  const a = autorizarCron(req.headers.get("authorization"));
  if (!a.ok) return Response.json({ error: a.motivo }, { status: a.status });

  const u = new URL(req.url);
  const fase = (u.searchParams.get("fase") ?? "todo") as Fase;
  if (!FASES.includes(fase)) return Response.json({ error: `fase invalida: ${fase} (ingesta, auditoria o todo)` }, { status: 400 });
  const p = u.searchParams.get("presupuesto");
  if (p !== null && !/^\d+$/.test(p)) return Response.json({ error: "presupuesto: un entero >= 0" }, { status: 400 });

  const c = cliente(undefined, {
    request_timeout: (maxDuration - 10) * 1000,
    // Consultas largas (url() contra datos.gov.co): cabeceras de progreso para que el balanceador no corte la conexión.
    clickhouse_settings: { async_insert: 0, send_progress_in_http_headers: 1, http_headers_progress_interval_ms: "20000" },
  });
  try {
    const r = await correrCiclo(c, {
      fase, maxDuracion: maxDuration, margen: MARGEN_S, horasEntreCiclos: HORAS_ENTRE_CICLOS, forzar: u.searchParams.get("forzar") === "1",
      presupuestoCroma: p === null ? undefined : Number(p), origen: req.headers.get("user-agent")?.startsWith("vercel-cron") ? "vercel-cron" : "manual",
    });
    return Response.json(r, { status: r.estado === "OCUPADO" ? 409 : r.estado === "ERROR" ? 500 : 200, headers: { "Cache-Control": "no-store" } });
  } finally {
    await c.close();
  }
}
