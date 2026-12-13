// Compuerta de cupo: evaluar(estado, solicitud) -> decisión + eventos a registrar. Función pura (SPEC §2):
// no lee ni escribe nada; la serialización y la persistencia están en libro.ts. Montos en COP enteros, pesos en ppm.
// Todos los umbrales llegan en `estado.prm` desde la tabla `parametros` (PARAMETROS.md), ninguno vive aquí.
import { conflictoFunciones } from "./permisos.ts";
import { reglasFirma } from "./parametros.ts";
export { reglasFirma };

export const PPM = 1_000_000;

export type Prm = {
  umbral_alerta: number; umbral_critico: number; umbral_bloqueo: number;
  aprobaciones_critico: number; aprobaciones_reserva: number; aprobaciones_proveedor_alerta: number;
  aprobaciones_sobregiro: number; reserva_absorbe_reducciones_primero: number;
  monto_max_temprano: number; monto_max_tardio: number; dias_inscripcion_temprana: number;
  sobreprecio_alerta: number; sobreprecio_bloqueo: number; tolerancia_cantidad: number;
  // Adición (PARAMETROS §8): por encima de adicion_monto_segunda_firma exige aprobaciones_adicion firmas.
  adicion_monto_segunda_firma: number; aprobaciones_adicion: number;
  // D4 casi duplicado y D5 fraccionamiento (PARAMETROS §3), decididos en la compuerta.
  // D4 compara por ítem agregado (Σ cantidad y precio medio por factura) con tolerancia en cantidad y precio (ADR 0008).
  dup_tolerancia_total: number; dup_ventana_dias: number; dup_similitud_items: number;
  dup_tolerancia_cantidad: number; dup_tolerancia_precio: number;
  fracc_ventana_dias: number; aprobaciones_fraccionamiento: number;
  // Resolver una alerta que retiene un pago (ADR 0007).
  aprobaciones_resolver_alerta: number;
  // S9 capacidad (PARAMETROS §5, ADR 0014): mismas claves que A17/A27 de la auditoría (§21), para no duplicar números.
  // Lo asignado al proveedor en la emergencia (con esta asignación) > multiplo × patrimonio en RUES → segunda firma.
  aud_capacidad_multiplo: number; aud_capacidad_multiplo_grave: number; aud_puntos_A17: number; aud_puntos_A27: number;
  // S10 historial (PARAMETROS §5, ADR 0026): nivel de auditoría (v_score_contrato) desde el que un contrato del
  // proveedor en SECOP pide segunda firma al asignarle. Texto: MEDIO, ALTO o CRITICO.
  gate_historial_nivel_min: string;
  // Señales del proveedor que dependen de la asignación (PARAMETROS §5): S2, S4 y S6 suman al score de la validación.
  s2_puntos: number; s4_puntos: number; s6_puntos: number; s4_multiplo: number; s6_concentracion: number;
  score_alerta_min: number; score_no_validado_min: number;
  // Reglas de auditoría que piden la segunda firma de S10 sin importar el nivel del contrato (PARAMETROS §5, ADR 0033):
  // texto con códigos separados por coma (semilla: «A32»). Vacío = ninguna; S10 queda solo por nivel.
  gate_historial_reglas_firma: string;
  rubro_reserva: string;
};

// Quien compromete recursos (tabla `actores`). `aportado` = Σ ADICION − Σ REDUCCION del libro con su actor_id.
// Solo un actor VERIFICADO suma al total, y nunca más que su compromiso (PARAMETROS §8).
export type Actor = { id: string; estado: "ANUNCIADO" | "VERIFICADO" | "RETIRADO"; compromiso_monto: number; aportado: number };

export type Proveedor = {
  nit: string;
  estado: "PENDIENTE" | "VALIDADO" | "VALIDADO_CON_ALERTA" | "NO_VALIDADO";
  fecha_inscripcion: string; // YYYY-MM-DD
  // Patrimonio del último estado financiero en RUES (croma_cache, rues/entity-by-nit). Lo pone libro.ts; null o
  // ausente = sin dato: S9 no dispara y queda «sin dato» (no se inventa).
  patrimonio?: Patrimonio | null;
  // Contratos del proveedor en el histórico de SECOP con su score de auditoría (v_score_contrato, última corrida). Lo
  // pone libro.ts cruzando por NIT (con y sin dígito de verificación) o por el hash PN- de la persona natural. Ausente =
  // no se leyó: S10 queda «sin dato» y no dispara.
  historial?: Historial;
  // Para S2, S4 y S6 (libro.ts los lee de proveedores, ciiu_rubro y proveedor_historial). Sin dato: «no evaluada».
  score?: number; ciiu?: string;
  rubros_ciiu?: string[]; // rubros afines a la división CIIU del proveedor
  rubros_mapeados?: string[]; // todos los rubros que tienen tabla CIIU → rubro (S2 solo se evalúa en esos)
  mayor_previo?: number | null; // mayor contrato público previo (SECOP I/II)
};

// Niveles de v_score_contrato de menor a mayor (ADR 0010). Es el orden del nivel, no un umbral: los cortes en puntos
// son aud_nivel_*_min (PARAMETROS §21) y viajan en `cortes`.
export const NIVELES_AUDITORIA = ["SIN_HALLAZGOS", "BAJO", "MEDIO", "ALTO", "CRITICO"] as const;
export type NivelAuditoria = (typeof NIVELES_AUDITORIA)[number];
export const rangoNivel = (n: string) => NIVELES_AUDITORIA.indexOf(n as NivelAuditoria);
// `valor`: valor del contrato en SECOP (COP enteros; público, no es dato personal). Ausente = no se leyó.
export type ContratoHistorial = { id_contrato: string; nivel: NivelAuditoria; score: number; reglas: string[]; periodo: string; valor?: number };
// `contratos`: todos los del proveedor en v_score_contrato. `marcados`: los de nivel MEDIO o más y los que tienen una
// regla de gate_historial_reglas_firma (ADR 0033), del mayor score al menor. `persona_natural`: el cruce fue por el hash PN- o por la cédula (ADR 0024): ningún texto lleva documento ni nombre.
export type Historial = {
  contratos: number; marcados: ContratoHistorial[]; persona_natural: boolean; corrida_id: string;
  cortes: Partial<Record<NivelAuditoria, number>>; // aud_nivel_*_min vigentes de la auditoría, para decir el número
};

// `anio_renovacion` es el año que trae RUES: el de la renovación, que reporta el año fiscal anterior.
export type Patrimonio = { valor: number; anio_renovacion: number; as_of: string | null };

// Señal S9 «capacidad» de una asignación (PARAMETROS §5). Va a proveedor_senales con evaluacion_id = id del pedido.
export type SenalCapacidad = {
  codigo: "S9"; nit: string; evaluada: boolean; disparada: boolean; nivel: "" | "ALERTA" | "ALTA"; puntos: number;
  acumulado: number; razon: number; umbral: number; valor: string; umbral_txt: string; as_of: string | null; detalle: string;
};

// Señal S10 «historial» de una asignación (PARAMETROS §5, ADR 0026). Va a proveedor_senales con evaluacion_id = id
// del pedido, con 0 puntos: no se suma al score de validación (como S9) y solo pide la segunda firma.
export type SenalHistorial = {
  codigo: "S10"; nit: string; evaluada: boolean; disparada: boolean; puntos: 0; nivel: NivelAuditoria | ""; score: number;
  id_contrato: string; reglas: string[]; contratos: number; sobre_umbral: number; umbral: string; corte: number | null;
  // ADR 0033: reglas de gate_historial_reglas_firma vigentes, las que encontró en el historial y cuántos contratos las tienen.
  reglas_firma: string[]; reglas_halladas: string[]; por_regla: number;
  valor: string; umbral_txt: string; as_of: null; persona_natural: boolean; resumen: string; detalle: string;
};

// Una asignación y lo que ya colgó de ella. `monto` es lo asignado menos lo liberado. `fecha` (YYYY-MM-DD) del evento
// ASIGNACION: la ventana de fraccionamiento (D5) se mide con ella.
export type Asignacion = { rubro: string; proveedor_nit: string; monto: number; facturado: number; causado: number; pagado: number; fecha: string };

// Factura ACEPTADA (con evento FACTURA en el libro). Las rechazadas no cuentan para D1–D3 ni para el cupo.
// `fecha` = emisión y `items` = firma de cada línea (ítem|cantidad|precio), para D4; `cargada_por` = usuario del evento
// FACTURA (no firma la resolución de sus alertas).
export type Factura = {
  asignacion_id: string; nit: string; numero: string; cufe: string; sha256: string; total: number;
  causado: number; pagado: number; receptores: string[]; // usuarios que registraron su RECIBIDO
  fecha: string; items: string[]; cargada_por: string;
};

// Línea de factura. `en_catalogo`, `nombre`, `techo` y `techo_fuente` los pone libro.ts desde catalogo_items (precio
// techo vigente, PARAMETROS §4 referencia 3); nunca vienen del formulario. Sin `en_catalogo: true` la línea se trata
// como fuera del catálogo (falla cerrado).
export type Linea = { linea: number; item: string; cantidad: number; precio_unitario: number; en_catalogo?: boolean; nombre?: string; techo?: number | null; techo_fuente?: string;
  // Referencia 2 de PARAMETROS §4: mediana de precios públicos del ítem (TVEC / SECOP) en ventana_referencia_meses. Solo alerta.
  mercado?: { mediana: number; n: number; fuente: string } | null };

// Alerta ya guardada (última versión en `alertas`), tal como la lee libro.ts dentro del turno de la cola.
export type AlertaGuardada = {
  id: string; regla: string; nivel: "INFO" | "ALERTA" | "BLOQUEA"; estado: "ABIERTA" | "RESUELTA" | "DESCARTADA";
  entidad_tipo: string; entidad_id: string; valor: number; umbral: number; unidad: string; detalle: string; evidencia: string;
};

export type Estado = {
  emergencia_id: string;
  declaratoria: string; // YYYY-MM-DD
  hoy: string; // YYYY-MM-DD: lo fija libro.ts al leer (la función sigue pura)
  total: number; // total vigente = Σ ADICION − Σ REDUCCION
  pesos: Record<string, number>; // vigentes: última REPROGRAMACION, ppm
  // Pesos base (PARAMETROS §2): la distribución que decidieron personas. Recortes y adiciones mueven los vigentes,
  // no los base; las adiciones reparten por los base, así la reserva consumida por un recorte se recupera.
  pesos_base: Record<string, number>;
  comprometido: Record<string, number>; // Σ ASIGNACION − Σ LIBERACION por rubro
  // Sobregiro aceptado con justificación y firmas: monto aceptado, si la última marca SOBREGIRO del rubro es la aceptación.
  sobregiro_aceptado: Record<string, number>;
  asignaciones: Record<string, Asignacion>;
  facturas: Record<string, Factura>;
  actores: Record<string, Actor>;
  // Usuarios con rol APROBADOR vigente en la emergencia (roles_vigentes, emergencia o '*'): solo ellos firman (ADR 0008).
  aprobadores: string[];
  prm: Prm;
};

