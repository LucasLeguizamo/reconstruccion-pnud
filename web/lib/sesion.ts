// Sesión y permisos de escritura. Solo servidor (lee cookies y ClickHouse).
// Leer es público: nada de esto se llama desde una lectura. Toda server action que escribe llama a exigir() primero;
// la cookie solo dice quién es, los roles se releen de `roles_vigentes` en cada exigir().
// ponytail: login de demo con PIN (1234 para los usuarios sembrados) y sesión de 8 h. Producción: OIDC con
// Entra ID + MFA; la cookie firmada se reemplaza por la sesión del proveedor de identidad.
import { cookies, headers } from "next/headers";
import { io } from "next/cache";
import { cliente, q } from "./ch.ts";
import { registrarRechazo, registrarRechazoAccion, type Pedido } from "./libro.ts";
import { OBSERVACION } from "./publico/datos.ts";
import { permitirRechazoAnonimo } from "./publico/limites.ts";
import { antesDeRechazar } from "./rechazos.ts";
import { firmarSesion, leerSesion, tieneRol, verificarPin, type Rol, type RolAsignado } from "./permisos.ts";

export type { Rol } from "./permisos.ts";
export type Usuario = { id: string; nombre: string; roles: RolAsignado[] };

const COOKIE = "sesion";
const DURACION_MS = 8 * 60 * 60 * 1000; // ponytail: 8 h de demo, no es un parámetro de negocio (no va en PARAMETROS.md)

function secreto(): string {
  const s = process.env.SESION_SECRETO;
  if (!s) throw new Error("Falta SESION_SECRETO en el entorno (.env de la raíz). Generalo con: openssl rand -hex 32");
  return s;
}

// Rechazo explicable: regla + motivo, como los de la compuerta. Las server actions lo atrapan y lo muestran.
export class Rechazo extends Error {
  readonly regla = "R1";
  constructor(readonly motivo: string) {
    super(motivo);
  }
}

type FilaRol = { usuario_id: string; nombre: string; emergencia_id: string; rol: Rol; pin_hash: string };

const ROLES_VIGENTES = `SELECT usuario_id, nombre, emergencia_id, toString(rol) AS rol, pin_hash
  FROM roles_vigentes(a_fecha = now64(3))`;

async function filasDe(usuario_id: string) {
  return q<FilaRol>(`${ROLES_VIGENTES} WHERE usuario_id = {u:String}`, { u: usuario_id });
}

export async function leerUsuario(usuario_id: string): Promise<Usuario | null> {
  const f = await filasDe(usuario_id);
  if (!f.length) return null;
  return { id: usuario_id, nombre: f[0].nombre, roles: f.map((r) => ({ rol: r.rol, emergencia_id: r.emergencia_id })) };
}

// Usuarios de la demo para /login y el modal de segunda firma. Nunca devuelve pin_hash.
export async function usuariosDemo(): Promise<Usuario[]> {
  await io(); // Cache Components: lectura por petición, fuera del shell estático
  const f = await q<FilaRol>(`${ROLES_VIGENTES} ORDER BY usuario_id, rol`);
  const m = new Map<string, Usuario>();
  for (const r of f) {
    const u = m.get(r.usuario_id) ?? { id: r.usuario_id, nombre: r.nombre, roles: [] };
    u.roles.push({ rol: r.rol, emergencia_id: r.emergencia_id });
    m.set(r.usuario_id, u);
  }
  return [...m.values()];
}

// Verifica el PIN contra el pin_hash vigente. Devuelve el usuario o null (sin decir si el usuario existe).
export async function autenticar(usuario_id: string, pin: string): Promise<Usuario | null> {
  const f = await filasDe(usuario_id);
  const hash = f.find((r) => r.pin_hash)?.pin_hash;
  if (!hash || !(await verificarPin(pin, hash))) return null;
  return { id: usuario_id, nombre: f[0].nombre, roles: f.map((r) => ({ rol: r.rol, emergencia_id: r.emergencia_id })) };
}

