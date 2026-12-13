// Hooks de las píldoras (ADR 0036): la frase que abre el video y engancha. Pura: test/hooks.test.ts.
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

/**
 * El monto del hook: exacto si se puede decir corto; si no, desde los mil millones, redondeado HACIA ABAJO a tres cifras
 * significativas en millones y con «más de» ($177.624.404.592 → más de $177.000 millones): corto y sigue siendo cierto.
 * El recibo de la escena 2 muestra siempre la cifra exacta.
 */
export function montoHook(d: Datos): { n: number; masDe: boolean } {
  const { n } = valorCifra(d);
  if (n < 1e9 || n % 100_000 === 0) return { n, masDe: false };
  const m = Math.floor(n / 1e6);
  const paso = 10 ** Math.max(0, String(m).length - 3);
  return { n: Math.floor(m / paso) * paso * 1e6, masDe: true };
}

/** Monto corto para pantalla: $30.000.000 → «$30 millones», $18.500.000 → «$18,5 millones»; si no, completo o «más de». */
export function cifraCorta(d: Datos): string {
  const { esMonto } = valorCifra(d);
  if (!esMonto) return String(valorCifra(d).n);
  const { n, masDe } = montoHook(d);
  if (n === 1_000_000) return "$1 millón";
  const corta = n >= 1_000_000 && n % 100_000 === 0 ? `$${millones(n / 1_000_000)} millones` : cop(n);
  return masDe ? `más de ${corta}` : corta;
}

const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const llenar = (hook: string, cifra: string) => (hook.startsWith(MARCA) ? mayuscula(hook.replace(MARCA, cifra)) : hook.replace(MARCA, cifra));

/** Problemas de un hook. Además de las reglas de siempre: la marca a lo sumo una vez, y solo si la cifra es un monto. */
export function problemasHook(hook: string, d: Datos, permitido: Permitido): string[] {
  const veces = hook.split(MARCA).length - 1;
  const problemas: string[] = [];
  if (veces > 1) problemas.push("hook: usa la cifra más de una vez");
  if (veces && !valorCifra(d).esMonto) problemas.push("hook: usa la cifra pero el hecho no es un monto");
  const lleno = llenar(hook, cifraCorta(d));
  if (lleno.trim().length > PILDORA.max_caracteres.hook) problemas.push(`hook: ${lleno.trim().length} caracteres, máximo ${PILDORA.max_caracteres.hook}`);
  // Las reglas de texto se aplican al hook sin la marca (la cifra la pone el código, no Claude).
  problemas.push(...problemasCampo("hook", hook.replace(MARCA, " ").replace(/\s+/g, " "), Infinity, permitido));
  return [...new Set(problemas)];
}

/** Elige el primer hook que pasa y devuelve los campos que se agregan a `Datos`. */
export function elegirHook(hooks: string[] | undefined, d: Datos, permitido: Permitido): Pick<Datos, "hooks" | "hook_elegido" | "hook"> {
  const lista = (hooks ?? []).map((h) => h.trim()).filter(Boolean).slice(0, 3);
  const i = lista.findIndex((h) => problemasHook(h, d, permitido).length === 0);
  return i < 0 ? { hooks: lista, hook_elegido: -1 } : { hooks: lista, hook_elegido: i, hook: llenar(lista[i], cifraCorta(d)) };
}

/** El hook elegido como se dice en voz alta (la cifra en palabras), o undefined si no hay hook. */
export function hookHablado(d: Datos): string | undefined {
  const crudo = d.hook_elegido !== undefined && d.hook_elegido >= 0 ? d.hooks?.[d.hook_elegido] : undefined;
  if (!crudo) return undefined;
  if (!crudo.includes(MARCA)) return crudo;
  const { n, masDe } = montoHook(d);
  return llenar(crudo, `${masDe ? "más de " : ""}${pesosEnPalabras(n)}`);
}

/** ¿El hook elegido ya dijo la cifra? Entonces la voz no la repite en la escena 2. */
export const hookDiceCifra = (d: Datos) =>
  d.hook_elegido !== undefined && d.hook_elegido >= 0 && !!d.hooks?.[d.hook_elegido]?.includes(MARCA);
