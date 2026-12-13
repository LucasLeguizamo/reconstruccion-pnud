// Único lugar donde se decide qué columnas salen por la API pública (Ley 1581, docs/SCHEMA.md «Datos personales»).
// ALLOWLIST por recurso: una columna nueva en una consulta no sale hasta que alguien la agrega aquí a propósito.
// test/publico.test.ts falla si una de estas listas contiene una columna de PII_PROHIBIDA.

export const SALIDA = {
  emergencias: ["id", "nombre", "declaratoria_ts", "moneda", "total_vigente", "eventos_libro", "alertas_abiertas"],
  cuadre: ["as_of", "rubro", "nombre", "peso_pct", "total_vigente", "tope", "comprometido", "causado", "pagado",
    "disponible", "sobregiro", "uso_pct", "estado"],
  libro: ["id", "ts", "tipo", "rubro", "monto", "usuario", "actor_id", "motivo", "regla", "tipo_intentado",
    "proveedor_nit", "asignacion_id", "factura_id", "municipio_dane", "item_catalogo", "cantidad", "pesos",
    "aprobaciones", "id_secop"],
  alertas: ["id", "origen", "regla", "nombre_regla", "nivel", "entidad_tipo", "entidad_id", "valor", "umbral", "unidad",
    "detalle", "explicacion", "estado", "fuente_simulada", "ts", "linea", "original_id", "vinculado_con", "fuente_ref",
    "referencia", "referencia_ajustada", "z_robusto", "puntos"],
  parametros: ["clave", "valor_num", "valor_txt", "unidad", "version", "vigente_desde", "origen"],
  parametros_historial: ["emergencia_id", "clave", "valor_num", "valor_txt", "unidad", "version", "vigente_desde", "ts",
    "usuario", "motivo", "fuente"],
  proveedores: ["nit", "razon_social", "estado", "score", "score_total", "decision_calculada", "fecha_matricula", "ciiu",
    "municipio_dane", "estado_rues", "ultimo_anio_renovado", "fecha_inscripcion", "inscripcion_tardia", "senales"],
  senales: ["senal", "disparada", "puntos", "valor", "umbral", "fuente", "croma_endpoint", "as_of", "fuente_simulada", "detalle"],
  auditoria: ["ts", "origen", "tipo", "rubro", "monto", "usuario", "actor_id", "motivo", "regla", "ref",
    "total_vigente_despues", "detalle"],
  integridad: ["invariante", "chequeo", "entidad", "valor", "esperado", "ok"],
  // Píldoras APROBADAS (ADR 0004). `datos` = cifras que pintó la plantilla; personas = rol + id.
  pildoras: ["id", "emergencia_id", "aprobada_ts", "origen", "evento_id", "fecha_resumen", "titular", "frase", "regla_en_claro",
    "datos", "modelo", "mp4", "aprobada_por", "generada_por"],
  // Score de auditoría de contratos SECOP (ADR 0010). Persona natural efectiva (ADR 0024): nit_proveedor vacío, proveedor
  // «Persona natural» y su documento fuera de desglose.condicion; lo resuelve v_score_contrato.
  score_contrato: ["id_contrato", "url", "entidad", "departamento", "nit_proveedor", "proveedor", "tipo_de_contrato", "rubro_sugerido",
    "fecha_firma", "valor", "periodo", "crisis_estado", "regimen", "score", "nivel", "score_ordinario", "nivel_ordinario",
    "puntos_brutos", "n_hallazgos", "reglas", "desglose", "cobertura_contratista"],
  corrida_auditoria: ["corrida_id", "ts", "contratos", "hallazgos", "version_parametros", "creditos_croma"],
  // A19 priorizada por System One (evaluaciones_semanticas, caso vinculacion). Sin contratista: el juicio es sobre el objeto.
  a19_corrida: ["corrida_id", "ts", "version_preguntas", "proveedor", "modelo", "contratos"],
  a19_resumen: ["prioridad", "regla", "contratos", "objetos", "valor"],
  a19_priorizada: ["id_contrato", "url", "entidad", "departamento", "fecha_firma", "valor", "objeto", "eleccion", "probabilidad",
    "probabilidades", "prioridad", "regla", "motivo", "efecto_operativo"],
  embudo_auditoria: ["etapa", "contratos"],
  // Qué cambió entre la última corrida y la anterior (v_auditoria_delta, ADR 0022). Igual que score_contrato (ADR 0024), también en CONTRATISTA_AUDITADO.
  delta_auditoria: ["tipo", "id_contrato", "regla", "nit_proveedor", "proveedor", "entidad", "periodo", "valor", "nivel_anterior", "nivel_actual",
    "score_anterior", "score_actual", "puntos", "critico_nuevo", "condicion"],
  delta_resumen: ["corrida_actual", "ts_actual", "corrida_anterior", "ts_anterior", "hay_anterior", "entran_medio_o_mas", "salen_medio_o_mas",
    "cambios_nivel", "criticos_nuevos", "hallazgos_nuevos", "hallazgos_desaparecidos", "contratistas_auditados", "contratistas_sin_auditar",
    "valor_sin_auditar"],
  // S10 historial en la compuerta (db/queries/45, ADR 0026): conteos y ejemplos «historial: <contrato> <nivel> <score> (reglas)»,
  // sin NIT, cédula ni nombre (ADR 0024).
  // Destilado de la última corrida (v_auditoria_destilado) y cobertura por tipo de irregularidad (v_cobertura_irregularidad,
  // v_cobertura_regla): solo conteos y sumas en COP, nunca un contratista (AUDITORIA_CRISIS §9).
  destilado_auditoria: ["orden", "clave", "etapa", "grupo", "contratos", "valor_cop", "contratos_crisis", "valor_crisis_cop", "contratos_pre",
    "valor_pre_cop", "corrida_id"],
  cobertura_tipo: ["orden", "codigo", "nombre", "reglas", "fuente", "estado", "motivo", "mide_contratos", "contratos", "con_puntos", "valor_cop",
    "universo", "tasa_pct", "corrida_id"],
  cobertura_regla: ["regla", "grano", "aplicacion", "hallazgos", "universo", "tasa_pct", "con_puntos", "evidencia_vencida", "fuente_conteo"],
  // ADR 0033: reglas_firma (A32) y los contratistas que piden firma solo por regla, con contrato, regla y valor; sin documento.
  gate_historial: ["nivel_min", "corte", "reglas_firma", "corrida_id", "contratistas_crisis", "contratistas_s10", "contratistas_s10_nivel",
    "contratistas_s10_regla", "personas_naturales_s10", "contratos_s10", "ejemplos", "ejemplos_regla"],
  reglas_auditoria: ["regla", "nombre_regla", "base_legal", "tipo_regla", "aplicacion", "severidad", "contratos", "con_puntos", "exceptuados",
    "puntos_max", "evaluados", "universo"],
  pildora_datos: ["tipo", "regla", "nombre_regla", "rubro", "cifra", "etiqueta_cifra", "lineas", "fecha", "fuente", "hook"],
  // PQR a la Contraloría FIRMADAS o RADICADAS (ADR 0012). El texto se arma sin PII; personas = rol + id.
  // Sin `causantes` ni `motivo`: quién originó la anomalía no es el objeto de la lectura pública.
  pqr: ["id", "emergencia_id", "estado", "origen", "origen_id", "regla", "nivel", "asunto", "texto", "destinatario", "canal",
    "eventos_ids", "preparada_ts", "firmada_ts", "firmada_por", "radicado", "radicado_fecha", "ts"],
} as const satisfies Record<string, readonly string[]>;