type Base = { id: string; usuario: string; motivo: string; actor_id?: string };
export type Solicitud =
  | (Base & { tipo: "ASIGNACION"; rubro: string; monto: number; proveedor?: Proveedor; proveedor_nit?: string; aprobaciones?: string[];
      municipio_dane?: string; item_catalogo?: string; cantidad?: number; id_secop?: string })
  | (Base & { tipo: "ADICION" | "REDUCCION"; monto: number; aprobaciones?: string[] })
  // Salida 1 del sobregiro: pesos nuevos completos (Σ = 100 %). `marcar_sobregiro` = rubros que se aceptan por debajo
  // de lo comprometido a sabiendas (quedan SOBREGIRADO en la cola); sin marca, eso se rechaza.
  // `pesos_previos`: los vigentes sobre los que se armó el pedido; si cambiaron antes del turno en la cola, se rechaza.
  // `rubros_nuevos`: rubros que entran a la distribución con esta reprogramación (comprometido 0). Sin declararlos, un
  // rubro que no estaba se rechaza: así nadie abre cupo en un rubro por un error de tipeo.
  | (Base & { tipo: "REPROGRAMACION"; pesos: Record<string, number>; aprobaciones?: string[]; marcar_sobregiro?: string[];
      pesos_previos?: Record<string, number>; rubros_nuevos?: string[] })
  // Salida 2: devolver al cupo saldo no ejecutado (no facturado) de una asignación.
  | (Base & { tipo: "LIBERACION"; asignacion_id: string; monto: number })
  // Salida 3: aceptar el sobregiro de un rubro con justificación (motivo) y segunda firma.
  | (Base & { tipo: "ACEPTAR_SOBREGIRO"; rubro: string; aprobaciones?: string[] })
  // Ciclo de pago (PARAMETROS §2–§6). FACTURA trae su cabecera y líneas; RECIBIDO y PAGO reciben las líneas (y PAGO
  // las alertas BLOQUEA abiertas de la factura) desde libro.ts, leídas dentro del turno de la cola.
  | (Base & { tipo: "FACTURA"; factura_id: string; asignacion_id: string; nit: string; numero: string; cufe: string; sha256?: string;
      fecha_emision: string; lineas: Linea[];
      // D1 entre emergencias: factura ya aceptada con el mismo CUFE en otra emergencia (libro.ts la busca en todo el libro).
      cufe_en_otra?: { emergencia_id: string; factura_id: string; numero: string } })
  | (Base & { tipo: "RECIBIDO"; factura_id: string; lugar: string; municipio_dane?: string; evidencia: string;
      cantidades: Record<number, number>; lineas?: Linea[] })
  // PAGO: libro.ts agrega las alertas BLOQUEA de la factura (cualquier estado) y el proveedor releído hoy.
  | (Base & { tipo: "PAGO"; factura_id: string; monto: number; lineas?: Linea[]; alertas?: AlertaGuardada[]; proveedor?: Proveedor })
  // Resolver una alerta que retiene un pago: nueva versión de la alerta (RESUELTA libera, DESCARTADA no) con
  // justificación (motivo) y firmas. `alerta` la lee libro.ts del turno de la cola, nunca viene del formulario.
  | (Base & { tipo: "RESOLVER_ALERTA"; alerta_id: string; resolucion: "RESUELTA" | "DESCARTADA"; aprobaciones?: string[]; alerta?: AlertaGuardada });

type Presupuesto = Extract<Solicitud, { tipo: "ADICION" | "REDUCCION" }>;

// Fila de eventos_libro (solo las columnas que la compuerta llena).
export type Evento = {
  id: string; tipo: string; rubro: string; monto: number; usuario: string; motivo: string;
  regla?: string; tipo_intentado?: string; actor_id?: string; proveedor_nit?: string; asignacion_id?: string; factura_id?: string;
  municipio_dane?: string; item_catalogo?: string; cantidad?: number; pesos?: Record<string, number>; aprobaciones?: string[];
  detalle?: string; id_secop?: string; // id_secop: contrato SECOP de la asignación, para la sincronización (ADR 0037)
};

// Alerta explicable que acompaña la decisión (tabla `alertas`): regla, nivel, el número y el umbral.
// Con `id` y `estado` es una versión nueva de una alerta existente (resolución, ADR 0007).
export type Alerta = {
  regla: string; nivel: "INFO" | "ALERTA" | "BLOQUEA"; entidad_tipo: string; entidad_id: string; valor: number; umbral: number; unidad: string;
  detalle: string; evidencia?: string; id?: string; estado?: AlertaGuardada["estado"]; resuelta_por?: string;
};

export type Decision = {
  aceptado: boolean; regla: string; motivo: string; eventos: Evento[]; alertas?: Alerta[]; senales?: SenalCapacidad[];
  historial?: SenalHistorial; // S10, aparte de `senales` (S9) porque su forma es otra; libro.ts guarda las dos
};

export const tope = (e: Pick<Estado, "total" | "pesos">, rubro: string) =>
  Math.floor((e.total * (e.pesos[rubro] ?? 0)) / PPM);

export function semaforo(e: Estado, rubro: string, comprometido = e.comprometido[rubro] ?? 0) {
  const t = tope(e, rubro);
  if (comprometido > t) return "SOBREGIRADO";
  const uso = t === 0 ? 1 : comprometido / t;
  if (uso >= e.prm.umbral_bloqueo) return "BLOQUEADO";
  if (uso >= e.prm.umbral_critico) return "CRITICO";
  if (uso >= e.prm.umbral_alerta) return "ALERTA";
  return "ABIERTO";
}

export const sobregiro = (e: Estado, rubro: string) => Math.max(0, (e.comprometido[rubro] ?? 0) - tope(e, rubro));

// Cola de reprogramación (SPEC §2): rubros sobregirados que nadie resolvió. Uno aceptado sale de la cola mientras su
// sobregiro no crezca por encima de lo aceptado.
export const pendienteDeResolver = (e: Estado, rubro: string) => sobregiro(e, rubro) > (e.sobregiro_aceptado[rubro] ?? 0);

