// Guion que lee la voz (ADR 0009). Puro y determinista: el mismo texto aprobado + los mismos datos dan siempre el mismo
// guion, así que no hace falta guardarlo para auditarlo (se reconstruye desde la fila de `pildoras`).
//   - Las palabras son las que Claude redactó y verificar.ts ya aprobó (sin cifras ni nombres).
//   - La cifra la pone este archivo, en palabras, desde `Datos` (numeros.ts). Nunca pasa por Claude ni por ElevenLabs
//     como dígitos.
//   - No se leen la fecha, el código de la regla ni el desglose: están en pantalla y alargan el audio sin informar más.
import { VOZ } from "./config.ts";
import { RUBRO_CLARO, type Datos } from "./hechos.ts";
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

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** «2026-12-12» o «12 de diciembre de 2026» → «el doce de diciembre» (con el año solo si `conAnio`), en palabras. */
export function fechaHablada(f: string, conAnio = false): string {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f), larga = /^(\d{1,2}) de (\w+) de (\d{4})$/.exec(f);
  const [dia, mes, anio] = iso ? [Number(iso[3]), MESES[Number(iso[2]) - 1], Number(iso[1])] : larga ? [Number(larga[1]), larga[2], Number(larga[3])] : [];
  if (!dia || !mes) return "";
  return `el ${dia === 1 ? "primero" : enPalabras(dia)} de ${mes}${conAnio ? ` de ${enPalabras(anio!)}` : ""}`;
}

/**
 * De dónde sale el dato, dicho en voz: la fuente y, si se sabe, dónde y cuándo. Texto del código, sin dígitos; va al
 * comienzo de la escena 2 (la del recibo). Vacío si no hay nada que decir.
 */
export function contextoHablado(d: Datos, corto = false): string {
  const fila = (k: string) => d.filas?.find(([a]) => a === k)?.[1];
  if (corto) return d.tipo === "SECOP" || d.tipo === "PANORAMA" ? "Está en SECOP dos" : "Está en el libro público de la emergencia";
  if (d.tipo === "SECOP") {
    const lugar = fila("Lugar"), firmado = fechaHablada(fila("Firmado") ?? "", true), entidad = fila("Entidad");
    const en = lugar && !/no definido/i.test(lugar) ? ` en ${lugar}` : "";
    if (entidad) return `Según SECOP dos, ${entidad}${en ? `,${en},` : ""} firmó este contrato de urgencia${firmado ? ` ${firmado}` : ""}`;
    return `Lo publica SECOP dos, el portal de compras del Estado: es un contrato de urgencia${en || firmado ? ` firmado${en}${firmado ? ` ${firmado}` : ""}` : ""}`;
  }
  if (d.tipo === "PANORAMA") return "Son datos abiertos de SECOP dos, donde el Estado publica cada contrato";
  const cuando = fechaHablada(d.fecha);
  const rubro = !d.rubro ? "" : d.rubro === "GLOBAL" ? ", en el presupuesto total" : `, en el rubro de ${RUBRO_CLARO[d.rubro] ?? d.rubro.toLowerCase()}`;
  return `Quedó registrado en el libro público de la emergencia${cuando ? ` ${cuando}` : ""}${rubro}`;
}

/**
 * Las cuatro partes del guion, una por escena de la plantilla de papel: hook (o el titular si no hay), contexto y cifra,
 * regla, cierre. `contexto`: la fuente completa, corta o ninguna (según quepa en el máximo de la voz).
 */
export const partesGuion = (d: Datos, t: TextoClaude, contexto: "largo" | "corto" | "ninguno" = "largo"): string[] => {
  const ctx = contexto === "ninguno" ? "" : contextoHablado(d, contexto === "corto");
  // Si el hook ya dijo la cifra, la escena 2 dice qué es; pero una coletilla («que no salieron») sola tras el contexto
  // suena cortada: en ese caso basta el contexto.
  const yaDicha = hookDiceCifra(d);
  const cifra = yaDicha ? (ctx && /^que\b/i.test(d.etiqueta_cifra) ? "" : etiquetaSola(d)) : cifraHablada(d);
  const p2 = [ctx, cifra].filter(Boolean).map((s) => conPunto(mayuscula(s))).join(" ");
  return [hookHablado(d) ?? t.titular, p2, t.regla_en_claro, t.frase].map((s, i) => (i === 1 ? s : conPunto(mayuscula(s))));
};
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// Si el hook ya dijo la cifra, la escena 2 dice solo qué es («En un contrato muy por encima…»), sin repetir el número.
const etiquetaSola = (d: Datos) => {
  const e = /^nuevos\b/.test(d.etiqueta_cifra) ? `son ${d.etiqueta_cifra}` : d.etiqueta_cifra;
  return e.charAt(0).toUpperCase() + e.slice(1);
};

/** Titular, cifra, regla y frase, en ese orden. Lanza si el resultado trae un dígito o se pasa de largo. */
/** Las partes que de verdad lee la voz: con la fuente completa si cabe en el máximo del guion; si no, corta; si no, sin ella. */
export function partesNarradas(d: Datos, t: TextoClaude): string[] {
  for (const c of ["largo", "corto"] as const) {
    const p = partesGuion(d, t, c);
    if (p.join(" ").length <= VOZ.max_caracteres_guion) return p;
  }
  return partesGuion(d, t, "ninguno");
}

export function guionNarrado(d: Datos, t: TextoClaude): string {
  const guion = partesNarradas(d, t).join(" ");
  // Defensa en profundidad: verificar.ts ya rechaza dígitos en el texto de Claude y la cifra va en palabras.
  if (/\d/.test(guion)) throw new Error("el guion quedó con dígitos");
  if (guion.length > VOZ.max_caracteres_guion) throw new Error(`el guion tiene ${guion.length} caracteres (máximo ${VOZ.max_caracteres_guion})`);
  return guion;
}
