// El vigía (ADR 0036): decide qué píldoras generar en cada ronda. Puro: test/vigia.test.ts. La lectura de candidatos
// (fuente.ts: candidatosVigia) y la generación (generar.ts) entran por parámetro, así los tests y el modo demo no
// necesitan ClickHouse ni Claude.
//
// Reglas:
// - Nada se publica solo: todo queda BORRADOR y lo aprueba COMUNICACIONES en /pildoras/cola (ADR 0004).
// - Un hecho con píldora vigente (borrador, aprobada o rechazada por una persona) no se vuelve a generar.
// - Si el verificador rechazó el texto `reintentos_verificador` veces, el hecho se deja: otra llamada a Claude no lo va a arreglar.
// - Orden: lo urgente de la emergencia primero (rechazos, sobregiros…), después SECOP, al final resúmenes y panorama.
// - Topes por ronda: cada píldora cuesta una llamada a Claude y a ElevenLabs.
import { PILDORA_SECOP, VIGIA } from "./config.ts";
import type { Pedido, Resultado } from "./generar.ts";

export type ConfigVigia = { [K in keyof typeof VIGIA]: number };
export type Historial = { fallidas: number; otras: number }; // píldoras previas de un hecho: rechazadas por el verificador / el resto
export type Candidatos = {
  eventos: { emergencia_id: string; evento_id: string; tipo: string; ts: string; previas?: Historial }[];
  senales: { alerta_id: string; regla: string; valor: number; previas?: Historial }[];
  resumenes: { emergencia_id: string; fecha: string; previas?: Historial }[]; // días con movimiento en el libro
  panorama?: { fecha: string; previas?: Historial };
};

export type Plan = { pedido: Pedido; que: string; prioridad: number };
export type Omitido = { que: string; por: string };

// Lo más urgente primero: un rechazo o un sobregiro es noticia ya; una adición o un recorte, también.
const PRIORIDAD: Record<string, number> = { RECHAZO: 1, SOBREGIRO: 1, DESBLOQUEO: 2, ADICION: 2, REDUCCION: 2 };

const motivoOmitir = (h: Historial | undefined, cfg: ConfigVigia): string | undefined =>
  h?.otras ? "ya tiene píldora" : h && h.fallidas >= cfg.reintentos_verificador ? `el verificador lo rechazó ${h.fallidas} veces` : undefined;

export function planear(c: Candidatos, cfg: ConfigVigia = VIGIA): { plan: Plan[]; omitidos: Omitido[]; pendientes: number } {
  const todos: Plan[] = [], omitidos: Omitido[] = [];
  const sumar = (p: Plan, previas?: Historial) => {
    const por = motivoOmitir(previas, cfg);
    if (por) omitidos.push({ que: p.que, por });
    else todos.push(p);
  };
  for (const ev of c.eventos)
    sumar({ pedido: { emergencia_id: ev.emergencia_id, evento_id: ev.evento_id, generada_por: "vigia" }, que: `${ev.tipo} ${ev.emergencia_id}/${ev.evento_id}`,
      prioridad: PRIORIDAD[ev.tipo] ?? 3 }, ev.previas);
  const orden = PILDORA_SECOP.orden_reglas as readonly string[];
  for (const s of [...c.senales].sort((a, b) => (orden.indexOf(a.regla) - orden.indexOf(b.regla)) || b.valor - a.valor))
    sumar({ pedido: { emergencia_id: PILDORA_SECOP.emergencia, evento_id: s.alerta_id, generada_por: "vigia" }, que: `SECOP ${s.alerta_id}`, prioridad: 4 }, s.previas);
  for (const r of c.resumenes)
    sumar({ pedido: { emergencia_id: r.emergencia_id, fecha: r.fecha, generada_por: "vigia" }, que: `RESUMEN ${r.emergencia_id} ${r.fecha}`, prioridad: 5 }, r.previas);
  if (c.panorama)
    sumar({ pedido: { emergencia_id: PILDORA_SECOP.emergencia, fecha: c.panorama.fecha, generada_por: "vigia" }, que: `PANORAMA SECOP ${c.panorama.fecha}`, prioridad: 6 }, c.panorama.previas);

  // Orden estable por prioridad; dentro de los eventos, el más antiguo primero (el orden en que pasaron).
  const ordenados = todos.map((p, i) => ({ p, i })).sort((a, b) => a.p.prioridad - b.p.prioridad || a.i - b.i).map((x) => x.p);
  const plan: Plan[] = [];
  let secop = 0;
  for (const p of ordenados) {
    if (plan.length >= cfg.max_por_ronda) break;
    if (p.prioridad === 4) { if (secop >= cfg.max_secop_por_ronda) continue; secop++; }
    plan.push(p);
  }
  return { plan, omitidos, pendientes: ordenados.length - plan.length };
}

/** ¿Ya es hora del resumen del día? (hora de Colombia). */
export const esHoraDeResumen = (ahora: Date, cfg: ConfigVigia = VIGIA, zona = "America/Bogota") =>
  Number(new Intl.DateTimeFormat("en-US", { timeZone: zona, hour: "numeric", hourCycle: "h23" }).format(ahora)) >= cfg.hora_resumen;

export type Informe = { plan: Plan[]; resultados: { que: string; r: Resultado }[]; omitidos: Omitido[]; pendientes: number };

/** Una ronda: planea y genera en serie (el render es pesado). Un fallo en un hecho no detiene a los demás. */
export async function ronda(leer: () => Promise<Candidatos>, generar: (p: Pedido) => Promise<Resultado>, cfg: ConfigVigia = VIGIA): Promise<Informe> {
  const { plan, omitidos, pendientes } = planear(await leer(), cfg);
  const resultados: Informe["resultados"] = [];
  for (const p of plan) {
    let r: Resultado;
    try { r = await generar(p.pedido); } catch (err) { r = { ok: false, motivo: (err as Error).message }; }
    resultados.push({ que: p.que, r });
  }
  return { plan, resultados, omitidos, pendientes };
}

/** Informe de una ronda en texto, una línea por píldora (lo imprime el script). */
export function informeTexto(inf: Informe, cuando: string): string {
  const ok = inf.resultados.filter((x) => x.r.ok && !x.r.repetida).length;
  const lineas = [`[vigía ${cuando}] ${inf.plan.length ? `${ok} de ${inf.plan.length} píldoras nuevas en BORRADOR` : "nada nuevo"}` +
    `${inf.pendientes ? ` · ${inf.pendientes} quedan para la próxima ronda` : ""}${inf.omitidos.length ? ` · ${inf.omitidos.length} omitidos` : ""}`];
  for (const { que, r } of inf.resultados)
    lineas.push(r.ok
      ? `  ✓ ${que.padEnd(44)} ${r.repetida ? "ya existía" : "BORRADOR"} ${r.id}${r.voz ? " · con voz" : ""}${r.aviso ? ` · ${r.aviso}` : ""}`
      : `  ✗ ${que.padEnd(44)} ${r.motivo}`);
  for (const o of inf.omitidos) lineas.push(`  · ${o.que.padEnd(44)} omitido: ${o.por}`);
  if (ok) lineas.push("  → aprobar en /pildoras/cola");
  return lineas.join("\n");
}
