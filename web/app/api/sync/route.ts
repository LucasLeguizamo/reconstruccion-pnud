// Sincronización con SECOP (PARAMETROS §25). POST corre una sincronización:
//   - cron cada sync_intervalo_horas: `Authorization: Bearer $SYNC_TOKEN` (usuario «sistema», origen CRON), todas las emergencias o ?e=
//   - «sincronizar ahora»: sesión con rol SUPERVISOR en la emergencia (origen MANUAL)
// GET devuelve la última corrida de ?e= (lectura pública, sin PII).
import { timingSafeEqual } from "node:crypto";
import { q } from "@/lib/ch.ts";
import { exigir, Rechazo } from "@/lib/sesion.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { sincronizar } from "@/lib/sync.ts";

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

function tokenValido(req: Request): boolean {
  const esperado = process.env.SYNC_TOKEN ?? "";
  const dado = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return !!esperado && dado.length === esperado.length && timingSafeEqual(Buffer.from(dado), Buffer.from(esperado));
}

export async function POST(req: Request) {
  const e = new URL(req.url).searchParams.get("e") ?? "";
  if (tokenValido(req)) {
    const ids = e ? [e] : (await q<{ id: string }>(`SELECT id FROM emergencias FINAL`)).map((x) => x.id);
    const corridas = [];
    for (const id of ids) corridas.push({ emergencia_id: id, ...(await sincronizar(id, "sistema", "CRON")) });
    return json({ origen: "CRON", corridas });
  }
  if (!e) return json({ error: "falta ?e=<emergencia>" }, 400);
  try {
    const u = await exigir(ACCION_ROL.sincronizar, e, "sincronizar con SECOP");
    return json({ origen: "MANUAL", emergencia_id: e, ...(await sincronizar(e, u.id, "MANUAL")) });
  } catch (err) {
    if (err instanceof Rechazo) return json({ error: { regla: err.regla, motivo: err.motivo } }, 403);
    throw err;
  }
}

export async function GET(req: Request) {
  const e = new URL(req.url).searchParams.get("e") ?? "";
  if (!e) return json({ error: "falta ?e=<emergencia>" }, 400);
  const filas = await q<{ corrida_id: string; ts: string; origen: string; detalle: string }>(
    `SELECT corrida_id, toString(ts) AS ts, toString(origen) AS origen, detalle FROM sincronizaciones
     WHERE emergencia_id = {e:String} AND resultado = 'CORRIDA' ORDER BY ts DESC LIMIT 1`, { e });
  return json(filas[0] ? { ...filas[0], detalle: JSON.parse(filas[0].detalle) } : { corrida_id: null });
}
