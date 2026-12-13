// Guion que lee la voz (ADR 0009). Puro y determinista: el mismo texto aprobado + los mismos datos dan siempre el mismo
// guion, así que no hace falta guardarlo para auditarlo (se reconstruye desde la fila de `pildoras`).
//   - Las palabras son las que Claude redactó y verificar.ts ya aprobó (sin cifras ni nombres).
//   - La cifra la pone este archivo, en palabras, desde `Datos` (numeros.ts). Nunca pasa por Claude ni por ElevenLabs
//     como dígitos.
//   - No se leen la fecha, el código de la regla ni el desglose: están en pantalla y alargan el audio sin informar más.
import { VOZ } from "./config.ts";
import type { Datos } from "./hechos.ts";
import { apocope, enPalabras, pesosEnPalabras } from "./numeros.ts";
import { hookDiceCifra, hookHablado } from "./hooks.ts";
import type { TextoClaude } from "./verificar.ts";

const conPunto = (s: string) => {
  const t = s.trim();
  return /[.!?…]$/.test(t) ? t : `${t}.`;
};

/** La cifra grande de la píldora, como se dice en voz alta, con su etiqueta. */
export function cifraHablada(d: Datos): string {
  const digitos = d.cifra.replace(/\D/g, "");
  if (!digitos) throw new Error(`cifra sin dígitos: «${d.cifra}»`);
  const n = Number(digitos);
  if (d.cifra.trim().startsWith("$")) {
    // «nuevos recursos verificados» necesita conector; las demás etiquetas siguen directo («… que no salieron»).
    const conector = /^nuevos\b/.test(d.etiqueta_cifra) ? "en " : "";
    return `${pesosEnPalabras(n)} ${conector}${d.etiqueta_cifra}`;
  }
  // Conteos: «tres intentos detenidos…»; con uno, singular («un intento detenido…»).
  const etiqueta = n === 1 ? d.etiqueta_cifra.replace(/^intentos detenidos/, "intento detenido") : d.etiqueta_cifra;
  return `${apocope(enPalabras(n))} ${etiqueta}`;
}

/** Las cuatro partes del guion, una por escena de la plantilla de papel: hook (o el titular si no hay), cifra, regla, cierre. */
export const partesGuion = (d: Datos, t: TextoClaude): string[] =>
  [hookHablado(d) ?? t.titular, hookDiceCifra(d) ? etiquetaSola(d) : cifraHablada(d), t.regla_en_claro, t.frase].map(conPunto);

// Si el hook ya dijo la cifra, la escena 2 dice solo qué es («En un contrato muy por encima…»), sin repetir el número.
const etiquetaSola = (d: Datos) => {
  const e = /^nuevos\b/.test(d.etiqueta_cifra) ? `son ${d.etiqueta_cifra}` : d.etiqueta_cifra;
  return e.charAt(0).toUpperCase() + e.slice(1);
};

/** Titular, cifra, regla y frase, en ese orden. Lanza si el resultado trae un dígito o se pasa de largo. */
export function guionNarrado(d: Datos, t: TextoClaude): string {
  const guion = partesGuion(d, t).join(" ");
  // Defensa en profundidad: verificar.ts ya rechaza dígitos en el texto de Claude y la cifra va en palabras.
  if (/\d/.test(guion)) throw new Error("el guion quedó con dígitos");
  if (guion.length > VOZ.max_caracteres_guion) throw new Error(`el guion tiene ${guion.length} caracteres (máximo ${VOZ.max_caracteres_guion})`);
  return guion;
}
