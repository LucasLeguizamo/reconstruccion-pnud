// Sesión ciudadana (ADR 0037 §4). Solo servidor. Cookie propia firmada con SESION_SECRETO; no es un usuario de
// roles_asignados y nunca escribe en el libro. Los intentos fallidos de OTP se cuentan en memoria por desafío.
// ponytail: memoria de un proceso; en producción, contador en el proveedor de SMS o en una tabla con TTL.
import { createHmac, randomUUID } from "node:crypto";
import { cookies, headers } from "next/headers";
import { q } from "./ch.ts";
import { firmar, leerFirmado, redDe } from "./ciudadano.ts";

const COOKIE = "ciudadano";
const DISPOSITIVO = "dispositivo";
const DURACION_MS = 8 * 60 * 60 * 1000; // igual que la sesión de demo (PARAMETROS §17)
const DISPOSITIVO_MS = 5 * 365 * 86_400_000;

export function secreto(): string {
  const s = process.env.SESION_SECRETO;
  if (!s) throw new Error("Falta SESION_SECRETO en el entorno (.env de la raíz). Generalo con: openssl rand -hex 32");
  return s;
}

export async function iniciarCiudadano(id: string) {
  const exp = Date.now() + DURACION_MS;
  (await cookies()).set(COOKIE, firmar({ c: id, exp }, secreto()), { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(exp) });
}
export async function cerrarCiudadano() { (await cookies()).delete(COOKIE); }

export type Ciudadano = { id: string; estado: string; identidad: string; celular_mascara: string; creado_ts: string; clave_cel: string; pii_id: string };
export async function ciudadanoActual(): Promise<Ciudadano | null> {
  const t = leerFirmado<{ c: string; exp: number }>((await cookies()).get(COOKIE)?.value, secreto());
  if (!t) return null;
  const [c] = await q<Ciudadano>(`SELECT id, toString(estado) AS estado, toString(identidad) AS identidad, celular_mascara, toString(creado_ts) AS creado_ts,
    clave_cel, pii_id FROM ciudadanos_vigentes WHERE id = {id:String}`, { id: t.c });
  return c && c.estado === "ACTIVO" ? c : null;
}

// Origen de una escritura: dispositivo (cookie firmada de larga duración; solo se crea dentro de una acción) y red (prefijo
// de la IP). Los dos se guardan como HMAC: sirven para contar cuentas y reportes por equipo o red, no para identificar.
export async function origen(crear = true): Promise<{ dispositivo: string; red: string; ip: string }> {
  const s = secreto(), jar = await cookies(), h = await headers();
  let t = leerFirmado<{ d: string; exp: number }>(jar.get(DISPOSITIVO)?.value, s);
  if (!t && crear) {
    t = { d: randomUUID(), exp: Date.now() + DISPOSITIVO_MS };
    jar.set(DISPOSITIVO, firmar(t, s), { httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(t.exp) });
  }
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  return { dispositivo: t ? createHmac("sha256", s).update(`dispositivo:${t.d}`).digest("hex").slice(0, 24) : "", red: redDe(ip, s), ip };
}

const fallos = new Map<string, number>();
export const intentosOtp = (id: string) => fallos.get(id) ?? 0;
export const fallarOtp = (id: string) => { if (fallos.size > 10_000) fallos.clear(); fallos.set(id, intentosOtp(id) + 1); };