export async function iniciarSesion(usuario_id: string) {
  const exp = Date.now() + DURACION_MS;
  (await cookies()).set(COOKIE, firmarSesion({ u: usuario_id, exp }, secreto()), {
    httpOnly: true, secure: true, sameSite: "lax", path: "/", expires: new Date(exp),
  });
}

export async function cerrarSesion() {
  (await cookies()).delete(COOKIE);
}

export async function usuarioActual(): Promise<{ id: string; nombre: string; roles: { rol: Rol; emergencia_id: string }[] } | null> {
  await io(); // la hora (expiración) y los roles se leen en cada petición, nunca en el shell estático
  const c = leerSesion((await cookies()).get(COOKIE)?.value, secreto());
  return c ? leerUsuario(c.u) : null;
}

// Alerta R1 (rechazo por rol o separación de funciones), explicable: quién, qué acción, qué rol hacía falta.
export async function alertaR1(a: { emergencia_id: string; usuario: string; rol?: Rol; accion: string; detalle: string; extra?: Record<string, unknown> }) {
  const ahora = new Date();
  await cliente().insert({
    table: "alertas",
    format: "JSONEachRow",
    values: [{
      id: crypto.randomUUID(), emergencia_id: a.emergencia_id, regla: "R1", nivel: "BLOQUEA", entidad_tipo: "USUARIO",
      entidad_id: a.usuario, unidad: "", detalle: a.detalle,
      evidencia: JSON.stringify({ usuario: a.usuario, rol_requerido: a.rol ?? null, accion: a.accion, ...a.extra }),
      version: ahora.getTime(), ts: ahora.toISOString().replace("T", " ").replace("Z", ""),
    }],
  });
}

export async function emergenciaExiste(e: string): Promise<boolean> {
  if (e === OBSERVACION) return true; // pseudo-emergencia de observación externa: sin fila en emergencias
  return (await q(`SELECT 1 FROM emergencias FINAL WHERE id = {e:String} LIMIT 1`, { e })).length > 0;
}

async function ipActual(): Promise<string> {
  const h = await headers();
  return h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
}

// Exige que haya sesión y que el usuario tenga `rol` en `emergencia_id` (o en '*'). Si no: alerta R1 + RECHAZO R1 en el
// libro (regla 5: lo bloqueado también queda en el libro, sin importar quién llame) y lanza Rechazo con el motivo.
// Antes de escribir (rechazos.ts): la emergencia tiene que existir y los rechazos sin sesión tienen límite por IP;
// si no, se rechaza igual pero sin escribir nada, y el motivo lo dice.
// `accion` nombra lo que se intentó. `pedido`, si la acción mueve plata, da monto/rubro/tipo al RECHAZO.
export async function exigir(
  rol: Rol, emergencia_id: string, accion: string = `acción que requiere ${rol}`, pedido?: (usuario: string) => Pedido,
): Promise<Usuario> {
  const u = await usuarioActual();
  if (u && tieneRol(u.roles, rol, emergencia_id)) return u;
  const previo = await antesDeRechazar({ emergencia_id, usuario: u?.id ?? null, ip: await ipActual() },
    { existe: emergenciaExiste, permitirAnonimo: permitirRechazoAnonimo });
  if (!previo.escribir) throw new Rechazo(previo.motivo);
  const quien = u?.id ?? "anonimo";
  const tiene = u?.roles.map((r) => `${r.rol}@${r.emergencia_id}`).join(", ") || "ninguno";
  const detalle = u
    ? `${u.id} intentó «${accion}» en ${emergencia_id}: requiere rol ${rol}; tiene ${tiene}`
    : `Sin sesión: «${accion}» en ${emergencia_id} requiere ingresar con rol ${rol}`;
  const motivo = u ? `requiere rol ${rol} en ${emergencia_id}; ${u.id} tiene ${tiene}` : `ingresá con un usuario con rol ${rol} para ${accion}`;
  await alertaR1({ emergencia_id, usuario: quien, rol, accion, detalle });
  if (pedido) await registrarRechazo(pedido(quien), "R1", motivo);
  else await registrarRechazoAccion({ emergencia_id, usuario: quien, accion, regla: "R1", motivo });
  throw new Rechazo(motivo);
}
