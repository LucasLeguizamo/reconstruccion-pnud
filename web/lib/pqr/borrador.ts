// Borrador de una PQR (petición, queja o denuncia) a la Contraloría desde una anomalía del libro (ADR 0012,
// PARAMETROS §22). Puro y determinístico: mismos hechos → mismo texto, sin LLM, sin red, sin ClickHouse.
// Probado en test/pqr.test.ts. El sistema solo redacta: nunca radica. Una persona con rol SUPERVISOR firma y otra
// persona lo radica en el canal oficial (pqr_canal_url) y registra el radicado.
//
// PII (Ley 1581): el borrador no lleva nombres, documentos ni datos de contacto de personas. Las personas del libro
// no aparecen (ni por id): el objeto de la PQR es el hecho, no quién lo registró. El proveedor va por NIT y razón
// social (persona jurídica, ya pública en RUES y SECOP; ADR 0003). La identificación del peticionario
// (Ley 1755, art. 16, num. 2) la completa quien radica, en el formulario oficial: el sistema no la guarda.

export const NIVELES = ["INFO", "ALERTA", "BLOQUEA"] as const;
export type Nivel = (typeof NIVELES)[number];

// Parámetros de la PQR (PARAMETROS §22), leídos de parametros_vigentes de la emergencia.
export type PrmPqr = { nivel_minimo: string; reglas_excluidas: string[]; destinatario: string; canal: string };

export const prmPqr = (txt: Map<string, string>): PrmPqr => ({
  nivel_minimo: txt.get("pqr_nivel_minimo") ?? "",
  reglas_excluidas: (txt.get("pqr_reglas_excluidas") ?? "").split(",").map((r) => r.trim()).filter(Boolean),
  destinatario: txt.get("pqr_destinatario") ?? "",
  canal: txt.get("pqr_canal_url") ?? "",
});

// Motivo por el que una anomalía no se puede reportar, o null si es elegible. Un RECHAZO cuenta como BLOQUEA.
export function noElegible(a: { regla: string; nivel: string }, p: PrmPqr): string | null {
  const min = NIVELES.indexOf(p.nivel_minimo as Nivel);
  if (min < 0) return `pqr_nivel_minimo «${p.nivel_minimo}» no es un nivel válido (${NIVELES.join(", ")}): revisar PARAMETROS §22`;
  if (!p.destinatario || !p.canal) return "faltan pqr_destinatario o pqr_canal_url en los parámetros (PARAMETROS §22)";
  if (p.reglas_excluidas.includes(a.regla))
    return `la regla ${a.regla} es control interno (pqr_reglas_excluidas = ${p.reglas_excluidas.join(",")}): no se reporta a la Contraloría`;
  const n = NIVELES.indexOf(a.nivel as Nivel);
  if (n < min) return `nivel ${a.nivel || "desconocido"} por debajo de pqr_nivel_minimo = ${p.nivel_minimo}`;
  return null;
}

// Qué parámetros explican cada regla: el borrador cita su valor vigente a la fecha del hecho. Solo nombres de clave;
// los números salen de parametros_vigentes (regla 1 de AGENTS.md).
export const CLAVES_REGLA: Record<string, string[]> = {
  CUPO: ["umbral_bloqueo"],
  MONTO_MAX: ["monto_max_temprano", "monto_max_tardio", "dias_inscripcion_temprana"],
  PROVEEDOR: ["score_alerta_min", "score_no_validado_min"],
  FIRMAS: ["aprobaciones_critico", "aprobaciones_reserva", "aprobaciones_proveedor_alerta", "aprobaciones_adicion"],
  ACTOR: ["adicion_monto_segunda_firma"],
  SOBREGIRO: ["aprobaciones_sobregiro"],
  D4: ["dup_tolerancia_total", "dup_ventana_dias", "dup_similitud_items"],
  D5: ["fracc_ventana_dias", "fracc_min_facturas", "fracc_umbral_cop", "aprobaciones_fraccionamiento"],
  D6: ["d6_ventana_dias", "d6_tolerancia_necesidad"],
  SOBREPRECIO: ["sobreprecio_alerta", "sobreprecio_bloqueo"],
  CANTIDAD: ["tolerancia_cantidad"],
  S1: ["s1_dias", "s1_puntos"], S2: ["s2_puntos"], S3: ["s3_puntos"], S4: ["s4_multiplo", "s4_puntos"], S5: ["s5_puntos"],
  S6: ["s6_concentracion", "s6_puntos"], S7: ["s7_puntos"], S8: ["s8_puntos"],
};

