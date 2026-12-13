// Capa de explicación de las píldoras (ADR 0009, «explicador»): para quien no sabe del tema, cada video muestra cómo
// funciona en tres pasos, una palabra clave explicada y, si los datos lo permiten, una comparación visual.
// Todo es texto y aritmética del código, a partir de `Datos`: nada viene de Claude, nada se inventa.
import type { Datos, TipoHecho } from "./hechos.ts";

export type Paso = { icono: string; texto: string };
export type Glosa = { palabra: string; significa: string };
export type Barra = { texto: string; valor: string; ancho: number; tono: "gris" | "rojo" | "azul" }; // ancho: 0–100
export type Comparacion = { titulo: string; barras?: Barra[]; fichas?: { n: number; texto: string } };

// Iconos en SVG propios (viewBox 0 0 100 100), en vez de emojis: se ven igual en cualquier máquina que grabe el video.
export const ICONOS: Record<string, string> = {
  mano: `<path d="M30 55 V30 a6 6 0 0 1 12 0 V50 M42 48 V24 a6 6 0 0 1 12 0 V48 M54 48 V28 a6 6 0 0 1 12 0 V52 M66 52 V40 a6 6 0 0 1 12 0 V62 c0 16 -12 28 -28 28 c-12 0 -20 -6 -26 -16 L14 58 a6 6 0 0 1 10 -6 L30 60" fill="#f5d0a9" stroke="#161412" stroke-width="5" stroke-linejoin="round"/>`,
  lupa: `<circle cx="42" cy="42" r="24" fill="#cfe3f5" stroke="#161412" stroke-width="7"/><path d="M60 60 L84 84" stroke="#161412" stroke-width="11" stroke-linecap="round"/>`,
  alto: `<polygon points="32,8 68,8 92,32 92,68 68,92 32,92 8,68 8,32" fill="#c4271d"/><rect x="24" y="44" width="52" height="12" fill="#fff"/>`,
  visto: `<circle cx="50" cy="50" r="42" fill="#3f8f55"/><path d="M28 52 L44 66 L72 36" stroke="#fff" stroke-width="10" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  candado: `<path d="M30 46 V32 A20 20 0 0 1 70 32 V46" stroke="#555" stroke-width="10" fill="none"/><rect x="18" y="44" width="64" height="48" rx="8" fill="#c99a2e"/><circle cx="50" cy="66" r="7" fill="#5a420c"/>`,
  abierto: `<path d="M30 46 V32 A20 20 0 0 1 70 26" stroke="#555" stroke-width="10" fill="none"/><rect x="18" y="44" width="64" height="48" rx="8" fill="#3f8f55"/><circle cx="50" cy="66" r="7" fill="#1d4a2a"/>`,
  balanza: `<path d="M50 14 V84 M24 84 H76 M18 30 H82" stroke="#161412" stroke-width="6" stroke-linecap="round"/><path d="M18 30 L6 58 H30 Z M82 30 L70 58 H94 Z" fill="#e3b341" stroke="#161412" stroke-width="4" stroke-linejoin="round"/>`,
  billete: `<rect x="4" y="22" width="92" height="56" rx="6" fill="#5aa36a"/><circle cx="50" cy="50" r="16" fill="#cfe8cf"/>`,
  baja: `<path d="M50 12 V78 M24 54 L50 82 L76 54" stroke="#c4271d" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  sube: `<path d="M50 88 V22 M24 46 L50 18 L76 46" stroke="#3f8f55" stroke-width="12" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`,
  contrato: `<rect x="18" y="8" width="64" height="84" rx="4" fill="#fffdf8" stroke="#161412" stroke-width="5"/><path d="M30 30 H70 M30 44 H70 M30 58 H58" stroke="#888" stroke-width="5"/><path d="M34 78 c8 -10 14 6 22 -4 s10 4 14 0" stroke="#1f4e8c" stroke-width="4" fill="none"/>`,
  bandera: `<path d="M22 10 V92" stroke="#161412" stroke-width="7" stroke-linecap="round"/><path d="M26 14 H82 L70 32 L82 50 H26 Z" fill="#c4271d"/>`,
  libro: `<path d="M50 22 C38 14 20 14 8 18 V84 C20 80 38 80 50 88 C62 80 80 80 92 84 V18 C80 14 62 14 50 22 Z" fill="#fffdf8" stroke="#161412" stroke-width="5" stroke-linejoin="round"/><path d="M50 22 V88" stroke="#161412" stroke-width="5"/>`,
  ojo: `<path d="M6 50 C24 20 76 20 94 50 C76 80 24 80 6 50 Z" fill="#fffdf8" stroke="#161412" stroke-width="6"/><circle cx="50" cy="50" r="15" fill="#1f4e8c"/>`,
};

