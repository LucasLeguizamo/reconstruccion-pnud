// Autorización del cron del ciclo de auditoría (ADR 0032): Vercel manda «Authorization: Bearer $CRON_SECRET» a las rutas de
// crons cuando la variable existe en el proyecto. Sin CRON_SECRET configurado la ruta no corre para nadie (falla cerrada):
// el ciclo escribe en la base y gasta créditos de Croma.
import { timingSafeEqual } from "node:crypto";

export type Autorizacion = { ok: true } | { ok: false; status: 401 | 503; motivo: string };

export function autorizarCron(authorization: string | null, secreto = process.env.CRON_SECRET): Autorizacion {
  if (!secreto) return { ok: false, status: 503, motivo: "falta CRON_SECRET en el servidor: el ciclo no corre sin él" };
  const esperado = Buffer.from(`Bearer ${secreto}`);
  const dado = Buffer.from(authorization ?? "");
  if (dado.length !== esperado.length || !timingSafeEqual(dado, esperado)) return { ok: false, status: 401, motivo: "no autorizado" };
  return { ok: true };
}