export type Recurso = keyof typeof SALIDA;

// Columnas que nunca salen, en ningún recurso (docs/SCHEMA.md, tabla PII; más secretos y enlaces a soportes).
// `nombre` solo se permite donde nombra una emergencia, un rubro o un tipo de irregularidad (NOMBRE_PERMITIDO), nunca a una persona.
export const PII_PROHIBIDA = [
  "documento", "tipo_documento", "telefono", "email", "correo", "direccion", "domicilio",
  "representante_legal", "rep_legal", "rep_legal_pii_id", "contacto_pii_id", "recibido_por_pii_id", "persona_id",
  "pin_hash", "vinculos", "hash", "soporte_url", "evidencia_url", "archivo_url", "evidencia", "relacion",
  "otorgado_por", "resuelta_por", "proveedor_id", "detalle_json",
  "request_json", "response_json", // croma_cache: copia cruda de la fuente, con PII (rep. legal, contacto, dirección)
] as const;
export const NOMBRE_PERMITIDO: readonly Recurso[] = ["emergencias", "cuadre", "cobertura_tipo"];

export function proyectar<R extends Recurso>(recurso: R, filas: Record<string, unknown>[]): Record<string, unknown>[] {
  const permitidas: readonly string[] = SALIDA[recurso];
  return filas.map((f) => Object.fromEntries(permitidas.filter((k) => k in f).map((k) => [k, f[k]])));
}

// Personas = rol + id («COORDINADOR coord1»), nunca su nombre. `roles` sale de roles_vigentes (solo usuario_id y rol).
export const persona = (id: string, roles: Map<string, string[]>) =>
  id ? [...(roles.get(id) ?? []), id].join(" ") : "";

// S5 compara hashes salados: el texto público dice qué tipo de dato comparte y con qué NIT, nunca el dato.
const TIPO_VINCULO: Record<string, string> = {
  direccion: "dirección", telefono: "teléfono", email: "email", representante: "representante legal",
  rep_legal: "representante legal", socio: "socio", socios: "socio",
};
export function textoS5(pares: { tipo: string; nits: string[] }[]): string {
  if (!pares.length) return "Sin vínculos compartidos con otros proveedores de la emergencia";
  return pares.map((p) => `comparte ${TIPO_VINCULO[p.tipo] ?? "un dato de contacto"} con proveedor NIT ${p.nits.join(", NIT ")}`).join("; ");
}

// Ley 1581 (ADR 0024): documento y nombre de una persona natural efectiva fuera de todo texto público (motivo del libro,
// detalle de alerta, S5). Los pares salen de v_pn_efectiva_documentos (la definición vive en SQL, pn_efectiva); aquí solo
// se reemplazan. «NIT 88229077 (NOMBRE)», «el proveedor 88229077», «NIT 88229077», «88229077» y «NOMBRE» quedan como «el contratista».
export const CONTRATISTA = "el contratista";
export type DocumentoPN = { documento: string; nombre: string };
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function ocultarPN(texto: string, pares: readonly DocumentoPN[]): string {
  let t = texto;
  for (const { documento, nombre } of pares) {
    if (!documento || !t) continue;
    const doc = `(?<![\\w-])${escapar(documento)}(?![\\w-])`;
    if (nombre) t = t.replace(new RegExp(`NIT ${doc} \\(${escapar(nombre)}\\)`, "gi"), CONTRATISTA);
    t = t.replace(new RegExp(`(?:(?:el )?proveedor (?:NIT )?|NIT )${doc}`, "gi"), CONTRATISTA).replace(new RegExp(doc, "g"), CONTRATISTA);
    if (nombre.trim().length > 2) t = t.replace(new RegExp(escapar(nombre.trim()), "gi"), CONTRATISTA);
  }
  return t;
}
