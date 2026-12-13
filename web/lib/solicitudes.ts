// Solicitudes de gasto y cotizaciones (ADR 0037). Puras. Una solicitud no toca el cupo: el validador la aprueba o la
// bloquea con justificación y evidencia, y solo entonces el contratista la convierte en ASIGNACION por la compuerta.
import { conflictoFunciones } from "./permisos.ts";

export const ESTADOS_SOLICITUD = ["PENDIENTE", "APROBADA", "BLOQUEADA", "ASIGNADA"] as const;
export type EstadoSolicitud = (typeof ESTADOS_SOLICITUD)[number];

export type Decision = { solicitud_id: string; solicitante: string; decisor: string; estado: EstadoSolicitud; a: "APROBADA" | "BLOQUEADA";
  justificacion: string; evidencia: string;
  // Conflicto de interés automático: el validador no decide solicitudes de su propia entidad ni de un proveedor atado a ella.
  entidad_decisor?: string; entidad_solicitante?: string; nit_decisor?: string; proveedor_nit?: string };

// Toda decisión del validador exige justificación + evidencia y no la toma quien pidió el gasto (R1).
export function decidir(d: Decision): { ok: true } | { ok: false; regla: string; motivo: string } {
  if (d.estado !== "PENDIENTE") return { ok: false, regla: "ESTADO", motivo: `la solicitud ${d.solicitud_id} está ${d.estado}: solo se decide una PENDIENTE` };
  const r1 = conflictoFunciones({ tipo: "SOLICITUD", solicitud_id: d.solicitud_id, solicitante: d.solicitante, decisor: d.decisor });
  if (r1) return { ok: false, regla: "R1", motivo: r1 };
  if (d.entidad_decisor && d.entidad_decisor === d.entidad_solicitante)
    return { ok: false, regla: "R1", motivo: `conflicto de interés: ${d.decisor} es de ${d.entidad_decisor}, la misma entidad que pidió el gasto` };
  if (d.nit_decisor && d.nit_decisor === d.proveedor_nit)
    return { ok: false, regla: "R1", motivo: `conflicto de interés: ${d.decisor} está vinculado al proveedor ${d.proveedor_nit}` };
  if (!d.justificacion.trim()) return { ok: false, regla: "JUSTIFICACION", motivo: "toda decisión requiere justificación escrita" };
  if (!d.evidencia.trim()) return { ok: false, regla: "EVIDENCIA", motivo: "toda decisión requiere evidencia (documento o enlace al soporte)" };
  return { ok: true };
}

export const puedeAsignar = (estado: EstadoSolicitud) =>
  estado === "APROBADA" ? null : `la solicitud está ${estado}: solo una APROBADA se convierte en asignación`;

export type Cotizacion = { id: string; proveedor_nit: string; razon_social: string; proveedor_estado: string; monto: number; objeto: string };
export type Comparada = Cotizacion & { elegible: boolean; motivo: string; vs_mediana: number; mas_baja: boolean; alerta: string };

const mediana = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length ? (s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2) : 0;
};

// Compara cotizaciones lado a lado: solo los proveedores validados son elegibles; la más baja elegible se marca; una
// cotización sobre mediana × sobreprecio_alerta (PARAMETROS §4) lleva alerta. La compuerta decide al asignar.
export function compararCotizaciones(cs: Cotizacion[], sobreprecio_alerta: number): Comparada[] {
  const med = mediana(cs.map((c) => c.monto));
  const elegible = (c: Cotizacion) => c.proveedor_estado === "VALIDADO" || c.proveedor_estado === "VALIDADO_CON_ALERTA";
  const minimo = Math.min(...cs.filter(elegible).map((c) => c.monto));
  return cs.map((c) => {
    const r = med ? c.monto / med : 1;
    return {
      ...c, elegible: elegible(c), vs_mediana: r, mas_baja: elegible(c) && c.monto === minimo,
      motivo: elegible(c) ? (c.proveedor_estado === "VALIDADO_CON_ALERTA" ? "validado con alerta: la asignación pedirá segunda firma" : "validado")
        : `proveedor ${c.proveedor_estado}: no se le puede asignar`,
      alerta: r > sobreprecio_alerta ? `${Math.round(100 * (r - 1))} % sobre la mediana de las cotizaciones (> ×${sobreprecio_alerta})` : "",
    };
  }).sort((a, b) => Number(b.elegible) - Number(a.elegible) || a.monto - b.monto);
}