// Cómo funciona, en tres pasos y con palabras de la calle. Por tipo de hecho.
const PASOS: Record<TipoHecho, Paso[]> = {
  RECHAZO: [{ icono: "mano", texto: "Alguien pidió pagar una compra" }, { icono: "lupa", texto: "El sistema revisó las reglas antes" }, { icono: "alto", texto: "No cumplía: la plata no salió" }],
  SOBREGIRO: [{ icono: "baja", texto: "Bajó el presupuesto total" }, { icono: "balanza", texto: "Se recalculó el tope de cada rubro" }, { icono: "candado", texto: "El que quedó pasado se bloquea" }],
  DESBLOQUEO: [{ icono: "sube", texto: "Entró más presupuesto" }, { icono: "balanza", texto: "Se recalcularon los topes" }, { icono: "abierto", texto: "El rubro puede comprar otra vez" }],
  ADICION: [{ icono: "billete", texto: "Llegó plata nueva a la emergencia" }, { icono: "lupa", texto: "Se verificó de dónde viene" }, { icono: "sube", texto: "Crece el tope de cada rubro" }],
  REDUCCION: [{ icono: "baja", texto: "Salió plata de la emergencia" }, { icono: "balanza", texto: "Se recalcularon los topes" }, { icono: "candado", texto: "Si un rubro se pasa, se bloquea" }],
  RESUMEN: [{ icono: "mano", texto: "Cada compra pidió permiso" }, { icono: "lupa", texto: "El sistema revisó las reglas" }, { icono: "libro", texto: "Todo quedó en el libro público" }],
  SECOP: [{ icono: "contrato", texto: "Una entidad firmó un contrato" }, { icono: "lupa", texto: "Un agente lo comparó con otros" }, { icono: "bandera", texto: "Quedó marcado para revisar" }],
  PANORAMA: [{ icono: "alto", texto: "Hay una emergencia" }, { icono: "contrato", texto: "Se contrata rápido, sin licitación" }, { icono: "ojo", texto: "Todo queda público en SECOP" }],
};

