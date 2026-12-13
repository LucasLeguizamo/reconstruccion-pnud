// Píldoras desde SECOP II (observación externa, SPEC 1.2): contratos REALES de urgencia manifiesta de entidades públicas
// (datos abiertos jbjy-vk9h → contratos_observados) y las señales que les ponen los agentes C1–C5 (db/agentes).
// Puro: test/secop.test.ts. Las reglas de ADR 0004 siguen igual: las cifras salen de aquí, Claude no ve montos,
// ni la entidad, ni el proveedor; ve el lugar y de qué trata el contrato, sin números.
//
// Tono (ADR 0009, «Píldoras desde SECOP»): una señal de un agente NO es una prueba. El sello dice «Para revisar», la
// nota del cierre lo dice en claro, el prompt lo exige y verificar.ts rechaza palabras de acusación.
// La entidad pública se muestra (es quien contrata con plata pública y SECOP la publica) si PILDORA_SECOP.mostrar_entidad;
// el proveedor nunca: puede ser una empresa legítima, y si es persona natural ni siquiera está en la base (Ley 1581).
import { PILDORA_SECOP } from "./config.ts";
import { cop, fechaColombia, RUBRO_CLARO, type Datos, type EntradaClaude } from "./hechos.ts";
import { enPalabras } from "./numeros.ts";
import { fechaLarga } from "./plantilla-papel.ts";

export const REGLAS_SECOP = ["C1", "C2", "C3", "C4", "C5"] as const;

export const NOMBRE_SENAL: Record<string, string> = {
  C1: "Posible compra partida", C2: "Proveedor concentrado", C3: "Posible contrato repetido",
  C4: "Monto fuera de lo común", C5: "Ejecución por encima de lo contratado",
};

// Qué mira cada agente, sin números (los umbrales están en PARAMETROS §14) y sin palabras de cantidad que el verificador rechaza.
export const SENAL_CLARA: Record<string, string> = {
  C1: "Varios contratos seguidos con el mismo proveedor pueden ser una compra partida para saltarse controles.",
  C2: "Cuando un solo proveedor se lleva buena parte del gasto de urgencia de una entidad, se mira de cerca.",
  C3: "Un contrato casi igual a otro reciente, con el mismo proveedor y la misma entidad, se revisa.",
  C4: "Un contrato mucho más grande que los de su mismo tipo se revisa antes de darlo por normal.",
  C5: "Nadie debería facturar ni cobrar más de lo que dice su contrato.",
};

// Lo que pasó, en llano, para Claude (sin cifras).
const QUE: Record<string, string> = {
  C1: "Un agente de control encontró en SECOP varios contratos de urgencia firmados en pocos días entre la misma entidad y el mismo proveedor.",
  C2: "Un agente de control encontró en SECOP que un solo proveedor concentra buena parte de los contratos de urgencia de una entidad pública en un año.",
  C3: "Un agente de control encontró en SECOP un contrato de urgencia casi igual a otro reciente: misma entidad, mismo proveedor, objeto y valor parecidos.",
  C4: "Un agente de control encontró en SECOP un contrato de urgencia mucho más grande que los demás contratos de su misma categoría.",
  C5: "Un agente de control encontró en SECOP un contrato de urgencia en el que lo facturado o lo pagado supera el valor del contrato.",
};

// Qué es la cifra grande (siempre en pesos: así el hook puede usar {CIFRA} y la voz la dice en palabras).
const ETIQUETA: Record<string, string> = {
  C1: "en un contrato que se suma a una serie con el mismo proveedor",
  C2: "en un contrato de un proveedor que concentra el gasto de urgencia de la entidad",
  C3: "en un contrato casi igual a otro reciente",
  C4: "en un contrato muy por encima de lo usual en su categoría",
  C5: "facturados o pagados por encima de lo contratado",
};

export const NOTA_SENAL = "Una señal no es una prueba: es una razón para revisar el expediente en SECOP.";

/** Una alerta abierta de los agentes con su contrato, como la lee fuente.ts (sin NIT ni documento del proveedor). */
export type AlertaSecop = {
  alerta_id: string; regla: string; valor: number; umbral: number; abierta_ts: string;
  contrato: {
    id_contrato: string; entidad: string; departamento: string; ciudad: string; fecha_firma: string;
    valor: number; valor_facturado: number; valor_pagado: number; rubro: string; objeto: string; url: string;
    persona_natural: boolean; proveedor: string; // proveedor: solo para que el verificador lo prohíba; nunca va a Datos ni a Claude
  };
};

