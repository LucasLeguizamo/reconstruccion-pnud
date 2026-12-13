// Tiempos de la plantilla de papel. Puro: test/papel.test.ts.
//   - Cuándo entra cada escena: con voz, en el instante en que la voz empieza la parte correspondiente del guion
//     (hook, cifra, regla, cierre), leído de la alineación por carácter de ElevenLabs; sin voz, tiempos fijos.
//   - Subtítulos: palabras con su inicio y fin, agrupadas en bloques cortos para leer sin sonido.
import { PAPEL, VOZ } from "./config.ts";
import type { Tiempos } from "./voz.ts";

export type Palabra = { texto: string; inicio: number; fin: number };
export type Bloque = { palabras: Palabra[]; inicio: number; fin: number };

const redondo = (x: number) => Math.round(x * 100) / 100;

/** Duración del video: sin voz, la fija; con voz, lo que dura la voz más el margen, entre el mínimo y el tope. */
export const duracionPapel = (voz_s?: number) =>
  voz_s === undefined
    ? PAPEL.duracion_muda_s
    : Math.min(VOZ.duracion_max_s, Math.max(PAPEL.duracion_min_con_voz_s, Math.ceil(voz_s + VOZ.margen_final_s)));

/** Inicio (s) de cada escena. `partes` son las del guion, unidas con un espacio, tal como se enviaron a la voz. */
export function iniciosEscenas(partes: string[], tiempos?: Tiempos, voz_s?: number): number[] {
  if (voz_s === undefined) return PAPEL.inicios_mudos_s.slice(0, partes.length);
  const guion = partes.join(" ");
  const offsets = partes.map((_, i) => partes.slice(0, i).reduce((a, p) => a + p.length + 1, 0));
  // Si la alineación corresponde carácter a carácter con el guion, se usa el instante exacto; si no (el proveedor
  // cambió algo), se reparte proporcional al largo de cada parte.
  const exacta = tiempos && tiempos.caracteres.join("") === guion;
  return offsets.map((o, i) => {
    if (i === 0) return 0;
    const t = exacta ? tiempos.inicio[o] : (voz_s * o) / guion.length;
    return redondo(Math.max(0, t - PAPEL.adelanto_escena_s));
  });
}

/** Palabras con su tiempo, desde la alineación por carácter. */
export function palabrasDe(t: Tiempos): Palabra[] {
  const out: Palabra[] = [];
  let actual: Palabra | undefined;
  t.caracteres.forEach((c, i) => {
    if (/\s/.test(c)) { if (actual) out.push(actual); actual = undefined; return; }
    if (!actual) actual = { texto: c, inicio: t.inicio[i], fin: t.fin[i] };
    else { actual.texto += c; actual.fin = t.fin[i]; }
  });
  if (actual) out.push(actual);
  return out.map((p) => ({ ...p, inicio: redondo(p.inicio), fin: redondo(p.fin) }));
}

/** Bloques de subtítulo: hasta N palabras, cortando después de puntuación. Cada bloque dura hasta que empieza el siguiente. */
export function bloquesDe(palabras: Palabra[], n: number = PAPEL.palabras_por_subtitulo): Bloque[] {
  const grupos: Palabra[][] = [];
  let g: Palabra[] = [];
  for (const p of palabras) {
    g.push(p);
    if (g.length >= n || /[.,;:!?…]$/.test(p.texto)) { grupos.push(g); g = []; }
  }
  if (g.length) grupos.push(g);
  return grupos.map((ps, i) => ({
    palabras: ps,
    inicio: ps[0].inicio,
    fin: i + 1 < grupos.length ? grupos[i + 1][0].inicio : redondo(ps[ps.length - 1].fin + 0.4),
  }));
}
