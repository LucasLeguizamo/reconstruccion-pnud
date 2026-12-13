// Permisos y separación de funciones: funciones puras (sin cookies, sin ClickHouse), probadas en test/permisos.test.ts.
// sesion.ts las usa con los roles que lee de `roles_vigentes` y la cookie que firma.
import { createHmac, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

// CONTRATISTA, PROVEEDOR y CONTROL: paneles por actor (ADR 0029). CONTROL (Contraloría) solo lee el panel de validadores.
export const ROLES = ["COORDINADOR", "APROBADOR", "REVISOR_COMPRAS", "RECEPTOR", "PAGADOR", "SUPERVISOR", "COMUNICACIONES",
  "CONTRATISTA", "PROVEEDOR", "CONTROL"] as const;
export type Rol = (typeof ROLES)[number];
export type RolAsignado = { rol: Rol; emergencia_id: string };

// Qué rol exige cada acción que escribe. Leer es público: ninguna lectura aparece aquí.
export const ACCION_ROL = {
  asignar: "COORDINADOR",
  adicion: "COORDINADOR",
  reduccion: "COORDINADOR",
  reprogramar: "COORDINADOR",
  resolver_sobregiro: "COORDINADOR",
  segunda_firma: "APROBADOR",
  validar_proveedor: "REVISOR_COMPRAS",
  cargar_factura: "REVISOR_COMPRAS",
  resolver_alerta: "REVISOR_COMPRAS", // resolver una alerta que retiene un pago; siempre con segunda firma (ADR 0007)
  recibido: "RECEPTOR",
  pago: "PAGADOR",
  cambiar_parametros: "SUPERVISOR",
  aprobar_pildora: "COMUNICACIONES", // aprobar o rechazar una píldora para la ciudadanía (ADR 0004)
  // Paneles por actor (ADR 0029, PARAMETROS §17 y §25). La plata sigue pasando por la compuerta.
  solicitar_gasto: "CONTRATISTA",
  decidir_solicitud: "COORDINADOR",
  asignar_solicitud: "CONTRATISTA", // convierte una solicitud APROBADA en ASIGNACION (la compuerta decide el cupo)
  cargar_soporte: "CONTRATISTA", // factura (con CUFE validado en la DIAN) y constancia de recibido de SU asignación
  abrir_convocatoria: "COORDINADOR",
  postular: "PROVEEDOR",
  registrar_donacion: "COORDINADOR",
  cambio_presupuesto: "COORDINADOR", // siempre con segunda firma de un APROBADOR de otra entidad
  revisar_reporte: "REVISOR_COMPRAS",
  responder_reporte: "CONTRATISTA", // derecho de respuesta sobre SU asignación, sin saber quién reportó
  sincronizar: "SUPERVISOR",
  firmar_pqr: "SUPERVISOR", // firmar el borrador de una PQR a la Contraloría (ADR 0012, PARAMETROS §22)
  radicar_pqr: "SUPERVISOR", // registrar el número de radicado que devolvió el canal oficial
  descartar_pqr: "SUPERVISOR", // descartar una PQR con justificación
  responder_pqrs: "COORDINADOR", // tramitar, responder o trasladar una PQRS ciudadana dirigida a SU entidad (Ley 1755 de 2015)
  decidir_hallazgo_sync: "COORDINADOR", // registrar en la plataforma, escalar a la Contraloría o descartar un hallazgo de SECOP
} as const satisfies Record<string, Rol>;
export type Accion = keyof typeof ACCION_ROL;

// '*' = el rol vale en todas las emergencias.
export const tieneRol = (roles: RolAsignado[], rol: Rol, emergencia_id: string) =>
  roles.some((r) => r.rol === rol && (r.emergencia_id === emergencia_id || r.emergencia_id === "*"));

export const rolesEn = (roles: RolAsignado[], emergencia_id: string): Rol[] =>
  [...new Set(roles.filter((r) => r.emergencia_id === emergencia_id || r.emergencia_id === "*").map((r) => r.rol))];

// ── Separación de funciones ──────────────────────────────────────────────────────────────────────────────
// Devuelve el motivo del conflicto (regla R1) o null. Los ids son usuario_id, nunca nombres.
export type Caso =
  | { tipo: "FIRMA"; solicitante: string; aprobadores: string[] } // (1) nadie se firma a sí mismo
  | { tipo: "EXCEPCION"; solicitante: string; aprobador: string; excepcion: string } // (2) nadie aprueba su propia excepción
  | { tipo: "PAGO"; factura_id: string; receptor: string; pagador: string } // (3) quien recibió no paga
  | { tipo: "PILDORA"; pildora_id: string; generador: string; aprobador: string } // (4) quien generó una píldora no la aprueba
  | { tipo: "SOLICITUD"; solicitud_id: string; solicitante: string; decisor: string } // (5) quien pidió el gasto no lo aprueba
  | { tipo: "ENTIDAD"; solicitante: string; aprobador: string; entidad_solicitante: string; entidad_aprobador: string } // (6) otra entidad
  | { tipo: "PQR"; pqr_id: string; causantes: string[]; firmante: string }; // (7) quien originó la anomalía no decide su PQR

export function conflictoFunciones(c: Caso): string | null {
  if (c.tipo === "FIRMA") {
    if (c.aprobadores.includes(c.solicitante)) return `${c.solicitante} no puede dar la segunda firma de su propia solicitud`;
    return null;
  }
  if (c.tipo === "EXCEPCION")
    return c.aprobador === c.solicitante ? `${c.solicitante} pidió la excepción «${c.excepcion}» y no puede aprobarla` : null;
  if (c.tipo === "PQR")
    return c.causantes.includes(c.firmante)
      ? `${c.firmante} originó la anomalía que reporta la PQR ${c.pqr_id} y no puede firmarla, radicarla ni descartarla`
      : null;
  if (c.tipo === "PILDORA")
    return c.generador === c.aprobador ? `${c.aprobador} generó la píldora ${c.pildora_id} y no puede aprobarla ni rechazarla` : null;
  if (c.tipo === "SOLICITUD")
    return c.solicitante === c.decisor ? `${c.decisor} creó la solicitud ${c.solicitud_id} y no puede aprobarla ni bloquearla` : null;
  if (c.tipo === "ENTIDAD") {
    if (c.aprobador === c.solicitante) return `${c.solicitante} no puede dar la segunda firma de su propio cambio de presupuesto`;
    if (!c.entidad_solicitante || !c.entidad_aprobador)
      return `sin entidad registrada para ${!c.entidad_solicitante ? c.solicitante : c.aprobador}: la doble aprobación exige saber de qué entidad es cada firma`;
    return c.entidad_aprobador === c.entidad_solicitante
      ? `${c.aprobador} es de ${c.entidad_aprobador}, la misma entidad que ${c.solicitante}: el cambio de presupuesto exige la firma de otra entidad`
      : null;
  }
  return c.receptor === c.pagador
    ? `${c.pagador} registró el recibido de la factura ${c.factura_id} y no puede registrar su pago`
    : null;
}

// ── Cookie de sesión firmada (HMAC-SHA256) ───────────────────────────────────────────────────────────────
// Lleva solo usuario_id y expiración; los roles se leen de roles_vigentes en cada exigir().
export type Contenido = { u: string; exp: number }; // exp en ms desde epoch

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const hmac = (datos: string, secreto: string) => createHmac("sha256", secreto).update(datos).digest();

export function firmarSesion(c: Contenido, secreto: string): string {
  const datos = b64(JSON.stringify(c));
  return `${datos}.${b64(hmac(datos, secreto))}`;
}

export function leerSesion(token: string | undefined, secreto: string, ahora = Date.now()): Contenido | null {
  if (!token) return null;
  const [datos, firma, ...resto] = token.split(".");
  if (!datos || !firma || resto.length) return null;
  const esperada = hmac(datos, secreto);
  const dada = Buffer.from(firma, "base64url");
  if (dada.length !== esperada.length || !timingSafeEqual(dada, esperada)) return null;
  try {
    const c = JSON.parse(Buffer.from(datos, "base64url").toString("utf8")) as Contenido;
    if (typeof c.u !== "string" || !c.u || typeof c.exp !== "number" || c.exp <= ahora) return null;
    return c;
  } catch {
    return null;
  }
}

// ── PIN: scrypt$N$r$p$salt_hex$hash_hex (formato de roles_asignados.pin_hash) ────────────────────────────
// Los parámetros salen del propio hash, no de este archivo.
const scrypt = (pin: string, sal: Buffer, largo: number, o: ScryptOptions) =>
  new Promise<Buffer>((ok, mal) => scryptCb(pin, sal, largo, o, (e, k) => (e ? mal(e) : ok(k))));

export async function hashPin(pin: string): Promise<string> {
  const { randomBytes } = await import("node:crypto");
  const N = 16384, r = 8, p = 1;
  const sal = randomBytes(16);
  const k = await scrypt(pin, sal, 32, { N, r, p, maxmem: 256 * N * r });
  return `scrypt$${N}$${r}$${p}$${sal.toString("hex")}$${k.toString("hex")}`;
}

export async function verificarPin(pin: string, pin_hash: string): Promise<boolean> {
  const [alg, N, r, p, sal, hash, ...resto] = pin_hash.split("$");
  if (alg !== "scrypt" || resto.length || !sal || !hash) return false;
  const esperado = Buffer.from(hash, "hex");
  if (!esperado.length) return false;
  const n = Number(N), rr = Number(r), pp = Number(p);
  if (![n, rr, pp].every(Number.isSafeInteger)) return false;
  // scrypt usa 128·N·r bytes; maxmem con el doble de holgura (constante del algoritmo, no un parámetro de negocio).
  const k = await scrypt(pin, Buffer.from(sal, "hex"), esperado.length, { N: n, r: rr, p: pp, maxmem: 256 * n * rr });
  return timingSafeEqual(k, esperado);
}