// Fundamento legal. Todo está verificado en NORMATIVA.md (§1, §2, §3.5 y §8, con fuente oficial); nada se cita de memoria.
export const BASE_COMUN = [
  "Constitución Política, art. 23 (derecho de petición) y art. 267 (la Contraloría General de la República ejerce la vigilancia y el control fiscal de quienes manejan fondos o bienes públicos).",
  "Ley 1755 de 2015, art. 13 (las quejas y denuncias son modalidades del derecho de petición) y art. 16 (contenido mínimo de la petición).",
  "Ley 80 de 1993, art. 43 (los contratos de urgencia manifiesta se envían al órgano de control fiscal).",
  "Resolución CGR 0075 de 2026 (plan especial de vigilancia de los recursos del sismo del 10 de agosto de 2026).",
];
export const BASE_REGLA: Record<string, string> = {
  D1: "DIAN, Resolución 000165 de 2023, arts. 1.8 y 30: el CUFE identifica de manera inequívoca cada factura electrónica; un CUFE repetido es la misma factura.",
  D6: "Decreto Legislativo 1422 de 2026, art. 7: las fuentes pueden concurrir sin doble financiación de un mismo componente.",
  CANTIDAD: "Ley 1474 de 2011, arts. 83 y 84: supervisión de la ejecución y falta por certificar como recibido lo no ejecutado.",
  CONSTANCIA: "Ley 1474 de 2011, arts. 83 y 84: supervisión de la ejecución y falta por certificar como recibido lo no ejecutado.",
};

export type Evidencia = { id: string; ts: string; tipo: string; regla: string; monto: number };
export type ParametroCitado = { clave: string; valor: string; unidad: string; version: number; origen: string };

export type Hechos = {
  pqr_id: string;
  base_url: string; // origen de la app (https://…), para los enlaces a la API pública
  emergencia: { id: string; nombre: string; declaratoria: string };
  origen: "ALERTA" | "RECHAZO";
  origen_id: string;
  regla: string;
  nombre_regla: string;
  nivel: string;
  ts: string; // instante del hecho, UTC «AAAA-MM-DD hh:mm:ss[.mmm]»
  descripcion: string; // detalle de la alerta o motivo del rechazo (texto del sistema, con el número)
  valor: number | null; // número observado (alerta)
  umbral: number | null;
  unidad: string;
  tipo_intentado: string; // RECHAZO: qué movimiento se detuvo
  monto: number; // COP del movimiento o de la factura
  rubro: string;
  asignacion_id: string;
  factura_id: string;
  factura_numero: string;
  proveedor: { nit: string; razon_social: string } | null;
  parametros: ParametroCitado[];
  eventos: Evidencia[];
  destinatario: string;
  canal: string;
  preparada: string; // fecha de preparación AAAA-MM-DD
  prensa?: { fecha: string; noticias: { titulo: string; url: string; medio: string; fecha: string; relacion: string }[] }; // vigía (§27)
};

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");
const fechaHora = (ts: string) => `${ts.slice(0, 10)} ${ts.slice(11, 19)} UTC`;
const num = (n: number) => String(Number(n));

export function asunto(h: Hechos): string {
  const prov = h.proveedor ? ` · proveedor NIT ${h.proveedor.nit}` : "";
  return `Denuncia: ${h.regla} (${h.nombre_regla || h.regla}) en «${h.emergencia.nombre}»${prov}`;
}

