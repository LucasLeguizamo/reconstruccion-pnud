// Métricas del arnés de Jev (docs/JEV.md §«Entrega y criterios de aceptación»). Puras: el script las alimenta con las
// respuestas guardadas, así un cambio de política se re-mide sin volver a llamar al modelo.
import { ATRIBUTOS, composicion, type Atributo, type Recomendacion, type Veredicto } from "./comparabilidad.ts";
import type { RespuestaChoice } from "./client.ts";

export type Caso = { id: string; categoria: string; esperado: Record<Atributo, Veredicto> };
export type Corrida = { id: string; answers: Record<Atributo, RespuestaChoice> };

const OPC: Veredicto[] = ["COINCIDE", "DIFIERE", "INSUFICIENTE"];

export function esperadaRecomendacion(e: Record<Atributo, Veredicto>): Recomendacion {
  const uno = (v: Veredicto) => ({ choice: v, probabilities: { [v]: 1 } });
  return composicion(Object.fromEntries(ATRIBUTOS.map((a) => [a, uno(e[a])])) as never).recomendacion;
}

export function metricas(casos: Caso[], corridas: Corrida[], probMin?: number) {
  const porId = new Map(corridas.map((c) => [c.id, c]));
  const at = Object.fromEntries(ATRIBUTOS.map((a) => [a, { aciertos: 0, n: 0, brier: 0 }]));
  const calib = [0.5, 0.7, 0.9, 1.01].map((hasta, i, xs) => ({ desde: i ? xs[i - 1] : 0, hasta, n: 0, aciertos: 0 }));
  const fallos: string[] = [];
  let aceptaNoComparable = 0, descartaComparable = 0, revision = 0, recOk = 0, n = 0;
  for (const c of casos) {
    const r = porId.get(c.id);
    if (!r) continue;
    n++;
    for (const a of ATRIBUTOS) {
      const ans = r.answers[a];
      const ok = ans.choice === c.esperado[a];
      const s = at[a];
      s.n++; if (ok) s.aciertos++;
      s.brier += OPC.reduce((t, o) => t + ((ans.probabilities[o] ?? 0) - (o === c.esperado[a] ? 1 : 0)) ** 2, 0);
      const p = ans.probabilities[ans.choice] ?? 0;
      const b = calib.find((x) => p >= x.desde && p < x.hasta)!;
      b.n++; if (ok) b.aciertos++;
      if (!ok) fallos.push(`${c.id}.${a}: esperado ${c.esperado[a]}, Jev ${ans.choice} (p=${p.toFixed(2)})`);
    }
    const esp = esperadaRecomendacion(c.esperado);
    const obt = composicion(r.answers, probMin).recomendacion;
    if (esp === obt) recOk++;
    if (obt === "CANDIDATO_COMPARABLE" && esp !== "CANDIDATO_COMPARABLE") aceptaNoComparable++;
    if (obt === "NO_COMPARABLE" && esp === "CANDIDATO_COMPARABLE") descartaComparable++;
    if (obt === "REQUIERE_REVISION") revision++;
  }
  for (const s of Object.values(at)) s.brier = s.n ? s.brier / s.n : 0;
  return { n, atributos: at, calibracion: calib, recomendacion: { aciertos: recOk, aceptaNoComparable, descartaComparable, revision }, fallos };
}
