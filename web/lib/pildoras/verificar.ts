// Verificación del texto que redacta Claude antes de que llegue a una píldora. Pura: test/pildoras.test.ts.
// Dos reglas (ADR 0004):
//   1. Claude no escribe cifras. Todo número en su texto debe estar, tal cual, en los datos que pinta la plantilla;
//      montos en palabras («millones», «$», «%») y números escritos con letras se rechazan siempre.
//   2. Nunca se nombra a un proveedor: ni razón social ni NIT, ni rastro de una (SAS, Ltda., «NIT»).
// Un problema = la píldora no se crea: queda RECHAZADA por «verificador» con el motivo (regla 5: lo bloqueado se registra).
import { PILDORA } from "./config.ts";

export type TextoClaude = { titular: string; frase: string; regla_en_claro: string };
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

export function verificarTexto(t: TextoClaude, permitido: { numeros: string[]; proveedores: { nit: string; razon_social: string }[] }): string[] {
  const problemas: string[] = [];
  const numeros = new Set(permitido.numeros.flatMap((x) => String(x).match(/\d+(?:[.,]\d+)*/g) ?? []).map(soloDigitos));
  for (const k of CAMPOS) {
    const v = typeof t?.[k] === "string" ? t[k].trim() : "";
    if (!v) { problemas.push(`${k}: vacío`); continue; }
    const max = PILDORA.max_caracteres[k];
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
  }
  return [...new Set(problemas)];
}

// La salida de Claude llega como JSON; cualquier forma inesperada se trata como texto vacío (y falla la verificación).
export function leerTexto(json: unknown): TextoClaude {
  const o = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
  const s = (k: string) => (typeof o[k] === "string" ? (o[k] as string).trim() : "");
  return { titular: s("titular"), frase: s("frase"), regla_en_claro: s("regla_en_claro") };
}