// El borrador completo, en el orden del art. 16 de la Ley 1755 de 2015.
export function redactar(h: Hechos): string {
  const api = h.base_url.replace(/\/$/, "");
  const lineas: string[] = [];
  const L = (s = "") => lineas.push(s);
  L(`Señores ${h.destinatario}`);
  L(`Asunto: ${asunto(h)}`);
  L(`Referencia interna: PQR ${h.pqr_id} · fecha de preparación ${h.preparada}`);
  L();
  L("1. Peticionario");
  L("Lo identifica quien radica, en el formulario del canal oficial (Ley 1755 de 2015, art. 16, num. 2). Este borrador no incluye datos personales.");
  L();
  L("2. Objeto");
  L(`Poner en conocimiento de la ${h.destinatario} un hecho registrado por el control previo del gasto de la emergencia «${h.emergencia.nombre}» ` +
    `(declaratoria ${h.emergencia.declaratoria.slice(0, 10)}), para que evalúe si hay mérito para actuar dentro de su competencia de control fiscal. ` +
    "El hecho no prueba por sí solo una irregularidad: es la razón para revisar, con el número a la vista.");
  L();
  L("3. Hechos");
  const que = h.origen === "RECHAZO"
    ? `El ${fechaHora(h.ts)} la compuerta del libro rechazó un movimiento de tipo ${h.tipo_intentado || "desconocido"}${h.monto ? ` por ${cop(h.monto)}` : ""}.`
    : `El ${fechaHora(h.ts)} el sistema registró una alerta de nivel ${h.nivel}.`;
  L(`3.1. ${que}`);
  L(`3.2. Regla: ${h.regla} (${h.nombre_regla || "sin nombre"}). ${h.descripcion}`.trim());
  if (h.valor !== null && h.umbral !== null)
    L(`3.3. Número observado: ${num(h.valor)}${h.unidad ? ` ${h.unidad}` : ""}; umbral de la regla: ${num(h.umbral)}${h.unidad ? ` ${h.unidad}` : ""}.`);
  const ctx = [
    h.rubro && h.rubro !== "GLOBAL" ? `rubro ${h.rubro}` : "",
    h.asignacion_id ? `asignación ${h.asignacion_id}` : "",
    h.factura_id ? `factura ${h.factura_numero || h.factura_id} (id ${h.factura_id})` : "",
    h.proveedor ? `proveedor NIT ${h.proveedor.nit}, ${h.proveedor.razon_social}` : "",
    h.monto && h.origen === "ALERTA" ? `monto ${cop(h.monto)}` : "",
  ].filter(Boolean);
  if (ctx.length) L(`3.4. Contexto: ${ctx.join("; ")}.`);
  if (h.parametros.length) {
    L(`3.5. Parámetros vigentes de la regla a la fecha del hecho (parametros_vigentes):`);
    for (const p of h.parametros) L(`     - ${p.clave} = ${p.valor}${p.unidad ? ` ${p.unidad}` : ""} (versión ${p.version}, ${p.origen})`);
  }
  if (h.prensa?.noticias.length)
    L(`3.6. Medios de comunicación publicaron ${h.prensa.noticias.length} noticia(s) relacionadas con el hecho o con el proveedor (ver anexos). ` +
      "Son publicaciones de terceros: se citan como contexto, no como prueba del hecho.");
  L();
  L("4. Fundamentos");
  for (const b of [...BASE_COMUN, ...(BASE_REGLA[h.regla] ? [BASE_REGLA[h.regla]] : [])]) L(`- ${b}`);
  L();
  L("5. Pruebas y anexos (consulta pública, sin login, solo lectura)");
  L(`- Registro de esta PQR: ${api}/api/v1/pqr?id=${encodeURIComponent(h.pqr_id)}`);
  L(h.origen === "RECHAZO"
    ? `- Libro de la emergencia (rechazos): ${api}/api/v1/emergencias/${encodeURIComponent(h.emergencia.id)}/libro?tipo=RECHAZO`
    : `- Alertas de la emergencia (regla ${h.regla}): ${api}/api/v1/emergencias/${encodeURIComponent(h.emergencia.id)}/alertas?regla=${encodeURIComponent(h.regla)}`);
  L(`- ${h.origen === "RECHAZO" ? "Evento de origen" : "Alerta de origen"}: ${h.origen_id}`);
  if (h.eventos.length) {
    L("- Eventos del libro citados como evidencia (append-only; id · instante · tipo · regla · monto):");
    for (const e of h.eventos) L(`     ${e.id} · ${fechaHora(e.ts)} · ${e.tipo}${e.regla ? ` · ${e.regla}` : ""}${e.monto ? ` · ${cop(e.monto)}` : ""}`);
  }
  if (h.prensa?.noticias.length) {
    L(`- Noticias encontradas por la búsqueda de prensa del ${h.prensa.fecha} (medio · fecha · título · enlace):`);
    for (const n of h.prensa.noticias) L(`     ${n.medio || "medio sin nombre"} · ${n.fecha || "sin fecha"} · ${n.titulo} · ${n.url}`);
  }
  L();
  L("6. Radicación");
  L(`Este borrador lo generó el sistema con los datos del libro; el sistema no lo radicó. Se radica en el canal oficial: ${h.canal}`);
  L("Firma de revisión (SUPERVISOR): ver estado FIRMADA del registro público de esta PQR.");
  return lineas.join("\n");
}

// Rastros de PII en un texto: email, celular colombiano, documento de identidad. Vacío = limpio.
// El servicio no guarda un borrador que no pase esta revisión (regla PII).
export function rastrosPii(texto: string): string[] {
  const out: string[] = [];
  if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(texto)) out.push("un correo electrónico");
  if (/(?<!\d)(\+?57\s?)?3\d{2}[\s-]?\d{3}[\s-]?\d{4}(?!\d)/.test(texto)) out.push("un número de celular");
  if (/\b(c\.?\s?c\.?|c[ée]dula|documento de identidad|pasaporte)\s*(n[o°º.]*\s*)?:?\s*\d/i.test(texto)) out.push("un documento de identidad");
  if (/scrypt\$/.test(texto)) out.push("un hash de PIN");
  return out;
}
