// Cambios de presupuesto desde /tenant/presupuesto (ADR 0029, PARAMETROS §25). Puras: arman el pedido de la compuerta
// (adición, reducción, traslado o cambio de %) y calculan la vista previa del impacto con evaluar() + aplicar(), sin
// escribir nada. La regla de la spec «ningún rubro puede quedar por debajo de lo ya comprometido» se suma a la
// compuerta: un cambio que dejaría un rubro SOBREGIRADO se rechaza aquí con regla COMPROMETIDO.
import { aplicar, evaluar, PPM, tope, type Decision, type Estado, type Solicitud } from "./compuerta.ts";

export type Cambio =
  | { tipo: "ADICION" | "REDUCCION"; monto: number; actor_id: string }
  | { tipo: "TRASLADO"; monto: number; de: string; a: string }
  | { tipo: "PORCENTAJE"; rubro: string; pct: number; contrapartida: string };

export function pedidoDe(e: Estado, c: Cambio, base: { id: string; usuario: string; motivo: string; aprobaciones: string[] }): Solicitud | { error: string } {
  if (c.tipo !== "TRASLADO" && c.tipo !== "PORCENTAJE") return { ...base, tipo: c.tipo, monto: c.monto, actor_id: c.actor_id || undefined };
  const pesos = { ...e.pesos };
  if (c.tipo === "TRASLADO") {
    if (!(c.de in pesos) || !(c.a in pesos) || c.de === c.a) return { error: "elegí dos rubros distintos de la emergencia" };
    if (!Number.isSafeInteger(c.monto) || c.monto <= 0) return { error: `monto inválido: ${c.monto}` };
    const delta = e.total > 0 ? Math.ceil((c.monto * PPM) / e.total) : 0;
    pesos[c.de] -= delta; pesos[c.a] += delta;
  } else {
    if (!(c.rubro in pesos) || !(c.contrapartida in pesos) || c.rubro === c.contrapartida) return { error: "elegí el rubro y una contrapartida distinta" };
    if (!(c.pct >= 0 && c.pct <= 100)) return { error: `porcentaje inválido: ${c.pct}` };
    const nuevo = Math.round(c.pct * 10_000);
    pesos[c.contrapartida] -= nuevo - pesos[c.rubro];
    pesos[c.rubro] = nuevo;
  }
  return { ...base, tipo: "REPROGRAMACION", pesos, pesos_previos: e.pesos, marcar_sobregiro: [] };
}

export type Fila = { rubro: string; tope_antes: number; tope_despues: number; comprometido: number; disponible_despues: number; queda_bajo_comprometido: boolean };
export type Impacto = { decision: Decision; filas: Fila[]; total_antes: number; total_despues: number; bajo_comprometido: string[] };

export function impacto(e: Estado, s: Solicitud): Impacto {
  const decision = evaluar(e, s);
  const despues = decision.aceptado ? aplicar(e, decision.eventos) : e;
  const filas = Object.keys(e.pesos).map((r) => {
    const comp = e.comprometido[r] ?? 0, t = tope(despues, r);
    return { rubro: r, tope_antes: tope(e, r), tope_despues: t, comprometido: comp, disponible_despues: t - comp, queda_bajo_comprometido: t < comp };
  });
  return { decision, filas, total_antes: e.total, total_despues: despues.total, bajo_comprometido: filas.filter((f) => f.queda_bajo_comprometido && f.tope_despues < f.tope_antes).map((f) => f.rubro) };
}

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
export const motivoComprometido = (i: Impacto) =>
  i.bajo_comprometido.map((r) => { const f = i.filas.find((x) => x.rubro === r)!; return `${r} quedaría con tope ${cop(f.tope_despues)} < comprometido ${cop(f.comprometido)}`; }).join("; ") +
  ": ningún rubro puede quedar por debajo de lo ya comprometido (PARAMETROS §25)";