export const cop = (n: number) => "$" + n.toLocaleString("es-CO");
const pct = (ppm: number) => `${(ppm / 10_000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
const dias = (desde: string, hasta: string) => (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
const firmas = (usuario: string, aprobaciones: string[] = []) => new Set([usuario, ...aprobaciones]).size;

// Reglas cuyo rechazo se resuelve con otra firma: la UI abre el modal del aprobador y reenvía el mismo pedido.
export const pideFirma = (regla: string) => regla === "FIRMAS" || regla === "D5" || regla === "S9" || regla === "S10";

const nVeces = (x: number) => x.toLocaleString("es-CO", { maximumFractionDigits: 1 });

// S9 capacidad (PARAMETROS §5, NORMATIVA §7.6 X4): lo asignado al NIT en la emergencia (asignado − liberado) más esta
// asignación, frente al patrimonio del último estado financiero en RUES. > aud_capacidad_multiplo: ALERTA
// (aud_puntos_A17); > aud_capacidad_multiplo_grave: ALTA (aud_puntos_A27). Sin patrimonio (o ≤ 0) no dispara: «sin dato».
// Dice cuántas veces el patrimonio es lo asignado, no que el proveedor no pueda cumplir (NORMATIVA §7.8).
export function capacidad(e: Estado, nit: string, monto: number, pat: Patrimonio | null | undefined): SenalCapacidad {
  const previo = Object.values(e.asignaciones).filter((a) => a.proveedor_nit === nit && a.monto > 0).reduce((x, a) => x + a.monto, 0);
  const acumulado = previo + monto;
  const base = { codigo: "S9" as const, nit, acumulado, as_of: pat?.as_of ?? null };
  const suma = `${cop(previo)} ya asignados en la emergencia + ${cop(monto)} de esta asignación = ${cop(acumulado)}`;
  if (!pat || !(pat.valor > 0))
    return { ...base, evaluada: false, disparada: false, nivel: "", puntos: 0, razon: 0, umbral: e.prm.aud_capacidad_multiplo,
      valor: "sin dato", umbral_txt: `> ${nVeces(e.prm.aud_capacidad_multiplo)} × patrimonio`,
      detalle: `Sin dato: ${pat ? `RUES reporta patrimonio ${cop(pat.valor)} (renovación ${pat.anio_renovacion}), no se puede dividir`
        : "RUES no trae estados financieros para este NIT en croma_cache"}; ${suma}. S9 no dispara` };
  const razon = acumulado / pat.valor;
  const alta = razon > e.prm.aud_capacidad_multiplo_grave, alerta = razon > e.prm.aud_capacidad_multiplo;
  const umbral = alta ? e.prm.aud_capacidad_multiplo_grave : e.prm.aud_capacidad_multiplo;
  const puntos = alta ? e.prm.aud_puntos_A27 : alerta ? e.prm.aud_puntos_A17 : 0;
  return { ...base, evaluada: true, disparada: alerta, nivel: alta ? "ALTA" : alerta ? "ALERTA" : "", puntos, razon, umbral,
    valor: `${nVeces(razon)} × patrimonio`, umbral_txt: `> ${nVeces(umbral)} × patrimonio`,
    detalle: `${alerta ? `Dispara (${alta ? "ALTA" : "ALERTA"}, +${puntos} puntos)` : "No dispara"}: ${suma} = ${nVeces(razon)} veces el ` +
      `patrimonio de ${cop(pat.valor)} en RUES (renovación ${pat.anio_renovacion}, año fiscal ${pat.anio_renovacion - 1}); ` +
      `umbral ${nVeces(umbral)} veces (${alta ? "aud_capacidad_multiplo_grave" : "aud_capacidad_multiplo"})` };
}

// S10 historial (PARAMETROS §5, ADR 0026): el peor contrato del proveedor en el histórico de SECOP según la auditoría
// (v_score_contrato). Nivel ≥ gate_historial_nivel_min → segunda firma. Es una razón para revisar antes de comprometer
// recursos, no una prueba: nunca rechaza por sí sola ni cambia el estado del proveedor. El texto no lleva NIT, cédula
// ni nombre (ADR 0024): solo el contrato, su nivel, su score y las reglas que suman.
export function historialSecop(e: Estado, nit: string, h: Historial | undefined): SenalHistorial {
  const umbral = e.prm.gate_historial_nivel_min;
  const corte = h?.cortes[umbral as NivelAuditoria] ?? null;
  const reglas_firma = reglasFirma(e.prm.gate_historial_reglas_firma);
  const umbral_nivel = `nivel ≥ ${umbral}${corte != null ? ` (score ≥ ${corte})` : ""}`;
  const umbral_txt = umbral_nivel + (reglas_firma.length ? ` o regla ${reglas_firma.join(", ")}` : "");
  const base = { codigo: "S10" as const, nit, puntos: 0 as const, umbral, corte, umbral_txt, as_of: null, persona_natural: !!h?.persona_natural, reglas_firma };
  if (!h)
    return { ...base, evaluada: false, disparada: false, nivel: "", score: 0, id_contrato: "", reglas: [], contratos: 0, sobre_umbral: 0,
      reglas_halladas: [], por_regla: 0,
      valor: "sin dato", resumen: "historial: sin dato", detalle: "Sin dato: no se leyó el histórico de SECOP para este proveedor. S10 no dispara" };
  const orden = [...h.marcados].sort((a, b) => b.score - a.score || rangoNivel(b.nivel) - rangoNivel(a.nivel));
  // Un nivel mínimo que no existe cuenta como el más bajo marcado: falla cerrado (más firmas, no menos).
  const min = rangoNivel(umbral) < 0 ? rangoNivel("BAJO") : rangoNivel(umbral);
  const porNivel = orden.filter((c) => rangoNivel(c.nivel) >= min);
  // ADR 0033: una regla de gate_historial_reglas_firma (A32) pide la firma aunque el contrato no llegue al nivel.
  const porRegla = orden.filter((c) => c.reglas.some((r) => reglas_firma.includes(r)));
  const sobre = orden.filter((c) => porNivel.includes(c) || porRegla.includes(c));
  const disparada = sobre.length > 0;
  const reglas_halladas = reglas_firma.filter((r) => porRegla.some((c) => c.reglas.includes(r)));
  // El contrato que se cita: el peor si el nivel dispara; si solo dispara por regla, el peor de los que tienen la regla.
  const peor = porNivel[0] ?? porRegla[0] ?? orden[0];
  const quien = h.persona_natural ? "la persona natural (cruce por hash del documento)" : "el proveedor";
  const de = `${h.contratos} contrato(s) de ${quien} en SECOP (corrida ${h.corrida_id || "sin corrida"})`;
  if (!peor)
    return { ...base, evaluada: true, disparada: false, nivel: "", score: 0, id_contrato: "", reglas: [], contratos: h.contratos, sobre_umbral: 0,
      reglas_halladas: [], por_regla: 0,
      valor: h.contratos ? "sin contratos en MEDIO o más" : "sin contratos en SECOP",
      resumen: `historial: ${h.contratos ? "sin contratos en MEDIO o más" : "sin contratos en SECOP"}`,
      detalle: `No dispara: ${de}, ninguno en nivel MEDIO o más${reglas_firma.length ? ` ni con ${reglas_firma.join(", ")}` : ""}; umbral ${umbral_nivel} (gate_historial_nivel_min)` };
  const resumen = `historial: ${peor.id_contrato} ${peor.nivel} ${peor.score}${peor.reglas.length ? ` (${peor.reglas.join(", ")})` : ""}`;
  // Por regla: contrato, regla y valor; nunca documento ni nombre (ADR 0024).
  const citado = porRegla[0];
  const txtRegla = porRegla.length
    ? `; ${porRegla.length} contrato(s) con ${reglas_halladas.join(", ")} (${citado.id_contrato}${citado.valor != null ? `, valor ${cop(citado.valor)}` : ""}), ` +
      `regla que pide segunda firma sin importar el nivel (gate_historial_reglas_firma)`
    : "";
  return { ...base, evaluada: true, disparada, nivel: peor.nivel, score: peor.score, id_contrato: peor.id_contrato, reglas: peor.reglas,
    contratos: h.contratos, sobre_umbral: sobre.length, reglas_halladas, por_regla: porRegla.length,
    valor: `${peor.nivel} ${peor.score} (${peor.id_contrato})`, resumen,
    detalle: `${disparada ? "Dispara" : "No dispara"}: ${resumen}; ${porNivel.length} de ${de} con ${umbral_nivel} ` +
      `(gate_historial_nivel_min)${txtRegla}. ${disparada ? "Razón para revisar antes de comprometer recursos, no prueba de un incumplimiento" : "Por debajo del umbral"}` };
}

export function evaluar(e: Estado, s: Solicitud): Decision {
  if ("monto" in s && (!Number.isSafeInteger(s.monto) || s.monto <= 0)) return rechazo(s, "MONTO", `monto inválido: ${s.monto}`);
  // Toda segunda firma es de un APROBADOR vigente (PARAMETROS §17), también si el pedido no viene de la app (ADR 0008).
  // La firma propia no cuenta (firmas() la descarta), así que no se le exige el rol.
  const aprob = "aprobaciones" in s ? s.aprobaciones ?? [] : [];
  const sinRol = aprob.filter((x) => x !== s.usuario && !e.aprobadores.includes(x));
  if (sinRol.length)
    return rechazo(s, "R1", `${sinRol.join(", ")} no tiene rol APROBADOR vigente en ${e.emergencia_id}: su firma no cuenta ` +
      `(${aprob.length} firma(s) de aprobación pedidas, ${aprob.length - sinRol.length} de un APROBADOR)`);
  switch (s.tipo) {
    case "ASIGNACION": return asignar(e, s);
    case "ADICION": return adicionar(e, s);
    case "REDUCCION": return reducir(e, s);
    case "REPROGRAMACION": return reprogramar(e, s);
    case "LIBERACION": return liberar(e, s);
    case "ACEPTAR_SOBREGIRO": return aceptarSobregiro(e, s);
    case "FACTURA": return facturar(e, s);
    case "RECIBIDO": return recibir(e, s);
    case "PAGO": return pagar(e, s);
    case "RESOLVER_ALERTA": return resolverAlerta(e, s);
  }
}

// Monto y rubro con que un pedido aparece en el libro cuando se rechaza (también lo usa libro.ts para los R1).
export const montoDe = (s: Solicitud) => ("monto" in s && Number.isSafeInteger(s.monto) && s.monto > 0 ? s.monto : 0);
export const rubroDe = (s: Solicitud) => ("rubro" in s ? s.rubro : "GLOBAL");

function rechazo(s: Solicitud, regla: string, motivo: string, extra: Partial<Evento> = {}, alertas?: Alerta[]): Decision {
  return {
    aceptado: false, regla, motivo, alertas,
    eventos: [{ id: s.id, tipo: "RECHAZO", rubro: rubroDe(s), monto: montoDe(s), usuario: s.usuario, motivo, regla, tipo_intentado: s.tipo,
      actor_id: s.actor_id, proveedor_nit: s.tipo === "ASIGNACION" ? s.proveedor?.nit ?? s.proveedor_nit : s.tipo === "FACTURA" ? s.nit : undefined,
      aprobaciones: "aprobaciones" in s ? s.aprobaciones ?? [] : [], ...extra,
      factura_id: extra.factura_id ?? ("factura_id" in s ? s.factura_id
        : s.tipo === "RESOLVER_ALERTA" && s.alerta?.entidad_tipo === "FACTURA" ? s.alerta.entidad_id : undefined) }],
  };
}

export type SenalAsignacion = { codigo: "S2" | "S4" | "S6"; puntos: number; valor: number; umbral: number; unidad: string; texto: string };

// S2 (CIIU no afín al rubro), S4 (monto > s4_multiplo × su mayor contrato previo) y S6 (tendría > s6_concentracion del
// tope del rubro). Sin el dato (CIIU sin tabla para ese rubro, sin historial SECOP) la señal no se evalúa: no se inventa.
export function senalesAsignacion(e: Pick<Estado, "prm" | "asignaciones">, s: { rubro: string; monto: number }, p: Proveedor, t: number): SenalAsignacion[] {
  const r: SenalAsignacion[] = [];
  const division = (p.ciiu ?? "").replace(/\D/g, "").slice(0, 2);
  if (division && p.rubros_mapeados?.includes(s.rubro) && !p.rubros_ciiu?.includes(s.rubro))
    r.push({ codigo: "S2", puntos: e.prm.s2_puntos, valor: Number(division), umbral: 0, unidad: "CIIU",
      texto: `actividad CIIU ${p.ciiu} no está entre las afines al rubro ${s.rubro}${p.rubros_ciiu?.length ? ` (afín a ${p.rubros_ciiu.join(", ")})` : ""}` });
  if (p.mayor_previo && p.mayor_previo > 0 && s.monto > e.prm.s4_multiplo * p.mayor_previo)
    r.push({ codigo: "S4", puntos: e.prm.s4_puntos, valor: Number((s.monto / p.mayor_previo).toFixed(2)), umbral: e.prm.s4_multiplo, unidad: "x mayor contrato",
      texto: `pide ${cop(s.monto)}, ${(s.monto / p.mayor_previo).toLocaleString("es-CO", { maximumFractionDigits: 1 })} veces su mayor contrato previo (${cop(p.mayor_previo)}) > ${e.prm.s4_multiplo}×` });
  const propio = Object.values(e.asignaciones).filter((a) => a.rubro === s.rubro && a.proveedor_nit === p.nit && a.monto > 0).reduce((x, a) => x + a.monto, 0);
  const conc = t > 0 ? (propio + s.monto) / t : 0;
  if (conc > e.prm.s6_concentracion)
    r.push({ codigo: "S6", puntos: e.prm.s6_puntos, valor: Number(conc.toFixed(4)), umbral: e.prm.s6_concentracion, unidad: "ratio",
      texto: `con esta asignación tendría ${cop(propio + s.monto)}, el ${Math.round(100 * conc)} % del tope de ${s.rubro} > ${Math.round(100 * e.prm.s6_concentracion)} %` });
  return r;
}

const alertaSenal = (s: { id: string; proveedor?: Proveedor }, x: SenalAsignacion): Alerta =>
  ({ regla: x.codigo, nivel: "ALERTA", entidad_tipo: "PROVEEDOR", entidad_id: s.proveedor?.nit ?? "", valor: x.valor, umbral: x.umbral, unidad: x.unidad,
    detalle: `NIT ${s.proveedor?.nit}: ${x.texto} (+${x.puntos} puntos, asignación ${s.id})`, evidencia: JSON.stringify({ asignacion: s.id, puntos: x.puntos }) });

function asignar(e: Estado, s: Extract<Solicitud, { tipo: "ASIGNACION" }>): Decision {
  const p = s.proveedor;
  if (!(s.rubro in e.pesos)) return rechazo(s, "RUBRO", `rubro ${s.rubro} no existe en la emergencia`);
  if (!p || (p.estado !== "VALIDADO" && p.estado !== "VALIDADO_CON_ALERTA"))
    return rechazo(s, "PROVEEDOR", `proveedor ${p?.nit ?? s.proveedor_nit ?? "(sin NIT)"} ${p ? p.estado : "no validado en esta emergencia"}: solo se asigna a proveedores validados`);

  const t = tope(e, s.rubro);
  const comp = e.comprometido[s.rubro] ?? 0;
  const estado = semaforo(e, s.rubro);
  if (estado === "SOBREGIRADO" || estado === "BLOQUEADO")
    return rechazo(s, "CUPO", `${s.rubro} está ${estado}: comprometido ${cop(comp)} de un tope de ${cop(t)}`);
  if (s.monto > t - comp)
    return rechazo(s, "CUPO", `monto ${cop(s.monto)} > disponible ${cop(t - comp)} en ${s.rubro} (tope ${cop(t)})`);

  const tardia = dias(e.declaratoria, p.fecha_inscripcion) > e.prm.dias_inscripcion_temprana;
  const max = Math.floor(t * (tardia ? e.prm.monto_max_tardio : e.prm.monto_max_temprano));
  if (s.monto > max)
    return rechazo(s, "MONTO_MAX", `monto ${cop(s.monto)} > máximo por asignación ${cop(max)} (${tardia ? "inscripción tardía" : "inscripción temprana"}, ${Math.round(100 * (tardia ? e.prm.monto_max_tardio : e.prm.monto_max_temprano))} % del tope de ${s.rubro})`);

  // Señales que dependen de la asignación (PARAMETROS §5): suman al score con que se validó el proveedor.
  const previas = senalesAsignacion(e, s, p, t);
  const score = Math.min(100, (p.score ?? 0) + previas.reduce((x, y) => x + y.puntos, 0));
  if (previas.length && score >= e.prm.score_no_validado_min)
    return rechazo(s, "PROVEEDOR", `score ${p.score ?? 0} + ${previas.map((x) => `${x.codigo} (+${x.puntos}): ${x.texto}`).join("; ")} = ${score} ≥ ${e.prm.score_no_validado_min}: no se le puede asignar`,
      {}, previas.map((x) => alertaSenal(s, x)));

  // D5 en asignaciones (PARAMETROS §3): lo asignado al mismo NIT en el mismo rubro dentro de fracc_ventana_dias más
  // esta asignación no puede superar el máximo por asignación sin segunda firma. Partir una compra grande en varias
  // chicas no esquiva el máximo.
  const ventana = Object.values(e.asignaciones).filter((a) => a.rubro === s.rubro && a.proveedor_nit === p.nit && a.monto > 0
    && dias(a.fecha, e.hoy) < e.prm.fracc_ventana_dias);
  const previo = ventana.reduce((x, a) => x + a.monto, 0);
  const fracc = previo + s.monto > max;
  // S9 capacidad: lo asignado al NIT en toda la emergencia frente a su patrimonio en RUES. Por encima del umbral la
  // asignación queda como la de un proveedor VALIDADO_CON_ALERTA: segunda firma. Nunca rechaza por sí sola (ADR 0014).
  const s9 = capacidad(e, p.nit, s.monto, p.patrimonio);
  const senales = [s9];
  const alertas: Alerta[] = previas.map((x) => alertaSenal(s, x));
  if (s9.disparada) alertas.push({ regla: "S9", nivel: "ALERTA", entidad_tipo: "ASIGNACION", entidad_id: s.id, valor: s9.razon,
    umbral: s9.umbral, unidad: "x patrimonio", detalle: `${s.rubro}: ${s9.detalle}. Exige ${e.prm.aprobaciones_proveedor_alerta} firmas distintas`,
    evidencia: JSON.stringify({ croma_endpoint: "rues/entity-by-nit", as_of: s9.as_of, acumulado: s9.acumulado, nivel: s9.nivel, puntos: s9.puntos }) });
  // S10 historial: el peor contrato del proveedor en SECOP según la auditoría (ADR 0026). Mismo efecto que S9: segunda
  // firma. La alerta lleva el contrato, el nivel, el score y las reglas, sin NIT ni nombre (ADR 0024).
  const s10 = historialSecop(e, p.nit, p.historial);
  if (s10.disparada) alertas.push({ regla: "S10", nivel: "ALERTA", entidad_tipo: "ASIGNACION", entidad_id: s.id, valor: s10.score,
    umbral: s10.corte ?? 0, unidad: "score de auditoría", detalle: `${s.rubro}: ${s10.detalle}. Exige ${e.prm.aprobaciones_proveedor_alerta} firmas distintas`,
    evidencia: JSON.stringify({ fuente: "v_score_contrato", id_contrato: s10.id_contrato, nivel: s10.nivel, score: s10.score, reglas: s10.reglas,
      sobre_umbral: s10.sobre_umbral, contratos: s10.contratos, gate_historial_nivel_min: s10.umbral,
      reglas_firma: s10.reglas_halladas, por_regla: s10.por_regla }) });

  // Firmas: el usuario cuenta como una; se exige la mayor de las reglas que apliquen (misma lógica que la invariante I5).
  const hay = firmas(s.usuario, s.aprobaciones);
  const usoDespues = t === 0 ? 1 : (comp + s.monto) / t;
  const exigencias: [number, string, string][] = [
    [s.rubro === e.prm.rubro_reserva ? e.prm.aprobaciones_reserva : 1, "rubro de reserva", "FIRMAS"],
    [usoDespues >= e.prm.umbral_critico ? e.prm.aprobaciones_critico : 1, `uso tras asignar ${Math.round(100 * usoDespues)} %`, "FIRMAS"],
    [p.estado === "VALIDADO_CON_ALERTA" ? e.prm.aprobaciones_proveedor_alerta : 1, "proveedor validado con alerta", "FIRMAS"],
    [previas.length && score >= e.prm.score_alerta_min ? e.prm.aprobaciones_proveedor_alerta : 1,
      `score del proveedor con esta asignación ${score} (${previas.map((x) => `${x.codigo}: ${x.texto}`).join("; ")})`, "FIRMAS"],
    // Sin el NIT (Ley 1581, ADR 0024): puede ser la cédula de una persona natural; el evento ya lleva proveedor_nit.
    [fracc ? e.prm.aprobaciones_fraccionamiento : 1, `posible fraccionamiento (D5): ${ventana.length} asignación(es) al mismo proveedor en ${s.rubro} ` +
      `en los últimos ${e.prm.fracc_ventana_dias} días suman ${cop(previo)}; con esta, ${cop(previo + s.monto)} > máximo por asignación ${cop(max)}`, "D5"],
    [s9.disparada ? e.prm.aprobaciones_proveedor_alerta : 1, `capacidad (S9): ${s9.detalle}`, "S9"],
    [s10.disparada ? e.prm.aprobaciones_proveedor_alerta : 1, `historial (S10): ${s10.detalle}`, "S10"],
  ];
  const faltan = exigencias.filter(([n]) => hay < n);
  if (faltan.length) {
    const requeridas = Math.max(...faltan.map(([n]) => n));
    return { ...rechazo(s, faltan.every((x) => x[2] === faltan[0][2]) ? faltan[0][2] : "FIRMAS",
      `${faltan.map(([, por]) => por).join("; ")}: exige ${requeridas} firmas distintas, hay ${hay}`, {}, alertas.length ? alertas : undefined), senales, historial: s10 };
  }

  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [{ id: s.id, tipo: "ASIGNACION", rubro: s.rubro, monto: s.monto, usuario: s.usuario, motivo: s.motivo,
      actor_id: s.actor_id, proveedor_nit: p.nit, asignacion_id: s.id, municipio_dane: s.municipio_dane,
      item_catalogo: s.item_catalogo, cantidad: s.cantidad, aprobaciones: s.aprobaciones ?? [], id_secop: s.id_secop }],
    alertas: alertas.length ? alertas : undefined, senales, historial: s10,
  };
}

// Topes deseados (COP, con decimales) → ppm que suman exactamente 1.000.000; el residuo de redondeo va al rubro de
// mayor peso. Con total 0 no hay pesos que derivar: se devuelven los vigentes. La reserva (`arriba`) redondea hacia
// arriba y nunca absorbe el residuo: así su tope nunca baja por redondeo (ADR 0008), solo por una decisión con firmas.
function aPpm(topes: Record<string, number>, total: number, respaldo: Record<string, number>, arriba = ""): Record<string, number> {
  const rubros = Object.keys(topes);
  if (total <= 0 || !rubros.length) return { ...respaldo };
  const x = (r: string) => (topes[r] / total) * PPM;
  const ppm = Object.fromEntries(rubros.map((r) => [r, Math.max(0, r === arriba ? Math.ceil(x(r) - 1e-6) : Math.round(x(r)))]));
  return ajustar(ppm, arriba);
}

// Lleva Σ ppm a 1.000.000 tocando el rubro de mayor peso (que siempre puede absorber unos pocos ppm); `salvo` no.
function ajustar(ppm: Record<string, number>, salvo = ""): Record<string, number> {
  const otros = Object.keys(ppm).filter((r) => r !== salvo);
  const rubros = otros.length ? otros : Object.keys(ppm);
  const mayor = rubros.reduce((a, b) => (ppm[b] > ppm[a] ? b : a));
  ppm[mayor] += PPM - Object.values(ppm).reduce((a, v) => a + v, 0);
  return ppm;
}

const iguales = (a: Record<string, number>, b: Record<string, number>) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

// Evento REPROGRAMACION: lleva los pesos vigentes y, en `detalle`, los pesos base (así el estado se relee del libro).
const reprogramacion = (id: string, usuario: string, pesos: Record<string, number>, base: Record<string, number>, motivo: string,
  extra: Partial<Evento> = {}): Evento =>
  ({ id, tipo: "REPROGRAMACION", rubro: "GLOBAL", monto: 0, usuario, pesos, motivo, detalle: JSON.stringify({ pesos_base: base }), ...extra });

// Un rubro BLOQUEADO o SOBREGIRADO que recupera disponible se reabre solo, y queda en el libro (PARAMETROS §2.4).
function desbloqueos(antes: Estado, despues: Estado, id: string, regla: string): Evento[] {
  const cerrado = (x: string) => x === "BLOQUEADO" || x === "SOBREGIRADO";
  return Object.keys(despues.pesos).flatMap((r) => {
    const a = semaforo(antes, r), d = semaforo(despues, r);
    return cerrado(a) && !cerrado(d)
      ? [{ id: `${id}:des:${r}`, tipo: "DESBLOQUEO", rubro: r, monto: 0, usuario: "sistema", regla,
          motivo: `${r} pasa de ${a} a ${d}: tope ${cop(tope(antes, r))} → ${cop(tope(despues, r))}, comprometido ${cop(despues.comprometido[r] ?? 0)}` }]
      : [];
  });
}

// SOBREGIRO por cada rubro que el cambio deja (o deja peor) con comprometido > tope.
function sobregiros(antes: Estado, despues: Estado, id: string, regla: string, rubros = Object.keys(despues.pesos)): Evento[] {
  const disponibleOtros = (r: string) => Object.keys(despues.pesos).filter((x) => x !== r)
    .reduce((a, x) => a + Math.max(0, tope(despues, x) - (despues.comprometido[x] ?? 0)), 0);
  return rubros.flatMap((r) => {
    const s = sobregiro(despues, r);
    if (s === 0 || (semaforo(antes, r) === "SOBREGIRADO" && s <= sobregiro(antes, r))) return [];
    return [{ id: `${id}:sob:${r}`, tipo: "SOBREGIRO", rubro: r, monto: s, usuario: "sistema", regla,
      motivo: `${r} comprometido ${cop(despues.comprometido[r] ?? 0)} > tope ${cop(tope(despues, r))}: sobregiro ${cop(s)}. ` +
        `Resolver: mover peso (hay ${cop(disponibleOtros(r))} disponibles en otros rubros), liberar saldo o aceptarlo con dos firmas` }];
  });
}

// Adición (PARAMETROS §2.4 y §8): solo entra lo comprometido por un actor VERIFICADO y nunca más que su compromiso
// (lo ya aportado + esta adición ≤ compromiso_monto); por encima de adicion_monto_segunda_firma exige aprobaciones_adicion
// firmas. Así nadie reabre un rubro bloqueado inventando presupuesto. Cada rubro recibe monto × peso BASE. Si los pesos
// vigentes difieren de los base (la reserva absorbió un recorte), la adición los acerca: la reserva se recupera. Se
// emite REPROGRAMACION solo si cambian.
function adicionar(e: Estado, s: Presupuesto): Decision {
  const actor = s.actor_id ? e.actores[s.actor_id] : undefined;
  if (!actor) return rechazo(s, "ACTOR", s.actor_id
    ? `el actor ${s.actor_id} no está registrado en la emergencia: solo suman al total los compromisos verificados (PARAMETROS §8)`
    : "la adición no dice de qué actor viene: solo suman al total los compromisos verificados de un actor (PARAMETROS §8)");
  if (actor.estado !== "VERIFICADO")
    return rechazo(s, "ACTOR", `${actor.id} está ${actor.estado}: sin soporte verificado su compromiso no suma al total ni abre cupo (PARAMETROS §8)`);
  const libre = actor.compromiso_monto - actor.aportado;
  if (s.monto > libre)
    return rechazo(s, "ACTOR", `${actor.id} comprometió ${cop(actor.compromiso_monto)} y ya aportó ${cop(actor.aportado)}: ` +
      `la adición de ${cop(s.monto)} supera su saldo verificado de ${cop(Math.max(0, libre))}`);
  const hay = firmas(s.usuario, s.aprobaciones);
  if (s.monto > e.prm.adicion_monto_segunda_firma && hay < e.prm.aprobaciones_adicion)
    return rechazo(s, "FIRMAS", `adición de ${cop(s.monto)} > ${cop(e.prm.adicion_monto_segunda_firma)} (adicion_monto_segunda_firma): ` +
      `exige ${e.prm.aprobaciones_adicion} firmas distintas, hay ${hay}`);

  const total = e.total + s.monto;
  const deseados = Object.fromEntries(Object.keys(e.pesos).map((r) => [r, tope(e, r) + (s.monto * (e.pesos_base[r] ?? 0)) / PPM]));
  const pesos = aPpm(deseados, total, e.pesos, e.prm.rubro_reserva);
  const despues: Estado = { ...e, total, pesos };
  const eventos: Evento[] = [{ id: s.id, tipo: "ADICION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, actor_id: s.actor_id,
    aprobaciones: s.aprobaciones ?? [],
    motivo: `${s.motivo} · ${actor.id} aporta ${cop(s.monto)} (lleva ${cop(actor.aportado + s.monto)} de ${cop(actor.compromiso_monto)} comprometidos)` }];
  if (!iguales(pesos, e.pesos)) {
    const res = e.prm.rubro_reserva;
    eventos.push(reprogramacion(`${s.id}:rep`, s.usuario, pesos, e.pesos_base, `Adición de ${cop(s.monto)} repartida por pesos base` +
      (res in pesos ? `: ${res} pasa de ${pct(e.pesos[res])} a ${pct(pesos[res])} (base ${pct(e.pesos_base[res] ?? 0)})` : ""), { regla: "ADICION" }));
  }
  eventos.push(...desbloqueos(e, despues, s.id, "ADICION"));
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Reducción (PARAMETROS §2.3): la reserva absorbe primero con su disponible (consumo de reserva: baja su peso vigente,
// no su peso base); el resto se reparte entre los demás rubros en proporción a sus pesos vigentes. Se emite
// REPROGRAMACION con los pesos nuevos (Σ = 100 %) y un SOBREGIRO por cada rubro que queda con comprometido > tope.
// No se cancela nada, y el recorte no se corre a los rubros con saldo: eso cambiaría prioridades sin que nadie lo
// decida. Mover peso es la salida 1 del sobregiro, a cargo del coordinador (ADR 0005). Si el recorte baja el tope de
// la reserva, exige aprobaciones_reserva firmas (ADR 0008).
function reducir(e: Estado, s: Presupuesto): Decision {
  const total = e.total - s.monto;
  if (total <= 0) return rechazo(s, "TOTAL", `reducción ${cop(s.monto)} ≥ total vigente ${cop(e.total)}`);

  const rubros = Object.keys(e.pesos);
  const res = e.prm.rubro_reserva;
  const topes = Object.fromEntries(rubros.map((r) => [r, tope(e, r)]));
  // Con la regla activa, la reserva solo pierde su disponible (lo comprometido en ella no se toca) y el resto va a los
  // demás; con la regla apagada, la reserva es un rubro más en el reparto proporcional.
  const primero = !!e.prm.reserva_absorbe_reducciones_primero && res in topes;
  const compRes = e.comprometido[res] ?? 0;
  const libreRes = res in topes ? Math.max(0, topes[res] - compRes) : 0;
  const absorbe = primero ? Math.min(s.monto, libreRes) : 0;
  const resto = s.monto - absorbe;
  const reparten = rubros.filter((r) => !primero || r !== res);
  const pesoReparten = reparten.reduce((a, r) => a + e.pesos[r], 0);
  const deseados = Object.fromEntries(rubros.map((r) => [r, Math.max(0,
    primero && r === res ? topes[r] - absorbe : topes[r] - (pesoReparten ? (resto * e.pesos[r]) / pesoReparten : 0))]));
  const pesos = aPpm(deseados, total, e.pesos, res);

  const despues: Estado = { ...e, total, pesos };
  // Consumir reserva es decidir sobre la reserva: si el recorte le baja el tope, exige aprobaciones_reserva firmas, como
  // bajarla en una reprogramación (ADR 0008). Sin esto, un solo COORDINADOR la vaciaba con REDUCCION + ADICION del mismo
  // actor (cada una bajo adicion_monto_segunda_firma) y el 95 % de la reserva terminaba en los demás rubros.
  // Única excepción: si lo libre de la reserva es solo migaja de su redondeo hacia arriba (≤ un ppm del total, PARAMETROS
  // §12) y el recorte no la deja bajo lo comprometido en ella, devolver esa migaja no es consumir reserva.
  const resAntes = res in e.pesos ? tope(e, res) : 0, resDespues = res in pesos ? tope(despues, res) : 0;
  const migaja = libreRes <= Math.ceil(e.total / PPM) && resDespues >= compRes;
  const hay = firmas(s.usuario, s.aprobaciones);
  if (resDespues < resAntes && !migaja && hay < e.prm.aprobaciones_reserva)
    return rechazo(s, "FIRMAS", `la reducción de ${cop(s.monto)} consume ${cop(resAntes - resDespues)} de la reserva ${res} ` +
      `(tope ${cop(resAntes)} → ${cop(resDespues)}): consumir reserva exige ${e.prm.aprobaciones_reserva} firmas distintas, hay ${hay}`);
  const eventos: Evento[] = [
    { id: s.id, tipo: "REDUCCION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, motivo: s.motivo, actor_id: s.actor_id, aprobaciones: s.aprobaciones ?? [] },
    reprogramacion(`${s.id}:rep`, s.usuario, pesos, e.pesos_base,
      `Reducción de ${cop(s.monto)}: la reserva absorbe ${cop(absorbe)} y ${cop(resto)} se reparte por pesos`, { regla: "RECORTE" }),
    ...sobregiros(e, despues, s.id, "RECORTE"),
  ];
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Reprogramación manual (SPEC §2, salida 1 del sobregiro). Rechaza si: cambia el conjunto de rubros, Σ ≠ 100 %, deja
// un rubro con tope < comprometido que no estaba así (o lo empeora) sin marcarlo, o baja el tope de la reserva sin
// las firmas de la reserva. Los pesos base se mueven por la misma diferencia: lo que no se tocó (p. ej. la reserva
// consumida por un recorte) sigue esperando recuperarse con la próxima adición.
function reprogramar(e: Estado, s: Extract<Solicitud, { tipo: "REPROGRAMACION" }>): Decision {
  if (s.pesos_previos && !iguales(s.pesos_previos, e.pesos))
    return rechazo(s, "CONCURRENCIA", "los pesos cambiaron (otro recorte, adición o reprogramación) desde que se armó el pedido; volvé a calcularlo");
  const nuevos = [...new Set(s.rubros_nuevos ?? [])];
  const repetido = nuevos.find((r) => r in e.pesos || r === "GLOBAL" || !/^[A-Z0-9_]{2,12}$/.test(r));
  if (repetido) return rechazo(s, "PESOS", `${repetido} no puede entrar como rubro nuevo: ya existe o el código no es válido (A–Z, 0–9, _; 2 a 12)`);
  const rubros = [...Object.keys(e.pesos), ...nuevos];
  const claves = Object.keys(s.pesos ?? {});
  if (claves.length !== rubros.length || !claves.every((r) => rubros.includes(r)))
    return rechazo(s, "PESOS", `la reprogramación debe traer exactamente los rubros ${rubros.join(", ") || "(ninguno)"}; trae ${claves.join(", ") || "ninguno"}`);
  const malo = claves.find((r) => !Number.isSafeInteger(s.pesos[r]) || s.pesos[r] < 0);
  if (malo) return rechazo(s, "PESOS", s.pesos[malo] < 0
    ? `${malo} no tiene peso suficiente: quedaría en ${pct(s.pesos[malo])}`
    : `peso de ${malo} inválido: ${s.pesos[malo]} (ppm enteros ≥ 0)`);
  const suma = claves.reduce((a, r) => a + s.pesos[r], 0);
  if (suma !== PPM) return rechazo(s, "PESOS", `los pesos suman ${pct(suma)}; deben sumar 100 %`);
  if (iguales(s.pesos, e.pesos)) return rechazo(s, "PESOS", "la reprogramación no cambia ningún peso");

  const despues: Estado = { ...e, pesos: { ...s.pesos } };
  const marcados = new Set(s.marcar_sobregiro ?? []);
  for (const r of rubros) {
    const comp = e.comprometido[r] ?? 0, t = tope(despues, r);
    if (comp > t && t < tope(e, r) && !marcados.has(r))
      return rechazo(s, "SOBREGIRO", `${r} quedaría con tope ${cop(t)} < comprometido ${cop(comp)} (sobregiro ${cop(comp - t)}); ` +
        `para dejarlo SOBREGIRADO hay que marcarlo explícitamente`);
  }
  const res = e.prm.rubro_reserva;
  if (res in e.pesos && tope(despues, res) < tope(e, res) && firmas(s.usuario, s.aprobaciones) < e.prm.aprobaciones_reserva)
    return rechazo(s, "FIRMAS", `bajar el tope de la reserva ${res} de ${cop(tope(e, res))} a ${cop(tope(despues, res))} exige ` +
      `${e.prm.aprobaciones_reserva} firmas distintas, hay ${firmas(s.usuario, s.aprobaciones)}`);

  const base = ajustar(Object.fromEntries(rubros.map((r) => [r, Math.max(0, (e.pesos_base[r] ?? 0) + s.pesos[r] - (e.pesos[r] ?? 0))])));
  despues.pesos_base = base;
  const cambios = rubros.filter((r) => s.pesos[r] !== e.pesos[r])
    .map((r) => `${r} ${r in e.pesos ? pct(e.pesos[r]) : "nuevo"} → ${pct(s.pesos[r])} (tope ${cop(tope(despues, r))})`).join("; ");
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [
      reprogramacion(s.id, s.usuario, s.pesos, base, `${s.motivo} · ${cambios}`, { aprobaciones: s.aprobaciones ?? [], actor_id: s.actor_id }),
      ...sobregiros(e, despues, s.id, "REPROGRAMACION", [...marcados]),
      ...desbloqueos(e, despues, s.id, "REPROGRAMACION"),
    ],
  };
}

// Liberación (salida 2): devuelve al cupo saldo de una asignación que no se ha facturado. Nunca libera lo facturado:
// causado ≤ comprometido tiene que seguir valiendo por asignación (invariante 2).
function liberar(e: Estado, s: Extract<Solicitud, { tipo: "LIBERACION" }>): Decision {
  const a = e.asignaciones[s.asignacion_id];
  if (!a) return rechazo(s, "ASIGNACION", `la asignación ${s.asignacion_id || "(vacía)"} no existe en la emergencia`, { asignacion_id: s.asignacion_id });
  const extra = { rubro: a.rubro, asignacion_id: s.asignacion_id, proveedor_nit: a.proveedor_nit };
  const liberable = a.monto - a.facturado;
  if (s.monto > liberable)
    return rechazo(s, "LIBERACION", `solo se libera saldo no ejecutado: asignado ${cop(a.monto)}, facturado ${cop(a.facturado)}, ` +
      `liberable ${cop(liberable)}; se pidió ${cop(s.monto)}`, extra);
  const despues: Estado = { ...e, comprometido: { ...e.comprometido, [a.rubro]: (e.comprometido[a.rubro] ?? 0) - s.monto } };
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [
      { id: s.id, tipo: "LIBERACION", monto: s.monto, usuario: s.usuario, actor_id: s.actor_id, ...extra,
        motivo: `${s.motivo} · libera ${cop(s.monto)} de ${s.asignacion_id} (queda ${cop(a.monto - s.monto)} asignado)` },
      ...desbloqueos(e, despues, s.id, "LIBERACION"),
    ],
  };
}

// Aceptar el sobregiro (salida 3): justificación obligatoria y aprobaciones_sobregiro firmas distintas. No mueve cupo:
// el rubro sigue SOBREGIRADO y bloqueado para asignaciones nuevas, pero sale de la cola de reprogramación.
function aceptarSobregiro(e: Estado, s: Extract<Solicitud, { tipo: "ACEPTAR_SOBREGIRO" }>): Decision {
  if (!(s.rubro in e.pesos)) return rechazo(s, "RUBRO", `rubro ${s.rubro} no existe en la emergencia`);
  const sob = sobregiro(e, s.rubro);
  if (sob === 0) return rechazo(s, "SOBREGIRO", `${s.rubro} no está sobregirado: comprometido ${cop(e.comprometido[s.rubro] ?? 0)} ≤ tope ${cop(tope(e, s.rubro))}`);
  if (!pendienteDeResolver(e, s.rubro))
    return rechazo(s, "SOBREGIRO", `el sobregiro de ${cop(sob)} en ${s.rubro} ya fue aceptado (${cop(e.sobregiro_aceptado[s.rubro] ?? 0)})`);
  if (!s.motivo.trim()) return rechazo(s, "JUSTIFICACION", "aceptar un sobregiro exige una justificación escrita");
  const hay = firmas(s.usuario, s.aprobaciones);
  if (hay < e.prm.aprobaciones_sobregiro)
    return rechazo(s, "FIRMAS", `aceptar el sobregiro de ${cop(sob)} en ${s.rubro} exige ${e.prm.aprobaciones_sobregiro} firmas distintas, hay ${hay}`);
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [{ id: s.id, tipo: "SOBREGIRO", rubro: s.rubro, monto: sob, usuario: s.usuario, regla: "ACEPTADO", actor_id: s.actor_id,
      aprobaciones: s.aprobaciones ?? [],
      motivo: `Sobregiro de ${cop(sob)} en ${s.rubro} aceptado (comprometido ${cop(e.comprometido[s.rubro] ?? 0)}, tope ${cop(tope(e, s.rubro))}): ${s.motivo}` }],
  };
}

// Defensa en profundidad entre instancias (ADR 0031, PARAMETROS §2 «Concurrencia de la compuerta»). El turno de
// libro.ts ya excluye; esto cubre lo que el turno no puede: una instancia que escribió con el turno vencido. `e` es el
// estado releído DESPUÉS de escribir la ASIGNACION `v` (con lectura fuerte: incluye todo lo confirmado antes). Si el
// rubro quedó por encima del tope, la asignación se revierte entera con eventos nuevos (append-only): LIBERACION regla
// CONCURRENCIA y RECHAZO CONCURRENCIA, para que el jurado vea lo bloqueado. Cada instancia revierte solo la suya y
// solo si ve el exceso: la última en confirmar lo ve siempre, así que el tope se recupera; si dos lo ven, se revierten
// las dos (se pierde una asignación válida, nunca un peso de más). Devuelve null si no hay nada que revertir.
// No es el sobregiro de una reducción: con el turno, una REDUCCION no puede caer entre evaluar y escribir, y un rubro
// ya SOBREGIRADO no acepta asignaciones (CUPO).
export function reversoPorConcurrencia(e: Estado, v: Evento): Decision | null {
  if (v.tipo !== "ASIGNACION") return null;
  const t = tope(e, v.rubro);
  const comp = e.comprometido[v.rubro] ?? 0;
  if (comp <= t || !(e.asignaciones[v.id]?.monto > 0)) return null;
  const motivo = `otra escritura comprometió ${v.rubro} al mismo tiempo: tras registrar ${cop(v.monto)} el comprometido quedó en ` +
    `${cop(comp)} de un tope de ${cop(t)} (+${cop(comp - t)}); la asignación ${v.id} se revierte completa (CONCURRENCIA, ADR 0031)`;
  const base = { rubro: v.rubro, monto: e.asignaciones[v.id].monto, usuario: v.usuario, motivo, regla: "CONCURRENCIA",
    asignacion_id: v.id, proveedor_nit: v.proveedor_nit, actor_id: v.actor_id };
  return {
    aceptado: false, regla: "CONCURRENCIA", motivo,
    eventos: [
      { ...base, id: `${v.id}:reverso`, tipo: "LIBERACION" },
      { ...base, id: `${v.id}:concurrencia`, tipo: "RECHAZO", tipo_intentado: "ASIGNACION", aprobaciones: v.aprobaciones ?? [] },
    ],
  };
}

// Aplica los eventos aceptados al estado en memoria (lo usan los tests; el estado real se relee del libro).
export function aplicar(e: Estado, eventos: Evento[]): Estado {
  const n: Estado = { ...e, pesos: { ...e.pesos }, pesos_base: { ...e.pesos_base }, comprometido: { ...e.comprometido },
    sobregiro_aceptado: { ...e.sobregiro_aceptado }, asignaciones: { ...e.asignaciones }, facturas: { ...e.facturas }, actores: { ...e.actores } };
  const asig = (id = "") => (n.asignaciones[id] = { ...n.asignaciones[id] });
  for (const v of eventos) {
    if (v.tipo === "ADICION") n.total += v.monto;
    if (v.tipo === "REDUCCION") n.total -= v.monto;
    if ((v.tipo === "ADICION" || v.tipo === "REDUCCION") && v.actor_id && n.actores[v.actor_id])
      n.actores[v.actor_id] = { ...n.actores[v.actor_id], aportado: n.actores[v.actor_id].aportado + (v.tipo === "ADICION" ? v.monto : -v.monto) };
    if (v.tipo === "REPROGRAMACION" && v.pesos) {
      n.pesos = { ...v.pesos };
      n.pesos_base = v.detalle ? { ...JSON.parse(v.detalle).pesos_base } : { ...v.pesos };
    }
    if (v.tipo === "ASIGNACION") {
      n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) + v.monto;
      n.asignaciones[v.id] = { rubro: v.rubro, proveedor_nit: v.proveedor_nit ?? "", monto: v.monto, facturado: 0, causado: 0, pagado: 0, fecha: e.hoy };
    }
    if (v.tipo === "LIBERACION") {
      n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) - v.monto;
      asig(v.asignacion_id).monto -= v.monto;
    }
    if (v.tipo === "SOBREGIRO") {
      if (v.regla === "ACEPTADO") n.sobregiro_aceptado[v.rubro] = v.monto;
      else delete n.sobregiro_aceptado[v.rubro];
    }
    if (v.tipo === "FACTURA" && v.factura_id && v.detalle) {
      const c = JSON.parse(v.detalle) as { nit: string; numero: string; cufe: string; sha256: string; fecha?: string; items?: string[] };
      n.facturas[v.factura_id] = { asignacion_id: v.asignacion_id ?? "", nit: c.nit, numero: c.numero, cufe: c.cufe, sha256: c.sha256,
        total: v.monto, causado: 0, pagado: 0, receptores: [], fecha: c.fecha ?? "", items: c.items ?? [], cargada_por: v.usuario };
      asig(v.asignacion_id).facturado += v.monto;
    }
    if ((v.tipo === "RECIBIDO" || v.tipo === "PAGO") && v.factura_id) {
      const f = (n.facturas[v.factura_id] = { ...n.facturas[v.factura_id] });
      const a = asig(v.asignacion_id);
      if (v.tipo === "RECIBIDO") { f.causado += v.monto; a.causado += v.monto; f.receptores = [...f.receptores, v.usuario]; }
      else { f.pagado += v.monto; a.pagado += v.monto; }
    }
  }
  return n;
}

// ── Ciclo factura → recibido → pago (PARAMETROS §2 invariantes 2–4, §3 D1–D4, §4 sobreprecio, §6 constancia) ────────

const subtotal = (l: Pick<Linea, "cantidad" | "precio_unitario">) => Math.round(l.cantidad * l.precio_unitario);
const norm = (x: string) => x.trim().toUpperCase().replace(/\s+/g, "");
// D2 (PARAMETROS §3): el número se parte en tramos de letras y de dígitos; las letras van en mayúsculas y se pegan
// (el separador entre letras, o entre letras y dígitos, no distingue), cada tramo de dígitos pierde los ceros a la
// izquierda y dos tramos de dígitos seguidos quedan separados por «-». Así FE-1001 = FE1001 = «fe 001001» = FE-01001,
// pero FE-10-01 (FE-10-1) y FE-100-1 son números distintos (ADR 0008): borrar el separador entre dígitos juntaba
// facturas legítimas. Partir los dígitos de una factura ya cargada (FE-10-01 por FE-1001) no lo atrapa D2; lo atrapan
// D1 (el CUFE de la DIAN incluye el número) y D4 (mismo contenido).
export const normNumero = (x: string) => {
  let out = "", digito = false;
  for (const t of x.toUpperCase().match(/[A-Z]+|\d+/g) ?? []) {
    const d = t[0] >= "0" && t[0] <= "9";
    out += d ? (digito ? "-" : "") + t.replace(/^0+(?=\d)/, "") : t;
    digito = d;
  }
  return out;
};
const veces = (x: number) => `×${x.toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;
const firmaLinea = (l: Pick<Linea, "item" | "cantidad" | "precio_unitario">) => `${l.item}|${l.cantidad}|${l.precio_unitario}`;
const fechaValida = (x: string) => /^\d{4}-\d{2}-\d{2}$/.test(x) && !Number.isNaN(Date.parse(x));
const conTecho = (l: Linea): l is Linea & { techo: number } => typeof l.techo === "number" && l.techo > 0;

// Sobreprecio contra el precio techo del catálogo (PARAMETROS §4, referencia 3: límite de política con responsable y
// vigencia, sin prima ni z; CONTROL_PRECIOS). La mediana local y SECOP siguen alertando por db/queries/08 sin retener
// en la compuerta hasta cumplir las condiciones de evidencia de §13.
export function sobreprecios(e: Estado, lineas: Linea[] = []) {
  return lineas.filter(conTecho).flatMap((l) => {
    const ratio = l.precio_unitario / l.techo;
    const nivel = ratio > e.prm.sobreprecio_bloqueo ? "BLOQUEA" : ratio > e.prm.sobreprecio_alerta ? "ALERTA" : null;
    if (!nivel) return [];
    const umbral = nivel === "BLOQUEA" ? e.prm.sobreprecio_bloqueo : e.prm.sobreprecio_alerta;
    const texto = `${l.nombre ?? l.item} a ${cop(l.precio_unitario)}; techo ${cop(l.techo)} (+${Math.round(100 * (ratio - 1))} %)`;
    return [{ l, ratio, nivel, umbral, texto } as const];
  });
}

// Líneas de un ítem del catálogo sin precio techo vigente: no hay contra qué comparar (SIN_REFERENCIA, PARAMETROS §4).
const sinReferencia = (lineas: Linea[] = []) => lineas.filter((l) => !conTecho(l));

const alertaFactura = (factura_id: string, regla: string, nivel: Alerta["nivel"], detalle: string, valor = 1, umbral = 0, unidad = "", evidencia?: object): Alerta =>
  ({ regla, nivel, entidad_tipo: "FACTURA", entidad_id: factura_id, valor, umbral, unidad, detalle, evidencia: evidencia && JSON.stringify(evidencia) });

const alertasSinReferencia = (factura_id: string, lineas: Linea[]) => sinReferencia(lineas).map((l) => alertaFactura(factura_id, "SIN_REFERENCIA", "BLOQUEA",
  `${l.nombre ?? l.item} a ${cop(l.precio_unitario)}: el ítem no tiene precio techo vigente en el catálogo; el pago se retiene hasta revisión humana`,
  l.precio_unitario, 0, "COP", { linea: l.linea, item: l.item, precio: l.precio_unitario }));

// Referencia 2 (PARAMETROS §4): mediana de precios públicos del ítem. Alerta y nunca retiene: sin las condiciones de §13
// una cohorte de mercado no decide el pago (el techo del catálogo sí).
export function sobreprecioMercado(e: Pick<Estado, "prm">, lineas: Linea[]) {
  return lineas.filter((l) => l.mercado && l.mercado.mediana > 0 && l.precio_unitario / l.mercado.mediana > e.prm.sobreprecio_alerta).map((l) => {
    const ratio = l.precio_unitario / l.mercado!.mediana;
    return { l, ratio, texto: `${l.nombre ?? l.item} a ${cop(l.precio_unitario)}; mediana de ${l.mercado!.fuente} ${cop(l.mercado!.mediana)} ` +
      `(n = ${l.mercado!.n}, +${Math.round(100 * (ratio - 1))} %) > ${veces(e.prm.sobreprecio_alerta)}${ratio > e.prm.sobreprecio_bloqueo ? ": revisión recomendada" : ""}` };
  });
}

// Ítems de una factura agregados: por ítem, Σ cantidad e importe (Σ cantidad × precio). Partir una compra en varias
// líneas del mismo ítem no cambia el agregado. `items` del libro: «ítem|cantidad|precio» por línea.
type Agregado = Map<string, { cantidad: number; importe: number }>;
function agregar(items: string[]): Agregado {
  const m: Agregado = new Map();
  for (const x of items) {
    const [item, c, p] = x.split("|");
    const cantidad = Number(c), precio = Number(p);
    if (!item || !Number.isFinite(cantidad) || !Number.isFinite(precio)) continue;
    const a = m.get(item) ?? { cantidad: 0, importe: 0 };
    m.set(item, { cantidad: a.cantidad + cantidad, importe: a.importe + subtotal({ cantidad, precio_unitario: precio }) });
  }
  return m;
}
const cerca = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.max(Math.abs(a), Math.abs(b));

// D4 casi duplicado (PARAMETROS §3, misma regla que db/queries/07): mismo NIT, total dentro de ±dup_tolerancia_total,
// emisión dentro de ±dup_ventana_dias y al menos dup_similitud_items de ítems iguales. Ítem igual = mismo ítem del
// catálogo con Σ cantidad dentro de ±dup_tolerancia_cantidad y precio medio dentro de ±dup_tolerancia_precio (ADR 0008:
// $19.999 por $20.000 o 1.000 unidades partidas en dos líneas de 500 no esquivan la regla).
// similitud = |A ∩ B| / max(|A|, |B|), contando ítems distintos.
function casiDuplicado(e: Estado, nit: string, total: number, fecha: string, lineas: Linea[]) {
  const a = agregar(lineas.map(firmaLinea));
  for (const [id, f] of Object.entries(e.facturas)) {
    if (norm(f.nit) !== norm(nit) || !f.items.length || !fechaValida(f.fecha)) continue;
    const b = agregar(f.items);
    const iguales = [...a].filter(([item, x]) => {
      const y = b.get(item);
      return !!y && x.cantidad > 0 && y.cantidad > 0 && cerca(x.cantidad, y.cantidad, e.prm.dup_tolerancia_cantidad)
        && cerca(x.importe / x.cantidad, y.importe / y.cantidad, e.prm.dup_tolerancia_precio);
    }).length;
    const sim = iguales / Math.max(a.size, b.size, 1);
    const difTotal = Math.abs(total - f.total), difDias = Math.abs(dias(f.fecha, fecha));
    if (difTotal <= e.prm.dup_tolerancia_total * f.total && difDias <= e.prm.dup_ventana_dias && sim >= e.prm.dup_similitud_items)
      return { id, f, sim, difTotal, difDias };
  }
  return null;
}

// FACTURA: fecha de emisión entre la declaratoria y hoy; cada ítem en el catálogo; cuelga de una asignación existente
// del mismo proveedor (inv. 4); no repite CUFE, NIT+número normalizado ni archivo (D1–D3, decididos aquí, dentro del
// turno de la cola: dos cargas simultáneas de la misma factura no pasan las dos) y no lleva lo facturado de la
// asignación por encima de lo asignado (inv. 2). Sobreprecio, ítem sin techo y casi duplicado (D4) no rechazan la
// factura: quedan como alerta BLOQUEA y retienen el pago hasta que una resolución con dos firmas la libere.
function facturar(e: Estado, s: Extract<Solicitud, { tipo: "FACTURA" }>): Decision {
  const total = (s.lineas ?? []).reduce((a, l) => a + subtotal(l), 0);
  const a = e.asignaciones[s.asignacion_id];
  const base = { monto: total, asignacion_id: s.asignacion_id, factura_id: s.factura_id, proveedor_nit: s.nit, rubro: a?.rubro ?? "GLOBAL" };
  const mala = (s.lineas ?? []).find((l) => !(l.cantidad > 0) || !Number.isSafeInteger(l.precio_unitario) || l.precio_unitario <= 0 || !l.item);
  if (!s.lineas?.length || mala)
    return rechazo(s, "FACTURA", mala ? `línea ${mala.linea} inválida: cantidad ${mala.cantidad}, precio ${mala.precio_unitario}` : "la factura no trae líneas", base);
  if (!s.numero.trim() || !s.cufe.trim()) return rechazo(s, "FACTURA", "la factura electrónica exige número y CUFE", base);
  if (!fechaValida(s.fecha_emision ?? "")) return rechazo(s, "FECHA", `fecha de emisión inválida: «${s.fecha_emision ?? ""}» (AAAA-MM-DD)`, base);
  if (s.fecha_emision < e.declaratoria)
    return rechazo(s, "FECHA", `la factura ${s.numero} se emitió el ${s.fecha_emision}, antes de la declaratoria del ${e.declaratoria}: no es gasto de esta emergencia`, base);
  if (s.fecha_emision > e.hoy) return rechazo(s, "FECHA", `la factura ${s.numero} tiene fecha de emisión futura (${s.fecha_emision}; hoy es ${e.hoy})`, base);
  const fuera = s.lineas.filter((l) => l.en_catalogo !== true);
  if (fuera.length)
    return rechazo(s, "CATALOGO", `${fuera.map((l) => `línea ${l.linea}: «${l.item}»`).join(", ")} no está en el catálogo de la emergencia: ` +
      `sin ítem de catálogo no hay precio de referencia ni rubro`, base);
  if (!a) return rechazo(s, "I4", `la factura ${s.numero} no cuelga de ninguna asignación existente (${s.asignacion_id || "vacía"}): no hay factura sin reserva previa`, base);
  if (norm(s.nit) !== norm(a.proveedor_nit))
    return rechazo(s, "I4", `la factura es del NIT ${s.nit} y la asignación ${s.asignacion_id} es del proveedor ${a.proveedor_nit}`, base);

  const previas = Object.entries(e.facturas);
  const dup = (regla: string, f: [string, Factura] | undefined, que: string) => f && rechazo(s, regla,
    `${que}: la factura ${s.numero} repite ${regla === "D1" ? `el CUFE de la ${f[1].numero}` : regla === "D2" ? `NIT ${f[1].nit} + número ${f[1].numero}` : `el archivo de la ${f[1].numero}`} (${f[0]}), ya aceptada`,
    base, [alertaFactura(s.factura_id, regla, "BLOQUEA", `${que}: ${s.numero} repite ${f[1].numero} (${f[0]})`, 1, 0, "", { original: f[0] })]);
  const d = dup("D1", previas.find(([, f]) => norm(f.cufe) === norm(s.cufe)), "CUFE repetido")
    ?? dup("D2", previas.find(([, f]) => norm(f.nit) === norm(s.nit) && normNumero(f.numero) === normNumero(s.numero)), "Número + NIT repetido")
    ?? (s.sha256 ? dup("D3", previas.find(([, f]) => f.sha256 && f.sha256 === s.sha256), "Archivo idéntico") : undefined);
  if (d) return d;
  if (s.cufe_en_otra) {
    const o = s.cufe_en_otra;
    return rechazo(s, "D1", `CUFE repetido: la factura ${s.numero} repite el CUFE de la ${o.numero} (${o.factura_id}), ya aceptada en la emergencia ${o.emergencia_id}`,
      base, [alertaFactura(s.factura_id, "D1", "BLOQUEA", `CUFE repetido entre emergencias: ${s.numero} repite ${o.numero} (${o.factura_id}, ${o.emergencia_id})`, 1, 0, "",
        { original: o.factura_id, emergencia_original: o.emergencia_id })]);
  }

  if (a.facturado + total > a.monto)
    return rechazo(s, "I2", `facturado ${cop(a.facturado)} + esta factura ${cop(total)} = ${cop(a.facturado + total)} > asignado ${cop(a.monto)} en ${s.asignacion_id}`, base);

  const sp = sobreprecios(e, s.lineas);
  const alertas = sp.map((x) => alertaFactura(s.factura_id, "SOBREPRECIO", x.nivel, x.texto, Number(x.ratio.toFixed(4)), x.umbral, "x techo",
    { linea: x.l.linea, item: x.l.item, precio: x.l.precio_unitario, techo: x.l.techo, fuente: x.l.techo_fuente }));
  alertas.push(...alertasSinReferencia(s.factura_id, s.lineas));
  alertas.push(...sobreprecioMercado(e, s.lineas).map((x) => alertaFactura(s.factura_id, "SOBREPRECIO_MERCADO", "ALERTA", x.texto, Number(x.ratio.toFixed(4)),
    e.prm.sobreprecio_alerta, "x mediana", { linea: x.l.linea, item: x.l.item, precio: x.l.precio_unitario, mediana: x.l.mercado!.mediana, n: x.l.mercado!.n, fuente: x.l.mercado!.fuente })));
  const d4 = casiDuplicado(e, s.nit, total, s.fecha_emision, s.lineas);
  if (d4) alertas.push(alertaFactura(s.factura_id, "D4", "BLOQUEA",
    `Casi duplicado de ${d4.f.numero} (${d4.id}): total ${cop(total)} vs ${cop(d4.f.total)} (${(100 * d4.difTotal / Math.max(d4.f.total, 1)).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %), ` +
    `${d4.difDias} día(s) de diferencia, ${Math.round(100 * d4.sim)} % de ítems iguales`,
    Number(d4.sim.toFixed(4)), e.prm.dup_similitud_items, "similitud de ítems", { original: d4.id }));
  const retiene = alertas.filter((x) => x.nivel === "BLOQUEA");
  const avisos = alertas.filter((x) => x.nivel !== "BLOQUEA");
  const aviso = [
    ...retiene.map((x) => `pago retenido (${x.regla}): ${x.detalle}`),
    ...avisos.map((x) => `alerta: ${x.detalle}`),
  ];
  return {
    aceptado: true, regla: "", motivo: s.motivo, alertas,
    eventos: [{ id: s.id, tipo: "FACTURA", usuario: s.usuario, actor_id: s.actor_id, ...base,
      motivo: `Factura ${s.numero} de ${s.nit} por ${cop(total)} contra ${s.asignacion_id} (facturado ${cop(a.facturado + total)} de ${cop(a.monto)})` +
        (aviso.length ? ` · ${aviso.join("; ")}` : ""),
      detalle: JSON.stringify({ nit: s.nit, numero: s.numero, cufe: s.cufe, sha256: s.sha256 ?? "", fecha: s.fecha_emision, items: s.lineas.map(firmaLinea) }) }],
  };
}

// RECIBIDO: constancia mínima de §6 (quién = usuario de la sesión, cuándo = la compuerta, dónde, cantidades por línea y
// foto o firma). Causa solo lo recibido (nunca más de lo facturado) y alerta la diferencia. Una constancia por factura.
function recibir(e: Estado, s: Extract<Solicitud, { tipo: "RECIBIDO" }>): Decision {
  const f = e.facturas[s.factura_id];
  if (!f) return rechazo(s, "FACTURA", `no hay una factura aceptada ${s.factura_id || "(vacía)"}: sin factura no hay recibido`);
  const a = e.asignaciones[f.asignacion_id];
  const base = { rubro: a?.rubro ?? "GLOBAL", asignacion_id: f.asignacion_id, factura_id: s.factura_id, proveedor_nit: f.nit };
  if (f.receptores.length) return rechazo(s, "RECIBIDO", `la factura ${f.numero} ya tiene constancia de recibido (de ${f.receptores.join(", ")})`, base);
  const lineas = s.lineas ?? [];
  const faltan = [
    !s.lugar?.trim() && "dónde",
    !s.evidencia?.trim() && "foto o firma",
    ...lineas.filter((l) => !Number.isFinite(s.cantidades?.[l.linea]) || s.cantidades[l.linea] < 0).map((l) => `cantidad recibida de la línea ${l.linea}`),
  ].filter(Boolean);
  if (!lineas.length || faltan.length)
    return rechazo(s, "CONSTANCIA", `constancia incompleta (PARAMETROS §6): falta ${faltan.join(", ") || "líneas de la factura"}`, base);

  const por = lineas.map((l) => {
    const recibida = s.cantidades[l.linea];
    return { l, recibida, causa: subtotal({ cantidad: Math.min(recibida, l.cantidad), precio_unitario: l.precio_unitario }) };
  });
  const causado = por.reduce((x, p) => x + p.causa, 0);
  if (causado <= 0) return rechazo(s, "CONSTANCIA", `no se recibió nada de la factura ${f.numero}: no hay causado`, base);
  if (a && a.causado + causado > a.monto)
    return rechazo(s, "I2", `causado ${cop(a.causado)} + ${cop(causado)} > asignado ${cop(a.monto)} en ${f.asignacion_id}`, base);

  const faltantes = por.filter((p) => p.recibida < p.l.cantidad * (1 - e.prm.tolerancia_cantidad));
  const alertas = faltantes.map((p) => alertaFactura(s.factura_id, "CANTIDAD", "ALERTA",
    `${p.l.nombre ?? p.l.item}: facturadas ${p.l.cantidad}, recibidas ${p.recibida}; se causa ${cop(p.causa)} de ${cop(subtotal(p.l))}`,
    p.recibida / p.l.cantidad, 1 - e.prm.tolerancia_cantidad, "ratio"));
  return {
    aceptado: true, regla: "", motivo: s.motivo, alertas,
    eventos: [{ id: s.id, tipo: "RECIBIDO", monto: causado, usuario: s.usuario, actor_id: s.actor_id, municipio_dane: s.municipio_dane, ...base,
      motivo: `Recibido de ${f.numero} en ${s.lugar}: causa ${cop(causado)} de ${cop(f.total)}` +
        (faltantes.length ? ` · faltan ${faltantes.map((p) => `${p.l.cantidad - p.recibida} ${p.l.nombre ?? p.l.item}`).join(", ")}` : ""),
      detalle: JSON.stringify({ lugar: s.lugar, evidencia: s.evidencia, cantidades: s.cantidades }) }],
  };
}

// PAGO: exige recibido (inv. 3), que quien registró el recibido no pague (separación de funciones, R1), que el
// proveedor siga validado HOY (se relee al pagar: una sanción posterior a la asignación retiene el giro, S8), y que no
// haya retención sin resolver: línea sobre techo × sobreprecio_bloqueo, ítem sin techo vigente (SIN_REFERENCIA) o
// cualquier alerta BLOQUEA de la factura (D4, I6) que no esté RESUELTA. Una retención calculada sin alerta guardada (el
// techo cambió después de cargar la factura) crea su alerta, para que se pueda resolver. Sobre sobreprecio_alerta
// paga, pero deja la alerta.
function pagar(e: Estado, s: Extract<Solicitud, { tipo: "PAGO" }>): Decision {
  const f = e.facturas[s.factura_id];
  if (!f) return rechazo(s, "FACTURA", `no hay una factura aceptada ${s.factura_id || "(vacía)"}: no se paga lo que no se facturó`);
  const a = e.asignaciones[f.asignacion_id];
  const base = { rubro: a?.rubro ?? "GLOBAL", asignacion_id: f.asignacion_id, factura_id: s.factura_id, proveedor_nit: f.nit };
  if (f.causado === 0)
    return rechazo(s, "I3", `la factura ${f.numero} no tiene constancia de recibido (PENDIENTE_SOPORTE): no hay pago sin factura con recibido`, base);
  for (const receptor of f.receptores) {
    const r1 = conflictoFunciones({ tipo: "PAGO", factura_id: f.numero, receptor, pagador: s.usuario });
    if (r1) return rechazo(s, "R1", r1, base);
  }
  const p = s.proveedor;
  if (!p || (p.estado !== "VALIDADO" && p.estado !== "VALIDADO_CON_ALERTA"))
    return rechazo(s, "PROVEEDOR", `el proveedor ${f.nit} está ${p?.estado ?? "sin registro"} hoy: no se gira a un proveedor que dejó de estar validado ` +
      `después de la asignación (S8: sanciones, responsabilidad fiscal o antecedentes); pago retenido`, base);

  const alertas = s.alertas ?? [];
  const sp = sobreprecios(e, s.lineas);
  const caros = sp.filter((x) => x.nivel === "BLOQUEA");
  const sinRef = sinReferencia(s.lineas);
  const calculadas: { regla: string; texto: string; nuevas: Alerta[] }[] = [];
  if (caros.length) calculadas.push({ regla: "SOBREPRECIO", texto: `${caros.map((x) => x.texto).join("; ")} > límite ${veces(e.prm.sobreprecio_bloqueo)}`,
    nuevas: caros.map((x) => alertaFactura(s.factura_id, "SOBREPRECIO", "BLOQUEA", x.texto, Number(x.ratio.toFixed(4)), x.umbral, "x techo",
      { linea: x.l.linea, item: x.l.item, precio: x.l.precio_unitario, techo: x.l.techo, fuente: x.l.techo_fuente })) });
  if (sinRef.length) calculadas.push({ regla: "SIN_REFERENCIA",
    texto: `${sinRef.map((l) => `${l.nombre ?? l.item} a ${cop(l.precio_unitario)}`).join("; ")} sin precio techo vigente en el catálogo`,
    nuevas: alertasSinReferencia(s.factura_id, s.lineas ?? []) });
  for (const r of calculadas) {
    const suyas = alertas.filter((x) => x.regla === r.regla);
    if (suyas.length && suyas.every((x) => x.estado === "RESUELTA")) continue;
    const descartada = suyas.find((x) => x.estado === "DESCARTADA");
    return rechazo(s, r.regla, `${r.texto}: pago retenido hasta resolución autorizada` +
      (descartada ? ` (la alerta ${descartada.id} fue DESCARTADA: la factura no se paga)` : ""), base, suyas.length ? undefined : r.nuevas);
  }
  const bloqueo = alertas.find((x) => x.nivel === "BLOQUEA" && x.estado !== "RESUELTA");
  if (bloqueo) return rechazo(s, bloqueo.regla, `alerta ${bloqueo.regla} ${bloqueo.estado === "ABIERTA" ? "abierta" : "DESCARTADA"} sobre la factura ${f.numero}: ${bloqueo.detalle}` +
    (bloqueo.estado === "ABIERTA" ? "; pago retenido hasta resolución autorizada" : ""), base);
  const saldo = f.causado - f.pagado;
  if (s.monto > saldo)
    return rechazo(s, "I3", `pago ${cop(s.monto)} > causado sin pagar ${cop(saldo)} (causado ${cop(f.causado)}, pagado ${cop(f.pagado)})`, base);

  const avisos = sp.filter((x) => x.nivel === "ALERTA");
  const resueltas = alertas.filter((x) => x.nivel === "BLOQUEA" && x.estado === "RESUELTA");
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    alertas: avisos.map((x) => alertaFactura(s.factura_id, "SOBREPRECIO", "ALERTA", x.texto, Number(x.ratio.toFixed(4)), x.umbral, "x techo")),
    eventos: [{ id: s.id, tipo: "PAGO", monto: s.monto, usuario: s.usuario, actor_id: s.actor_id, ...base,
      motivo: `Giro de ${cop(s.monto)} por ${f.numero} (pagado ${cop(f.pagado + s.monto)} de ${cop(f.causado)} causado)` +
        (avisos.length ? ` · alerta: ${avisos.map((x) => x.texto).join("; ")}` : "") +
        (resueltas.length ? ` · retención liberada por resolución de ${resueltas.map((x) => `${x.regla} (${x.id})`).join(", ")}` : "") }],
  };
}