// La palabra difícil de cada píldora, explicada. Primero por regla (más precisa), si no por tipo.
const GLOSA_REGLA: Record<string, Glosa> = {
  D2: { palabra: "Factura repetida", significa: "Una factura que ya se había cobrado. Pagarla otra vez sería pagar doble." },
  D3: { palabra: "Factura repetida", significa: "El mismo archivo de factura presentado otra vez para cobrarlo." },
  D4: { palabra: "Casi duplicado", significa: "Una factura que se parece demasiado a otra: mismo proveedor, valor y fecha cercanos." },
  D5: { palabra: "Compra fraccionada", significa: "Partir una compra en facturas pequeñas para que ninguna pase por los controles grandes." },
  MONTO_MAX: { palabra: "Máximo por solicitud", significa: "El tope de plata que se puede pedir en una sola compra." },
  PROVEEDOR: { palabra: "Proveedor verificado", significa: "Una empresa revisada: existe, está al día y puede venderle al Estado." },
  FIRMAS: { palabra: "Segunda firma", significa: "Otra persona revisa y firma los gastos de riesgo antes de pagarlos." },
  RECORTE: { palabra: "Tope", significa: "La parte del presupuesto que le toca a cada rubro. Si el total baja, el tope baja." },
  ADICION: { palabra: "Rubro", significa: "Una bolsa de plata para una necesidad: agua, albergue, salud, comida…" },
  D1: { palabra: "Factura repetida", significa: "Una factura que ya se había cobrado. Pagarla otra vez sería pagar doble." },
  SOBREPRECIO: { palabra: "Sobreprecio", significa: "Cobrar bastante más que el precio de referencia del mercado." },
  R1: { palabra: "Separación de funciones", significa: "Quien pide una compra no puede ser el mismo que la aprueba." },
  CUPO: { palabra: "Cupo", significa: "Lo que a un rubro todavía le queda por gastar dentro de su tope." },
  C1: { palabra: "Compra partida", significa: "Dividir una compra grande en varias pequeñas para saltarse controles." },
  C2: { palabra: "Concentración", significa: "Cuando casi todo el gasto de una entidad va a un mismo proveedor." },
  C3: { palabra: "Contrato repetido", significa: "Dos contratos casi iguales y seguidos: puede ser la misma compra." },
  C4: { palabra: "Valor típico", significa: "Lo que suele costar un contrato de la misma categoría (la mediana)." },
  C5: { palabra: "Ejecución", significa: "Lo que de verdad se ha facturado y pagado de un contrato." },
};
const GLOSA_TIPO: Record<TipoHecho, Glosa> = {
  RECHAZO: { palabra: "Control previo", significa: "Revisar la compra antes de pagarla, no cuando la plata ya salió." },
  SOBREGIRO: { palabra: "Tope", significa: "La parte del presupuesto que le toca a cada rubro. Si el total cambia, el tope cambia." },
  DESBLOQUEO: { palabra: "Rubro", significa: "Una bolsa de plata para una necesidad: agua, albergue, salud, comida…" },
  ADICION: { palabra: "Presupuesto de la emergencia", significa: "Toda la plata para atenderla. De ahí sale el tope de cada rubro." },
  REDUCCION: { palabra: "Presupuesto de la emergencia", significa: "Toda la plata para atenderla. De ahí sale el tope de cada rubro." },
  RESUMEN: { palabra: "Libro público", significa: "El registro de cada decisión sobre la plata. No se borra y cualquiera lo puede leer." },
  SECOP: { palabra: "Urgencia manifiesta", significa: "Permiso para contratar rápido y sin licitación en una emergencia. Igual se publica." },
  PANORAMA: { palabra: "Licitación", significa: "Concurso abierto para elegir quién vende. En urgencias se salta: por eso hay que mirar más." },
};

export const pasosDe = (d: Datos): Paso[] => PASOS[d.tipo];
export const glosaDe = (d: Datos): Glosa => GLOSA_REGLA[d.regla] ?? GLOSA_TIPO[d.tipo];

const numero = (s: string) => Number(s.replace(/[^\d,]/g, "").replace(",", "."));

/** Comparación visual si los datos la permiten (señales de SECOP con su cifra propia); si no, undefined. */
export function comparacionDe(d: Datos): Comparacion | undefined {
  const l = d.lineas[0];
  if (d.tipo !== "SECOP" || !l) return undefined;
  if (d.regla === "C4") {
    const veces = numero(l.cifra);
    if (!(veces > 1)) return undefined;
    return { titulo: "Así se ve", barras: [
      { texto: "Un contrato típico de su tipo", valor: "1", ancho: Math.max(2, 100 / veces), tono: "gris" },
      { texto: "Este contrato", valor: `${l.cifra} veces`, ancho: 100, tono: "rojo" },
    ] };
  }
  if (d.regla === "C2") {
    const pct = numero(l.cifra);
    if (!(pct > 0 && pct <= 100)) return undefined;
    return { titulo: "De cada 100 pesos de urgencia de la entidad", barras: [
      { texto: "Fueron a este proveedor", valor: l.cifra, ancho: pct, tono: "rojo" },
      { texto: "A todos los demás", valor: `${Math.round(100 - pct)} %`, ancho: Math.max(2, 100 - pct), tono: "gris" },
    ] };
  }
  if (d.regla === "C5") {
    const contrato = numero(l.cifra), exceso = numero(d.cifra);
    if (!(contrato > 0 && exceso > 0)) return undefined;
    const total = contrato + exceso;
    return { titulo: "Lo pactado y lo cobrado", barras: [
      { texto: "Lo que decía el contrato", valor: l.cifra, ancho: (contrato / total) * 100, tono: "gris" },
      { texto: "Lo cobrado de más", valor: d.cifra, ancho: Math.max(3, (exceso / total) * 100), tono: "rojo" },
    ] };
  }
  if (d.regla === "C1") {
    const n = Math.round(numero(l.cifra));
    if (!(n >= 2 && n <= 12)) return undefined;
    return { titulo: "Con el mismo proveedor, uno tras otro", fichas: { n, texto: "contratos seguidos" } };
  }
  return undefined;
}
