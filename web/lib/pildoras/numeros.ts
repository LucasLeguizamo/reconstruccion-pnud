// Números en palabras, español de Colombia. Pura: test/voz.test.ts.
// Por qué existe (ADR 0009): la voz nunca recibe una cifra en dígitos. Si se le pasa "$30.000.000" a un modelo de voz,
// puede leer "treinta punto cero cero cero", "treinta mil" o cambiar de idioma. Aquí la cifra del libro se convierte
// a palabras con una regla fija y probada; ElevenLabs solo pronuncia texto.

const UNIDADES = [
  "", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece",
  "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós",
  "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const DECENAS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const CENTENAS = [
  "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos",
  "ochocientos", "novecientos",
];

function menorQueMil(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cien";
  const c = Math.floor(n / 100), r = n % 100;
  const decenas = r < 30 ? UNIDADES[r] : DECENAS[Math.floor(r / 10)] + (r % 10 ? ` y ${UNIDADES[r % 10]}` : "");
  return [CENTENAS[c], decenas].filter(Boolean).join(" ");
}

// «uno» delante de un sustantivo (mil, millones, pesos, intento) se acorta: un, veintiún, ciento un.
export const apocope = (s: string) => s.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");

function menorQueMillon(n: number): string {
  const miles = Math.floor(n / 1000), resto = n % 1000;
  const m = miles === 0 ? "" : miles === 1 ? "mil" : `${apocope(menorQueMil(miles))} mil`;
  return [m, menorQueMil(resto)].filter(Boolean).join(" ");
}

/** Entero no negativo en palabras (hasta 999 billones): 2_000_000_000 → «dos mil millones». */
export function enPalabras(n: number): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error(`no es un entero no negativo: ${n}`);
  if (n === 0) return "cero";
  const billones = Math.floor(n / 1e12), millones = Math.floor(n / 1e6) % 1e6, resto = n % 1e6;
  return [
    billones === 0 ? "" : billones === 1 ? "un billón" : `${apocope(menorQueMillon(billones))} billones`,
    millones === 0 ? "" : millones === 1 ? "un millón" : `${apocope(menorQueMillon(millones))} millones`,
    menorQueMillon(resto),
  ].filter(Boolean).join(" ");
}

/** Pesos en palabras: 30_000_000 → «treinta millones de pesos»; 1_500_000 → «un millón quinientos mil pesos». */
export function pesosEnPalabras(n: number): string {
  if (n === 1) return "un peso";
  const de = n >= 1e6 && n % 1e6 === 0 ? "de " : "";
  return `${apocope(enPalabras(n))} ${de}pesos`;
}
