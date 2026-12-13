// Segunda firma compartida por las server actions que la pueden exigir (asignar, reprogramar, aceptar sobregiro,
// adición grande, resolver una alerta). Solo servidor: verifica PIN y rol del aprobador contra roles_vigentes.
// Devuelve null si se puede registrar; si no, el resultado que va a la UI. Sin aprobador: simula y, si la compuerta
// pide firma (FIRMAS o D5), la UI abre el modal y reenvía el mismo pedido con aprobador + PIN.
// ponytail: firma en el mismo equipo con PIN de demo. Producción: el aprobador firma desde su propia sesión
// (OIDC Entra ID + MFA) sobre una cola de pendientes.
import { refresh } from "next/cache";
import { pideFirma } from "./compuerta.ts";
import { registrarRechazo, simular, type Pedido } from "./libro.ts";
import { ACCION_ROL, conflictoFunciones, tieneRol } from "./permisos.ts";
import { alertaR1, autenticar, type Usuario } from "./sesion.ts";

export type ResultadoFirma = { aceptado: boolean; regla: string; motivo: string; pideFirma?: boolean };

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();

export async function segundaFirma(f: FormData, e: string, u: Usuario, pedido: Pedido, que: string): Promise<ResultadoFirma | null> {
  const aprobador = texto(f.get("aprobador"));
  if (!aprobador) {
    const s = await simular(pedido);
    return !s.aceptado && pideFirma(s.regla) ? { aceptado: false, regla: s.regla, motivo: s.motivo, pideFirma: true } : null;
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
