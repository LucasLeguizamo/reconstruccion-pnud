// Guion de píldora vertical de 45 s (spec v2, ADR 0029; formato en PARAMETROS §25 «Configuración de la app»).
// Determinista: las cifras salen del hecho (libro o hallazgo confirmado) con su fuente, nunca de un modelo. Un texto
// redactado por IA puede reemplazar gancho y contexto, pero pasa por revisarEditorial() y por revisión humana.
// Estructura: gancho → contexto → qué detectó → respuesta (derecho de respuesta) → estado y llamado a la acción.

export type Cifra = { valor: string; etiqueta: string; fuente: string };
export type Hecho = {
  origen: "ALERTA_OBJETIVA" | "HALLAZGO_CONFIRMADO" | "BUEN_PROYECTO" | "REPORTE_SIN_VERIFICAR";
  rubro: string; rubro_nombre: string; que_detecto: string; regla: string; cifras: Cifra[];
  estado: string; // texto del estado actual («pago retenido», «bloqueada», «ejecutado al 100 %»)
  respuesta: { estado: "RESPONDIO" | "EN_PLAZO" | "NO_RESPONDIO"; texto?: string; de?: string };
  expediente_url: string; // QR al expediente público
};
export type Segmento = { desde_s: number; hasta_s: number; nombre: string; texto: string; cifras: Cifra[] };
export type Config = { duracion_s: number; cortes_s: [number, number, number, number] };

export const CONFIG_45: Config = { duracion_s: 45, cortes_s: [3, 15, 30, 38] }; // copia de PARAMETROS §25

// Lenguaje de hechos y presunción de inocencia: nada de calificativos penales ni menciones políticas.
const PROHIBIDAS = [/corrupt/i, /ladr[oó]n/i, /\brob(o|a|aron|ó)\b/i, /delincuen/i, /criminal/i, /estaf/i, /culpable/i,
  /\bpartido\b/i, /elecci[oó]n/i, /candidat/i, /\bvot(o|ar|en)\b/i, /campa[nñ]a pol[ií]tica/i];

export function revisarEditorial(textos: string[], cifras: Cifra[]): string[] {
  const p: string[] = [];
  for (const t of textos) for (const r of PROHIBIDAS) if (r.test(t)) p.push(`«${t}» usa lenguaje no permitido (${r.source}): hablar de hechos, presunción de inocencia, sin política`);
  for (const c of cifras) if (!c.fuente.trim()) p.push(`la cifra ${c.valor} (${c.etiqueta}) no dice su fuente`);
  // Todo número escrito en el texto tiene que estar en las cifras con fuente.
  const nums = (t: string) => (t.match(/(?<![A-Za-z0-9])\d[\d.,]*/g) ?? []).map((n) => n.replace(/[.,]+$/, ""));
  const permitidos = new Set(cifras.flatMap((c) => nums(c.valor)));
  for (const t of textos) for (const n of nums(t)) if (!permitidos.has(n)) p.push(`el número ${n} en «${t}» no viene de una cifra con fuente`);
  return p;
}

export function guion(h: Hecho, cfg: Config = CONFIG_45): { ok: true; segmentos: Segmento[] } | { ok: false; problemas: string[] } {
  if (h.origen === "REPORTE_SIN_VERIFICAR")
    return { ok: false, problemas: ["solo se cuentan hallazgos confirmados o alertas objetivas: un reporte sin verificar no es insumo"] };
  const [a, b, c, d] = cfg.cortes_s;
  const bueno = h.origen === "BUEN_PROYECTO";
  const respuesta = h.respuesta.estado === "RESPONDIO"
    ? `${h.respuesta.de ?? "La entidad"} respondió: «${h.respuesta.texto ?? ""}»`
    : h.respuesta.estado === "NO_RESPONDIO" ? `Le pedimos su versión a ${h.respuesta.de ?? "la entidad responsable"}: no respondió en el plazo.`
    : `${h.respuesta.de ?? "La entidad responsable"} todavía está en plazo para responder.`;
  const segmentos: Segmento[] = [
    { desde_s: 0, hasta_s: a, nombre: "gancho", cifras: [],
      texto: bueno ? `Así se ejecutó el rubro ${h.rubro_nombre}.` : `El sistema detuvo algo en ${h.rubro_nombre} antes del pago.` },
    { desde_s: a, hasta_s: b, nombre: "contexto", cifras: h.cifras.slice(0, 1),
      texto: `Cada peso de la emergencia pasa por reglas públicas antes de girarse. Rubro ${h.rubro} · ${h.rubro_nombre}.` },
    { desde_s: b, hasta_s: c, nombre: "que_detecto", cifras: h.cifras, texto: `${h.que_detecto} (regla ${h.regla}). Es una anomalía detectada, no una acusación.` },
    { desde_s: c, hasta_s: d, nombre: "respuesta", cifras: [], texto: respuesta },
    { desde_s: d, hasta_s: cfg.duracion_s, nombre: "estado", cifras: [],
      texto: `Estado: ${h.estado}. Mira el expediente y las cifras en el código QR.` },
  ];
  const problemas = revisarEditorial(segmentos.map((s) => s.texto).filter((t) => t !== respuesta), h.cifras);
  if (!h.expediente_url) problemas.push("falta el enlace al expediente para el QR");
  return problemas.length ? { ok: false, problemas } : { ok: true, segmentos };
}
