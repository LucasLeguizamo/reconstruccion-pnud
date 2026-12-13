// Sesión ciudadana (ADR 0009 §4). Solo servidor. Cookie propia firmada con SESION_SECRETO; no es un usuario de
// roles_asignados y nunca escribe en el libro. Los intentos fallidos de OTP se cuentan en memoria por desafío.
// ponytail: memoria de un proceso; en producción, contador en el proveedor de SMS o en una tabla con TTL.
import { cookies } from "next/headers";
import { q } from "./ch.ts";
import { firmar, leerFirmado } from "./ciudadano.ts";

const COOKIE = "ciudadano";
const DURACION_MS = 8 * 60 * 60 * 1000; // igual que la sesión de demo (PARAMETROS §17)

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

export type Ciudadano = { id: string; estado: string; celular_mascara: string; creado_ts: string; clave_cel: string };
export async function ciudadanoActual(): Promise<Ciudadano | null> {
  const t = leerFirmado<{ c: string; exp: number }>((await cookies()).get(COOKIE)?.value, secreto());
  if (!t) return null;
  const [c] = await q<Ciudadano>(`SELECT id, toString(estado) AS estado, celular_mascara, toString(creado_ts) AS creado_ts, clave_cel FROM ciudadanos_vigentes WHERE id = {id:String}`, { id: t.c });
  return c && c.estado === "ACTIVO" ? c : null;
}

const fallos = new Map<string, number>();
export const intentosOtp = (id: string) => fallos.get(id) ?? 0;
export const fallarOtp = (id: string) => { if (fallos.size > 10_000) fallos.clear(); fallos.set(id, intentosOtp(id) + 1); };
