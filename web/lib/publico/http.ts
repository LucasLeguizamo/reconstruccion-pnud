// Envoltura común de los GET de /api/v1: límite por IP, caché corta, CORS y errores en JSON.
// CORS también se fija en next.config.ts (headers) para cubrir el OPTIONS automático de Next.
import { connection } from "next/server";
import { ErrorApi } from "./datos.ts";
import { CORS, RATE, permitir } from "./limites.ts";

export { CORS };

// ponytail: caché corta en la CDN para no golpear ClickHouse; el dato puede llegar hasta ~10 s tarde.
const CACHE = "public, s-maxage=10, stale-while-revalidate=30";

const ipDe = (req: Request) =>
  req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";

export async function responder(req: Request, fn: (sp: URLSearchParams) => Promise<unknown>): Promise<Response> {
  await connection(); // siempre en el momento del pedido, nunca prerenderizado en el build
  const r = permitir(ipDe(req));
  const base = { ...CORS, "X-RateLimit-Limit": String(RATE.max), "X-RateLimit-Remaining": String(r.restantes) };
  if (!r.ok)
    return Response.json({ error: `demasiadas consultas: máximo ${RATE.max} por minuto por IP` },
      { status: 429, headers: { ...base, "Retry-After": String(r.reintentar_s) } });
  try {
    const datos = await fn(new URL(req.url).searchParams);
    return Response.json(datos, { headers: { ...base, "Cache-Control": CACHE } });
  } catch (e) {
    if (e instanceof ErrorApi) return Response.json({ error: e.message }, { status: e.status, headers: base });
    console.error("api/v1", e);
    return Response.json({ error: "error consultando la base" }, { status: 500, headers: base });
  }
}
