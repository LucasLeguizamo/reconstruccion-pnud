// Rate limit y CORS sin dependencias de Next (se prueban con node --test).
// ponytail: rate limit en memoria por proceso; en producción va en Vercel Firewall (regla por IP en /api/v1/*).
export const RATE = { ventana_ms: 60_000, max: 60 };
const contadores = new Map<string, { desde: number; n: number }>();

export function permitir(ip: string, ahora = Date.now()): { ok: boolean; reintentar_s: number; restantes: number } {
  const c = contadores.get(ip);
  if (!c || ahora - c.desde >= RATE.ventana_ms) {
    if (contadores.size > 10_000) contadores.clear(); // sin crecer sin límite
    contadores.set(ip, { desde: ahora, n: 1 });
    return { ok: true, reintentar_s: 0, restantes: RATE.max - 1 };
  }
  c.n++;
  return { ok: c.n <= RATE.max, reintentar_s: Math.ceil((c.desde + RATE.ventana_ms - ahora) / 1000), restantes: Math.max(0, RATE.max - c.n) };
}

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};
