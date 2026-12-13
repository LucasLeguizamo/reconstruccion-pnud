// Verificación del texto que redacta Claude antes de que llegue a una píldora. Pura: test/pildoras.test.ts.
// Dos reglas (ADR 0004):
//   1. Claude no escribe cifras. Todo número en su texto debe estar, tal cual, en los datos que pinta la plantilla;
//      montos en palabras («millones», «$», «%») y números escritos con letras se rechazan siempre.
//   2. Nunca se nombra a un proveedor: ni razón social ni NIT, ni rastro de una (SAS, Ltda., «NIT»).
// Un problema = la píldora no se crea: queda RECHAZADA por «verificador» con el motivo (regla 5: lo bloqueado se registra).
import { PILDORA } from "./config.ts";

// hooks: propuestas de gancho para el inicio del video (ADR 0036); opcionales, se verifican aparte (hooks.ts).
export type TextoClaude = { titular: string; frase: string; regla_en_claro: string; hooks?: string[] };
export type Permitido = { numeros: string[]; proveedores: { nit: string; razon_social: string }[] };
export const CAMPOS = ["titular", "frase", "regla_en_claro"] as const;

const sinTildes = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
const normal = (s: string) => sinTildes(s).toLowerCase().replace(/[^a-z0-9ñ]+/g, " ").trim();
const soloDigitos = (s: string) => s.replace(/\D/g, "");

const MONTO_EN_PALABRAS = /\$|%|\b(mil|miles|millon|millones|millardo|millardos|billon|billones|cop|usd|pesos?)\b/;
// Números escritos con letras (sin «un/una/uno», que son artículos). Normalizado: sin tildes.
const NUMERO_EN_LETRAS = /\b(cero|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce|trece|catorce|quince|dieci\w*|veint\w*|treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa|cien|ciento|doscient\w*|trescient\w*|cuatrocient\w*|quinient\w*|seiscient\w*|setecient\w*|ochocient\w*|novecient\w*|docena|decena|centena)s?\b/;
const RASTRO_EMPRESA = /\b(s ?a ?s|sas|ltda|limitada|nit|s ?en ?c|e ?u)\b|\bs\.a\.?(?=\W|$)/;
const SUFIJOS = /\b(s ?a ?s|sas|ltda|limitada|s ?a|e ?u|sintetica|sintetico|y cia|cia)\b/g;

// Núcleo comparable de una razón social: sin sufijos societarios ni «(sintética)».
export const nucleoRazonSocial = (r: string) => normal(r).replace(SUFIJOS, " ").replace(/\s+/g, " ").trim();

export function verificarTexto(t: TextoClaude, permitido: Permitido): string[] {
  const problemas: string[] = [];
  for (const k of CAMPOS) problemas.push(...problemasCampo(k, typeof t?.[k] === "string" ? t[k] : "", PILDORA.max_caracteres[k], permitido));
  return [...new Set(problemas)];
}

/** Las reglas de ADR 0004 sobre un solo texto (también lo usan los hooks). Lista vacía = pasa. */
// Palabras de acusación: un control detuvo algo o un agente vio una señal; eso no es un delito probado (ADR 0004 y 0036).
const ACUSACION = /\b(fraude|fraudulent\w*|rob[oóa]\w*|robar\w*|ladr[oó]n\w*|corrup\w*|estafa\w*|desfalc\w*|delito\w*|peculado|malvers\w*|sobrecost\w*|irregularidad\w*|ilegal\w*|saque[oó]\w*|saqueo|chanchull\w*|serrucho)\b/;

export function problemasCampo(k: string, texto: string, max: number, permitido: Permitido): string[] {
  const v = texto.trim();
  if (!v) return [`${k}: vacío`];
  const problemas: string[] = [];
  if (ACUSACION.test(sinTildes(v).toLowerCase())) problemas.push(`${k}: acusa o insinúa un delito`);
  const numeros = new Set(permitido.numeros.flatMap((x) => String(x).match(/\d+(?:[.,]\d+)*/g) ?? []).map(soloDigitos));
  if (v.length > max) problemas.push(`${k}: ${v.length} caracteres, máximo ${max}`);
  for (const m of v.match(/\d+(?:[.,]\d+)*/g) ?? [])
    if (!numeros.has(soloDigitos(m))) problemas.push(`${k}: escribe una cifra que no está en los datos (Claude no escribe números)`); // sin repetirla: podría ser un NIT
  const n = normal(v);
  if (MONTO_EN_PALABRAS.test(sinTildes(v).toLowerCase())) problemas.push(`${k}: menciona un monto en palabras o símbolos`);
  if (NUMERO_EN_LETRAS.test(n)) problemas.push(`${k}: escribe un número con letras`);
  if (RASTRO_EMPRESA.test(n) || RASTRO_EMPRESA.test(sinTildes(v).toLowerCase())) problemas.push(`${k}: nombra o señala a una empresa (SAS, Ltda., NIT)`);
  for (const p of permitido.proveedores) {
    const nucleo = nucleoRazonSocial(p.razon_social);
    if (nucleo.length >= 4 && ` ${n} `.includes(` ${nucleo} `)) problemas.push(`${k}: nombra a un proveedor`);
    if (p.nit && soloDigitos(v).includes(soloDigitos(p.nit))) problemas.push(`${k}: contiene el NIT de un proveedor`);
  }
  return [...new Set(problemas)];
}

// La salida de Claude llega como JSON; cualquier forma inesperada se trata como texto vacío (y falla la verificación).
export function leerTexto(json: unknown): TextoClaude {
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  const hooks = ["hook_1", "hook_2", "hook_3"].map(s).filter(Boolean);
  return { titular: s("titular"), frase: s("frase"), regla_en_claro: s("regla_en_claro"), ...(hooks.length ? { hooks } : {}) };
}
