"use server";
import { refresh } from "next/cache";
import { registrar, registrarRechazo, simular, type Pedido } from "@/lib/libro.ts";
import { alertaR1, autenticar, exigir, Rechazo, usuarioActual, type Rol, type Usuario } from "@/lib/sesion.ts";
import { ACCION_ROL, conflictoFunciones, tieneRol } from "@/lib/permisos.ts";

// pideFirma: la compuerta exige una firma más; la UI abre el modal de segunda firma y reenvía con aprobador + PIN.
export type Resultado = { aceptado: boolean; regla: string; motivo: string; pideFirma?: boolean } | null;

const entero = (v: FormDataEntryValue | null) => Number(String(v ?? "").replace(/\D/g, ""));
const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const salida = (d: { aceptado: boolean; regla: string; motivo: string }): Resultado => ({ aceptado: d.aceptado, regla: d.regla, motivo: d.motivo });

// Permiso en CADA acción que escribe. El usuario del evento sale de la sesión, nunca del formulario.
// Si falta el rol: alerta R1 (en exigir) + RECHAZO R1 en el libro, porque este flujo ya registra sus rechazos ahí.
async function operador(rol: Rol, e: string, accion: string, pedido: (usuario: string) => Pedido): Promise<Usuario | Resultado> {
  try {
    return await exigir(rol, e, accion);
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    const quien = (await usuarioActual())?.id ?? "anonimo";
    const d = await registrarRechazo(pedido(quien), err.regla, err.motivo);
    refresh();
    return salida(d);
  }
}
const esUsuario = (x: Usuario | Resultado): x is Usuario => !!x && "roles" in x;

export async function asignar(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const aprobador = texto(f.get("aprobador"));
  const pedido = (usuario: string, aprobaciones: string[] = aprobador ? [aprobador] : []): Pedido => ({
    emergencia_id: e, tipo: "ASIGNACION", id, rubro: texto(f.get("rubro")), monto: entero(f.get("monto")),
    proveedor_nit: texto(f.get("nit")), usuario, aprobaciones, motivo: texto(f.get("motivo")) || "Asignación desde la app",
  });
  const u = await operador(ACCION_ROL.asignar, e, "asignar", pedido);
  if (!esUsuario(u)) return u;

  if (!aprobador) {
    // Antes de registrar: si la compuerta pide otra firma, se pide en el mismo equipo en vez de rechazar.
    const s = await simular(pedido(u.id));
    if (!s.aceptado && s.regla === "FIRMAS") return { ...salida(s)!, pideFirma: true };
  } else {
    // Segunda firma. ponytail: firma en el mismo equipo con PIN de demo. Producción: el aprobador firma desde su
    // propia sesión (OIDC Entra ID + MFA) sobre una cola de pendientes.
    const r1 = async (motivo: string, extra: Record<string, unknown> = {}) => {
      await alertaR1({ emergencia_id: e, usuario: aprobador, rol: ACCION_ROL.segunda_firma, accion: "segunda firma",
        detalle: `Segunda firma de ${aprobador} para la asignación de ${u.id} en ${e}: ${motivo}`, extra: { solicitante: u.id, ...extra } });
      const d = await registrarRechazo(pedido(u.id), "R1", motivo);
      refresh();
      return salida(d);
    };
    const propia = conflictoFunciones({ tipo: "FIRMA", solicitante: u.id, aprobadores: [aprobador] });
    if (propia) return r1(propia);
    const a = await autenticar(aprobador, texto(f.get("pin_aprobador")));
    if (!a) return r1(`PIN incorrecto para ${aprobador}`);
    if (!tieneRol(a.roles, ACCION_ROL.segunda_firma, e))
      return r1(`${a.id} no tiene rol ${ACCION_ROL.segunda_firma} en ${e}`, { roles: a.roles });
  }

  const d = await registrar(pedido(u.id));
  refresh();
  return salida(d);
}

export async function presupuesto(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const tipo = f.get("tipo") === "REDUCCION" ? "REDUCCION" : "ADICION";
  const id = crypto.randomUUID();
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo, id, monto: entero(f.get("monto")), usuario, actor_id: texto(f.get("actor")),
    motivo: texto(f.get("motivo")) || (tipo === "ADICION" ? "Adición" : "Recorte"),
  });
  const u = await operador(tipo === "ADICION" ? ACCION_ROL.adicion : ACCION_ROL.reduccion, e, tipo === "ADICION" ? "adición" : "reducción", pedido);
  if (!esUsuario(u)) return u;
  const d = await registrar(pedido(u.id));
  refresh();
  const extra = d.eventos.filter((v) => v.tipo === "REPROGRAMACION" || v.tipo === "SOBREGIRO" || v.tipo === "DESBLOQUEO").map((v) => v.motivo);
  return { aceptado: d.aceptado, regla: d.regla, motivo: [d.motivo, ...extra].join(" · ") };
}