// RESOLVER_ALERTA (ADR 0007): la única salida de un pago retenido. Solo alertas BLOQUEA ABIERTAS de una factura
// aceptada; justificación escrita (motivo); aprobaciones_resolver_alerta firmas distintas, y quien cargó la factura no
// solicita ni firma la resolución de su propia alerta (R1). Append-only: la alerta no se edita, se escribe una versión
// nueva con estado RESUELTA (libera el pago) o DESCARTADA (se cierra sin liberar: la factura no se paga), y el libro
// registra el evento RESOLUCION con las firmas. Que el aprobador tenga rol APROBADOR lo verifica evaluar() contra
// Estado.aprobadores (roles_vigentes), además de la server action.
function resolverAlerta(e: Estado, s: Extract<Solicitud, { tipo: "RESOLVER_ALERTA" }>): Decision {
  const al = s.alerta;
  if (!al || al.id !== s.alerta_id) return rechazo(s, "ALERTA", `la alerta ${s.alerta_id || "(vacía)"} no existe en la emergencia`);
  const f = al.entidad_tipo === "FACTURA" ? e.facturas[al.entidad_id] : undefined;
  if (!f) return rechazo(s, "ALERTA", `la alerta ${al.regla} ${al.id} no es de una factura aceptada: no retiene ningún pago`);
  const extra = { rubro: e.asignaciones[f.asignacion_id]?.rubro ?? "GLOBAL", asignacion_id: f.asignacion_id, factura_id: al.entidad_id, proveedor_nit: f.nit };
  if (al.nivel !== "BLOQUEA") return rechazo(s, "ALERTA", `la alerta ${al.regla} de ${f.numero} es ${al.nivel}: no retiene el pago, no hay nada que resolver`, extra);
  if (al.estado !== "ABIERTA") return rechazo(s, "ALERTA", `la alerta ${al.regla} de ${f.numero} ya está ${al.estado}`, extra);
  if (s.resolucion !== "RESUELTA" && s.resolucion !== "DESCARTADA")
    return rechazo(s, "ALERTA", `resolución inválida: «${s.resolucion}» (RESUELTA o DESCARTADA)`, extra);
  if (!s.motivo.trim()) return rechazo(s, "JUSTIFICACION", `resolver la alerta ${al.regla} de ${f.numero} exige una justificación escrita`, extra);
  // R1: quien cargó la factura no participa en liberar su retención, ni como solicitante ni como aprobador (ADR 0008).
  if (s.usuario === f.cargada_por)
    return rechazo(s, "R1", `${s.usuario} cargó la factura ${f.numero} y no puede solicitar la resolución de su alerta ${al.regla}: ` +
      `la pide otro REVISOR_COMPRAS y la firma un APROBADOR`, extra);
  const propia = (s.aprobaciones ?? []).find((x) => x === f.cargada_por);
  if (propia) return rechazo(s, "R1", `${propia} cargó la factura ${f.numero} y no puede firmar la resolución de su alerta ${al.regla}`, extra);
  const hay = firmas(s.usuario, s.aprobaciones);
  if (hay < e.prm.aprobaciones_resolver_alerta)
    return rechazo(s, "FIRMAS", `resolver la alerta ${al.regla} de ${f.numero} exige ${e.prm.aprobaciones_resolver_alerta} firmas distintas, hay ${hay}`, extra);

  const quienes = [s.usuario, ...(s.aprobaciones ?? [])];
  const efecto = s.resolucion === "RESUELTA" ? "el pago se libera" : "la factura no se paga";
  let previa: object = {};
  try { previa = al.evidencia ? JSON.parse(al.evidencia) : {}; } catch { previa = { texto: al.evidencia }; }
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    alertas: [{ id: al.id, regla: al.regla, nivel: al.nivel, entidad_tipo: al.entidad_tipo, entidad_id: al.entidad_id, valor: al.valor, umbral: al.umbral,
      unidad: al.unidad, detalle: al.detalle, estado: s.resolucion, resuelta_por: quienes.join(","),
      evidencia: JSON.stringify({ ...previa, resolucion: { estado: s.resolucion, justificacion: s.motivo, firmas: quienes, evento: s.id } }) }],
    eventos: [{ id: s.id, tipo: "RESOLUCION", monto: 0, usuario: s.usuario, actor_id: s.actor_id, regla: al.regla, aprobaciones: s.aprobaciones ?? [], ...extra,
      motivo: `Alerta ${al.regla} de ${f.numero} ${s.resolucion} (${efecto}) con las firmas de ${quienes.join(" y ")}: ${s.motivo}`,
      detalle: JSON.stringify({ alerta_id: al.id, resolucion: s.resolucion }) }],
  };
}
