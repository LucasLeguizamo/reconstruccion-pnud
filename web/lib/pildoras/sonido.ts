// Música y efectos de las píldoras (ADR 0036). Los MP3 se sintetizan con scripts/sonidos.ts (sin muestras de terceros)
// y viajan como adjuntos del render, igual que la voz: la plantilla los nombra en ./assets/.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Adjunto } from "./render.ts";

export const SONIDOS = ["musica", "papel", "sello", "ding", "rotulador"] as const;

/** Los sonidos como adjuntos del render, o [] si falta alguno (la píldora sale sin música, nunca se bloquea). */
export function adjuntosSonido(dir = join(process.cwd(), "lib", "pildoras", "sonidos")): Adjunto[] {
  const rutas = SONIDOS.map((s) => join(dir, `${s}.mp3`));
  // turbopackIgnore: la ruta es dinámica y si no, el trazado mete todo el proyecto (public/ con los MP4) en cada función.
  // En Vercel no se renderiza (render.ts → renderNoDisponible), así que los MP3 no hacen falta en el paquete.
  if (!rutas.every((r) => existsSync(/*turbopackIgnore: true*/ r))) return [];
  return SONIDOS.map((s, i) => ({ nombre: `${s}.mp3`, datos: readFileSync(/*turbopackIgnore: true*/ rutas[i]) }));
}
