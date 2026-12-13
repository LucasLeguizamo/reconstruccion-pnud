// Segunda firma compartida por las server actions que la pueden exigir (asignar, reprogramar, aceptar sobregiro,
// adición grande, resolver una alerta). Solo servidor: verifica PIN y rol del aprobador contra roles_vigentes.
// Devuelve null si se puede registrar; si no, el resultado que va a la UI. Sin aprobador: si la compuerta pide firma
// (FIRMAS, D5, S9, S10), el intento queda PRIMERO en el libro como RECHAZO (regla 5, rechazoPorFirma) y la UI abre el
// modal con su id; el reenvío firmado es otro pedido con reenvio_de = ese id. Cancelar el modal no borra nada.
// ponytail: firma en el mismo equipo con PIN de demo. Producción: el aprobador firma desde su propia sesión
// (OIDC Entra ID + MFA) sobre una cola de pendientes.
import { refresh } from "next/cache";
import { pideFirma } from "./compuerta.ts";
import { rechazoPorFirma, registrarRechazo, type Pedido } from "./libro.ts";
import { ACCION_ROL, conflictoFunciones, tieneRol } from "./permisos.ts";
import { alertaR1, autenticar, type Usuario } from "./sesion.ts";

// rechazo_id: el RECHAZO ya registrado que el modal reenvía firmado (campo `reenvio_de` del formulario).
export type ResultadoFirma = { aceptado: boolean; regla: string; motivo: string; pideFirma?: boolean; rechazo_id?: string };

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();

// El id del RECHAZO que el modal de firma reenvía; registrar() lo verifica contra el libro antes de escribirlo.
export const reenvioDe = (f: FormData) => texto(f.get("reenvio_de")) || undefined;

export async function segundaFirma(f: FormData, e: string, u: Usuario, pedido: Pedido, que: string): Promise<ResultadoFirma | null> {
  const aprobador = texto(f.get("aprobador"));
  if (!aprobador) {
    const d = await rechazoPorFirma(pedido);
    if (!d) return null;
    refresh();
    // En la cola el estado pudo cambiar: si ya no pide firma, lo que decidió registrar() es el veredicto final.
    return !d.aceptado && pideFirma(d.regla)
      ? { aceptado: false, regla: d.regla, motivo: d.motivo, pideFirma: true, rechazo_id: pedido.id }
      : { aceptado: d.aceptado, regla: d.regla, motivo: d.motivo };
  }
  const r1 = async (motivo: string, extra: Record<string, unknown> = {}) => {
    await alertaR1({ emergencia_id: e, usuario: aprobador, rol: ACCION_ROL.segunda_firma, accion: "segunda firma",
      detalle: `Segunda firma de ${aprobador} para ${que} de ${u.id} en ${e}: ${motivo}`, extra: { solicitante: u.id, ...extra } });
    const d = await registrarRechazo(pedido, "R1", motivo);
    refresh();
    return { aceptado: d.aceptado, regla: d.regla, motivo: d.motivo };
  };
  const propia = conflictoFunciones({ tipo: "FIRMA", solicitante: u.id, aprobadores: [aprobador] });
  if (propia) return r1(propia);
  const a = await autenticar(aprobador, texto(f.get("pin_aprobador")));
  if (!a) return r1(`PIN incorrecto para ${aprobador}`);
  if (!tieneRol(a.roles, ACCION_ROL.segunda_firma, e))
    return r1(`${a.id} no tiene rol ${ACCION_ROL.segunda_firma} en ${e}`, { roles: a.roles });
  return null;
}
