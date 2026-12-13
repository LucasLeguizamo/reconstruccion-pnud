// Música y efectos de las píldoras (ADR 0036). Los MP3 se sintetizan con scripts/sonidos.ts (sin muestras de terceros)
// y viajan como adjuntos del render, igual que la voz: la plantilla los nombra en ./assets/.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Adjunto } from "./render.ts";

export const SONIDOS = ["musica", "papel", "sello", "ding", "rotulador"] as const;

/** Los sonidos como adjuntos del render, o [] si falta alguno (la píldora sale sin música, nunca se bloquea). */
export function adjuntosSonido(dir = join(process.cwd(), "lib", "pildoras", "sonidos")): Adjunto[] {
  const rutas = SONIDOS.map((s) => join(dir, `${s}.mp3`));
  if (!rutas.every((r) => existsSync(r))) return [];
  return SONIDOS.map((s, i) => ({ nombre: `${s}.mp3`, datos: readFileSync(rutas[i]) }));
}
