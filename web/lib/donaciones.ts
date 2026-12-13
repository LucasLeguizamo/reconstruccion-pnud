// Donaciones (ADR 0029, PARAMETROS §8 y §25). Una donación es el compromiso de un actor: ANUNCIADA → RECIBIDA →
// CONCILIADA. Solo la CONCILIADA suma al total, y lo hace con una ADICION que decide la compuerta (actor VERIFICADO,
// dentro de su compromiso, segunda firma sobre adicion_monto_segunda_firma). Función pura: no lee ni escribe.
import type { DecisionAntecedentes } from "./antecedentes.ts";

export const ESTADOS_DONACION = ["ANUNCIADA", "RECIBIDA", "CONCILIADA"] as const;
export type EstadoDonacion = (typeof ESTADOS_DONACION)[number];

export type Donacion = {
  id: string; actor_id: string; donante: string; donante_nit: string; estado: EstadoDonacion;
  monto: number; moneda: string; tasa_cop: number; destino_rubro: string; evidencia_sha256: string; evidencia_nombre: string;
};

export const montoCop = (monto: number, moneda: string, tasa_cop: number) =>
  moneda.toUpperCase() === "COP" ? Math.round(monto) : Math.round(monto * tasa_cop);

// Lo mínimo para anunciar: donante, monto entero positivo, moneda y (si no es COP) la tasa con la que se convertirá.
export function validarAnuncio(d: Pick<Donacion, "donante" | "monto" | "moneda" | "tasa_cop">): string[] {
  const e: string[] = [];
  if (!d.donante.trim()) e.push("falta el nombre del donante");
  if (!Number.isSafeInteger(d.monto) || d.monto <= 0) e.push(`monto inválido: ${d.monto}`);
  if (!/^[A-Z]{3}$/.test(d.moneda.toUpperCase())) e.push(`moneda inválida: ${d.moneda} (código ISO de 3 letras)`);
  if (d.moneda.toUpperCase() !== "COP" && !(d.tasa_cop > 0)) e.push(`una donación en ${d.moneda} necesita la tasa a COP del soporte bancario`);
  return e;
}

// Pasar de estado. RECIBIDA exige evidencia (soporte bancario o acta de especie); CONCILIADA exige que el donante no
// tenga bloqueos en sus antecedentes (RUES, OFAC, Procuraduría) y que la evidencia ya esté.
export function transicionDonacion(d: Donacion, a: EstadoDonacion, ctx: { antecedentes?: DecisionAntecedentes; evidencia_sha256?: string }):
  { ok: true } | { ok: false; regla: string; motivo: string } {
  const orden = ESTADOS_DONACION.indexOf(a) - ESTADOS_DONACION.indexOf(d.estado);
  if (orden !== 1) return { ok: false, regla: "ESTADO", motivo: `una donación ${d.estado} no pasa a ${a} (orden: anunciada → recibida → conciliada)` };
  if (a === "RECIBIDA" && !(ctx.evidencia_sha256 || d.evidencia_sha256))
    return { ok: false, regla: "EVIDENCIA", motivo: "marcar recibida exige la evidencia (soporte bancario o acta de entrega en especie)" };
  if (a === "CONCILIADA") {
    if (!ctx.antecedentes) return { ok: false, regla: "DONANTE", motivo: "falta validar al donante (RUES, OFAC, Procuraduría) antes de conciliar" };
    if (ctx.antecedentes.estado === "BLOQUEA")
      return { ok: false, regla: "DONANTE", motivo: `el donante no pasa la validación: ${ctx.antecedentes.bloquea.map((b) => b.texto).join("; ")}` };
  }
  return { ok: true };
}