// Nombres propios de SECOP vienen en mayúsculas: «SAN ANDRÉS DE TUMACO» → «San Andrés de Tumaco».
const MINUSCULAS = new Set(["de", "del", "la", "las", "los", "y", "e", "el"]);
export const nombrePropio = (s: string) =>
  s.trim().toLowerCase().split(/\s+/).filter(Boolean)
    .map((w, i) => (i > 0 && MINUSCULAS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(" ");

/** «Mocoa, Putumayo»; sin repetir si municipio y departamento coinciden; «Colombia» si SECOP no trae lugar. */
export function lugarDe(ciudad: string, departamento: string): string {
  const c = nombrePropio(ciudad.replace(/^no definid[oa]$/i, "")), d = nombrePropio(departamento.replace(/^no definid[oa]$/i, ""));
  if (c && d && c !== d && !d.startsWith(c)) return `${c}, ${d}`;
  return c || d || "Colombia";
}

/** Objeto del contrato para Claude: sin dígitos, sin símbolos de monto, cortado en palabra. Solo si no es persona natural. */
export function objetoLimpio(objeto: string, max: number = PILDORA_SECOP.max_caracteres_objeto): string {
  const s = objeto.replace(/[\d$%#]+/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
  if (s.length <= max) return s;
  const corte = s.slice(0, max);
  return corte.slice(0, Math.max(corte.lastIndexOf(" "), 1)).trim();
}

/** Objeto del contrato para la pantalla: en minúscula con mayúscula inicial, cortado en palabra con «…». */
export function objetoPantalla(objeto: string, max: number = PILDORA_SECOP.max_caracteres_objeto_pantalla): string {
  const s = objeto.replace(/\s+/g, " ").trim().toLowerCase();
  if (!s) return "";
  const corto = s.length <= max ? s : `${s.slice(0, s.slice(0, max).lastIndexOf(" ") > 0 ? s.slice(0, max).lastIndexOf(" ") : max).replace(/[\s,.;:-]+$/, "")}…`;
  return corto.charAt(0).toUpperCase() + corto.slice(1);
}
const decimal = (x: number, d = 1) => x.toLocaleString("es-CO", { maximumFractionDigits: d });

export function datosDeSecop(a: AlertaSecop): { datos: Datos; entrada: EntradaClaude; prohibidos: { nit: string; razon_social: string }[] } {
  if (!(REGLAS_SECOP as readonly string[]).includes(a.regla)) throw new Error(`la alerta ${a.alerta_id} es ${a.regla}: no genera píldora de SECOP`);
  const k = a.contrato;
  // Un contrato con valor 0 en la base no es confiable: SECOP publica valores con decimales que la ingesta puede dejar
  // en 0 (p. ej. CO1.PCCNTR.6765925 vale $222.670.587.388,5 y quedó en 0). Sin valor real no hay noticia.
  if (!(k.valor > 0)) throw new Error(`el contrato ${k.id_contrato} tiene valor 0 en la base: dato no confiable, no se hace píldora`);
  const exceso = Math.max(k.valor_facturado, k.valor_pagado) - k.valor;
  const monto = a.regla === "C5" ? exceso : k.valor;
  if (!(monto > 0)) throw new Error(`la alerta ${a.alerta_id} no tiene un monto positivo para mostrar`);
  const lugar = lugarDe(k.ciudad, k.departamento);
  const firma = k.fecha_firma ? fechaLarga(fechaColombia(k.fecha_firma)) : "";
  // La cifra propia de cada señal, como línea del recibo (texto del código, no la lee la voz).
  const linea: Record<string, { texto: string; cifra: string } | undefined> = {
    C1: { texto: "Contratos seguidos con el mismo proveedor", cifra: String(Math.round(a.valor)) },
    C2: { texto: "Parte del gasto de urgencia de la entidad", cifra: `${decimal(a.valor * 100, 0)} %` },
    C3: undefined,
    C4: { texto: "Veces el valor típico de su categoría", cifra: decimal(a.valor) },
    C5: { texto: "Valor del contrato", cifra: cop(k.valor) },
  };
  const filas: [string, string][] = [
    ["Señal", "Para revisar"],
    ...(PILDORA_SECOP.mostrar_entidad && k.entidad ? [["Entidad", nombrePropio(k.entidad)] as [string, string]] : []),
    ["Lugar", lugar],
    ...(firma ? [["Firmado", firma] as [string, string]] : []),
    ["Contrato", k.id_contrato],
  ];
  const datos: Datos = {
    tipo: "SECOP", emergencia_id: PILDORA_SECOP.emergencia, regla: a.regla, nombre_regla: NOMBRE_SENAL[a.regla], rubro: k.rubro,
    cifra: cop(monto), etiqueta_cifra: ETIQUETA[a.regla], lineas: linea[a.regla] ? [linea[a.regla]!] : [],
    fecha: fechaColombia(a.abierta_ts), fuente: `/api/v1/emergencias/${PILDORA_SECOP.emergencia}/alertas?regla=${a.regla}`,
    filas, nota: NOTA_SENAL, ...(!k.persona_natural && objetoPantalla(k.objeto) ? { objeto: objetoPantalla(k.objeto) } : {}), pie_fuente: `SECOP II, datos abiertos (datos.gov.co) · contrato ${k.id_contrato}`,
  };
  const objeto = k.persona_natural ? "" : objetoLimpio(k.objeto);
  const entrada: EntradaClaude = {
    tipo_hecho: "SECOP", que_paso: QUE[a.regla], nombre_regla: NOMBRE_SENAL[a.regla], regla_explicada: SENAL_CLARA[a.regla],
    rubro: RUBRO_CLARO[k.rubro] ?? "", cifra_es: "monto", lugar, ...(objeto ? { objeto } : {}),
  };
  const prohibidos = !k.persona_natural && k.proveedor ? [{ nit: "", razon_social: k.proveedor }] : [];
  return { datos, entrada, prohibidos };
}

/** Contratos de urgencia firmados en la ventana que termina en `hasta` (fuente.ts los suma en ClickHouse). */
export type PanoramaSecop = {
  hasta: string; dias: number; contratos: number; total: number; entidades: number; departamentos: number;
  por_rubro: { rubro: string; valor: number; n: number }[];
};

export function datosDePanorama(p: PanoramaSecop): { datos: Datos; entrada: EntradaClaude } {
  if (!p.contratos || !(p.total > 0)) throw new Error(`sin contratos de urgencia con valor en los ${p.dias} días hasta ${p.hasta}: no hay panorama`);
  const top = [...p.por_rubro].sort((a, b) => b.valor - a.valor).slice(0, 3);
  const nombre = (r: string) => (r === "OTRO" ? "Otros (gestión, servicios…)" : nombrePropio(RUBRO_CLARO[r] ?? r));
  return {
    datos: {
      tipo: "PANORAMA", emergencia_id: PILDORA_SECOP.emergencia, regla: "", nombre_regla: "Urgencia manifiesta", rubro: top[0]?.rubro ?? "",
      cifra: cop(p.total), etiqueta_cifra: `en contratos de urgencia firmados en los últimos ${enPalabras(p.dias)} días`,
      lineas: [{ texto: "Contratos firmados", cifra: String(p.contratos) }, ...top.map((r) => ({ texto: nombre(r.rubro), cifra: cop(r.valor) }))],
      fecha: p.hasta, fuente: `/api/v1/emergencias/${PILDORA_SECOP.emergencia}/alertas`,
      filas: [["Fuente", "SECOP II"], ["Entidades", String(p.entidades)], ["Departamentos", String(p.departamentos)], ["Hasta", fechaLarga(p.hasta)]],
      nota: "La urgencia manifiesta permite contratar sin licitación: por eso cada contrato queda a la vista en SECOP.",
      pie_fuente: "SECOP II, datos abiertos (datos.gov.co)",
    },
    entrada: {
      tipo_hecho: "PANORAMA",
      que_paso: "Resumen de los contratos de urgencia manifiesta que entidades públicas de Colombia firmaron en los últimos días, según SECOP II.",
      nombre_regla: "Urgencia manifiesta",
      regla_explicada: "En una emergencia se puede contratar sin licitación, pero cada contrato tiene que publicarse en SECOP.",
      rubro: "", cifra_es: "monto", rubros_del_periodo: top.map((r) => RUBRO_CLARO[r.rubro] ?? "otros gastos"),
    },
  };
}
