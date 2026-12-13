// Rate limit y CORS sin dependencias de Next (se prueban con node --test).
// ponytail: rate limit en memoria por proceso; en producción va en Vercel Firewall (regla por IP en /api/v1/*).
export type Permiso = { ok: boolean; reintentar_s: number; restantes: number };

// Ventana fija por clave (IP). Cada limitador tiene su propio contador: la API pública y los rechazos anónimos de
// exigir() (PARAMETROS §17) no se descuentan entre sí.
export function limitador(ventana_ms: number, max: number) {
  const contadores = new Map<string, { desde: number; n: number }>();
  return (ip: string, ahora = Date.now()): Permiso => {
    const c = contadores.get(ip);
    if (!c || ahora - c.desde >= ventana_ms) {
      if (contadores.size > 10_000) contadores.clear(); // sin crecer sin límite
      contadores.set(ip, { desde: ahora, n: 1 });
      return { ok: true, reintentar_s: 0, restantes: max - 1 };
    }
    c.n++;
    return { ok: c.n <= max, reintentar_s: Math.ceil((c.desde + ventana_ms - ahora) / 1000), restantes: Math.max(0, max - c.n) };
  };
}

// PARAMETROS §18 `api_rate_limit_ip_por_minuto`.
export const RATE = { ventana_ms: 60_000, max: 60 };
export const permitir = limitador(RATE.ventana_ms, RATE.max);

// PARAMETROS §17 `rechazos_anonimos_ip_por_minuto`: rechazos sin sesión que se escriben (alerta R1 + RECHAZO) por IP.
export const RATE_RECHAZO_ANONIMO = { ventana_ms: 60_000, max: 10 };
export const permitirRechazoAnonimo = limitador(RATE_RECHAZO_ANONIMO.ventana_ms, RATE_RECHAZO_ANONIMO.max);

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// PARAMETROS §25 `escrituras_publicas_ip_por_minuto`: registros de proveedores y ciudadanos, pedidos de OTP y reportes
// sin sesión de rol (antibots junto con el CAPTCHA y el OTP).
export const RATE_ESCRITURA_PUBLICA = { ventana_ms: 60_000, max: 10 };
export const permitirEscrituraPublica = limitador(RATE_ESCRITURA_PUBLICA.ventana_ms, RATE_ESCRITURA_PUBLICA.max);
