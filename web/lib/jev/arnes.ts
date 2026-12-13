// Métricas del arnés de Jev (docs/JEV.md §«Entrega y criterios de aceptación»), genéricas por caso (comparabilidad,
// vinculacion…). Puras: el script las alimenta con respuestas guardadas, así un cambio de política se re-mide sin
// volver a llamar al modelo.
import type { RespuestaChoice } from "./client.ts";

type Answers = Record<string, Pick<RespuestaChoice, "choice" | "probabilities">>;
export type DefCaso = {
  preguntas: Record<string, unknown>;
  opciones: string[];
  componer: (a: Answers, probMin?: number) => { recomendacion: string };
  permisiva: string; // la salida que deja pasar (aceptarla de más es el error grave)
  revision: string;
};
export type Caso = { id: string; esperado: Record<string, string> };
export type Corrida = { id: string; answers: Record<string, RespuestaChoice> };

const uno = (v: string) => ({ choice: v, probabilities: { [v]: 1 } });
export const esperadaRecomendacion = (d: DefCaso, e: Record<string, string>) =>
  d.componer(Object.fromEntries(Object.keys(d.preguntas).map((a) => [a, uno(e[a])]))).recomendacion;

export function metricas(d: DefCaso, casos: Caso[], corridas: Corrida[], probMin?: number) {
  const atributos = Object.keys(d.preguntas);
  const porId = new Map(corridas.map((c) => [c.id, c]));
  const at = Object.fromEntries(atributos.map((a) => [a, { aciertos: 0, n: 0, brier: 0 }]));
  const calib = [0.5, 0.7, 0.9, 1.01].map((hasta, i, xs) => ({ desde: i ? xs[i - 1] : 0, hasta, n: 0, aciertos: 0 }));
  const fallos: string[] = [];
  let aceptaIndebido = 0, marcaIndebido = 0, revision = 0, recOk = 0, n = 0;
  for (const c of casos) {
    const r = porId.get(c.id);
    if (!r) continue;
    n++;
    for (const a of atributos) {
      const ans = r.answers[a];
      const ok = ans.choice === c.esperado[a];
      const s = at[a];
      s.n++; if (ok) s.aciertos++;
      s.brier += d.opciones.reduce((t, o) => t + ((ans.probabilities[o] ?? 0) - (o === c.esperado[a] ? 1 : 0)) ** 2, 0);
      const p = ans.probabilities[ans.choice] ?? 0;
      const b = calib.find((x) => p >= x.desde && p < x.hasta)!;
      b.n++; if (ok) b.aciertos++;
      if (!ok) fallos.push(`${c.id}.${a}: esperado ${c.esperado[a]}, Jev ${ans.choice} (p=${p.toFixed(2)})`);
    }
    const esp = esperadaRecomendacion(d, c.esperado);
    const obt = d.componer(r.answers, probMin).recomendacion;
    if (esp === obt) recOk++;
    if (obt === d.permisiva && esp !== d.permisiva) aceptaIndebido++;
    if (esp === d.permisiva && obt !== d.permisiva && obt !== d.revision) marcaIndebido++;
    if (obt === d.revision) revision++;
  }
  for (const s of Object.values(at)) s.brier = s.n ? s.brier / s.n : 0;
  return { n, atributos: at, calibracion: calib, recomendacion: { aciertos: recOk, aceptaIndebido, marcaIndebido, revision }, fallos };
}
