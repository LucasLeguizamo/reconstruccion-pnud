// Hooks de las píldoras (ADR 0009): la frase que abre el video y engancha. Pura: test/hooks.test.ts.
// Claude propone tres con patrones distintos y puede dejar el hueco «{CIFRA}», que llena este archivo con la cifra del
// libro: corta en pantalla («$30 millones») y en palabras para la voz («treinta millones de pesos»). Así el hook puede
// tener el número sin que un modelo lo escriba (ADR 0004). Cada hook pasa por las mismas reglas que el resto del texto.
// Se usa el primero que pase; si ninguno pasa, el titular. Un hook nunca detiene la píldora.
import { PILDORA } from "./config.ts";
import { cop, type Datos } from "./hechos.ts";
import { pesosEnPalabras } from "./numeros.ts";
import { problemasCampo, type Permitido } from "./verificar.ts";

export const MARCA = "{CIFRA}";

/** La cifra grande como número, y si es un monto en pesos. */
export function valorCifra(d: Datos): { n: number; esMonto: boolean } {
  const digitos = d.cifra.replace(/\D/g, "");
  if (!digitos) throw new Error(`cifra sin dígitos: «${d.cifra}»`);
  return { n: Number(digitos), esMonto: d.cifra.trim().startsWith("$") };
}

const millones = (x: number) => x.toLocaleString("es-CO", { maximumFractionDigits: 1 });
/** Monto corto para pantalla, exacto: $30.000.000 → «$30 millones», $18.500.000 → «$18,5 millones»; si no es exacto, completo. */
export function cifraCorta(d: Datos): string {
  const { n, esMonto } = valorCifra(d);
  if (!esMonto) return String(n);
  if (n === 1_000_000) return "$1 millón";
  return n >= 1_000_000 && n % 100_000 === 0 ? `$${millones(n / 1_000_000)} millones` : cop(n);
}

/** Problemas de un hook. Además de las reglas de siempre: la marca a lo sumo una vez, y solo si la cifra es un monto. */
export function problemasHook(hook: string, d: Datos, permitido: Permitido): string[] {
  const veces = hook.split(MARCA).length - 1;
  const problemas: string[] = [];
  if (veces > 1) problemas.push("hook: usa la cifra más de una vez");
  if (veces && !valorCifra(d).esMonto) problemas.push("hook: usa la cifra pero el hecho no es un monto");
  const lleno = hook.replace(MARCA, cifraCorta(d));
  if (lleno.trim().length > PILDORA.max_caracteres.hook) problemas.push(`hook: ${lleno.trim().length} caracteres, máximo ${PILDORA.max_caracteres.hook}`);
  // Las reglas de texto se aplican al hook sin la marca (la cifra la pone el código, no Claude).
  problemas.push(...problemasCampo("hook", hook.replace(MARCA, " ").replace(/\s+/g, " "), Infinity, permitido));
  return [...new Set(problemas)];
}

/** Elige el primer hook que pasa y devuelve los campos que se agregan a `Datos`. */
export function elegirHook(hooks: string[] | undefined, d: Datos, permitido: Permitido): Pick<Datos, "hooks" | "hook_elegido" | "hook"> {
  const lista = (hooks ?? []).map((h) => h.trim()).filter(Boolean).slice(0, 3);
  const i = lista.findIndex((h) => problemasHook(h, d, permitido).length === 0);
  return i < 0 ? { hooks: lista, hook_elegido: -1 } : { hooks: lista, hook_elegido: i, hook: lista[i].replace(MARCA, cifraCorta(d)) };
}

/** El hook elegido como se dice en voz alta (la cifra en palabras), o undefined si no hay hook. */
export function hookHablado(d: Datos): string | undefined {
  const crudo = d.hook_elegido !== undefined && d.hook_elegido >= 0 ? d.hooks?.[d.hook_elegido] : undefined;
  if (!crudo) return undefined;
  return crudo.includes(MARCA) ? crudo.replace(MARCA, pesosEnPalabras(valorCifra(d).n)) : crudo;
}
