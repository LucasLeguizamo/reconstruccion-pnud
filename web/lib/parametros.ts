// Validación de cambios de parámetros en vivo (PARAMETROS §16, ADR 0001). Funciones puras, sin ClickHouse ni cookies:
// la server action de /parametros les pasa los valores vigentes de la emergencia y la mayor versión existente.
// Probadas en test/parametros.test.ts. Los rangos de abajo son la tabla «Tipo y rango por unidad» de §16; si cambian
// allá, cambian acá en el mismo PR.
// Sin imports: /parametros/formularios.tsx (cliente) la usa; compuerta.ts (que trae node:crypto) importa de aquí, no al revés.

export type Vigente = { clave: string; valor_num: number; valor_txt: string; unidad: string; version_max: number };
export type Cambio = { clave: string; valor: string };
export type Fila = { clave: string; valor_num: number; unidad: string; version: number };
// Un error = la regla que no se cumplió, explicada con sus números. `umbral` es el límite con que se comparó (para la alerta P1).
export type ErrorP1 = { clave: string; pedido: string; valor: number | null; umbral: number | null; regla: string; mensaje: string };
export type Resultado = { ok: true; filas: Fila[] } | { ok: false; errores: ErrorP1[] };

type Rango = { tipo: "decimal" | "entero"; min?: number; minAbierto?: boolean; max?: number; texto: string };

// §16 «Tipo y rango por unidad».
const POR_UNIDAD: Record<string, Rango> = {
  ratio: { tipo: "decimal", min: 0, max: 1, texto: "decimal en [0, 1]" },
  COP: { tipo: "entero", min: 0, texto: "entero ≥ 0" },
  bool: { tipo: "entero", min: 0, max: 1, texto: "0 o 1" },
  puntos: { tipo: "entero", min: 0, max: 100, texto: "entero en [0, 100]" },
  firmas: { tipo: "entero", min: 2, texto: "entero ≥ 2 (una segunda firma exige al menos dos personas)" },
  veces: { tipo: "decimal", min: 1, minAbierto: true, texto: "decimal > 1" },
  z: { tipo: "decimal", min: 0, minAbierto: true, texto: "decimal > 0" },
  ...Object.fromEntries(["dias", "meses", "horas", "facturas", "contratos", "obs", "registros", "creditos", "compras", "reportes", "intentos", "minutos"]
    .map((u) => [u, { tipo: "entero", min: 1, texto: "entero ≥ 1" } satisfies Rango])),
};

// §16: multiplicadores sobre una referencia que la semilla rotula `ratio`. Se validan como factor ≥ 1 por clave
// (no por unidad): así el md, la semilla y la validación dicen lo mismo sin migrar la unidad.
export const FACTORES = ["sobreprecio_alerta", "sobreprecio_bloqueo", "prima_emergencia", "d6_tolerancia_necesidad"];
const FACTOR: Rango = { tipo: "decimal", min: 1, texto: "factor ≥ 1 (multiplicador sobre la referencia)" };

// §16 «Orden entre claves». `estricto`: a < b; si no, a ≤ b.
export const ORDEN: { a: string; b: string; estricto: boolean; seccion: string }[] = [
  { a: "umbral_alerta", b: "umbral_critico", estricto: true, seccion: "§2" },
  { a: "umbral_critico", b: "umbral_bloqueo", estricto: false, seccion: "§2" },
  { a: "sobreprecio_alerta", b: "sobreprecio_bloqueo", estricto: true, seccion: "§4" },
  { a: "z_alerta", b: "z_bloqueo", estricto: true, seccion: "§4" },
  { a: "score_alerta_min", b: "score_no_validado_min", estricto: true, seccion: "§5" },
];

// Decimal(18, 6) en `parametros.valor_num`.
const DECIMALES_MAX = 6;

// Por qué una clave no se cambia desde /parametros (null = editable).
export function noEditable(clave: string, unidad: string, valor_txt = ""): string | null {
  if (clave.startsWith("peso_inicial_") || clave === "rubro_reserva")
    return "los pesos de rubro se cambian con una REPROGRAMACION en el libro (§1), no aquí";
  // Una clave de texto vacía (gate_historial_reglas_firma = '') sigue siendo de texto: no cae en la validación numérica.
  if (valor_txt || AFLOJA_TEXTO.some((x) => x.clave === clave)) return "clave de texto: no se edita desde la pantalla";
  if (!FACTORES.includes(clave) && !POR_UNIDAD[unidad]) return `unidad «${unidad || "sin unidad"}» sin regla en PARAMETROS §16`;
  return null;
}

export const rango = (clave: string, unidad: string): Rango | null => (FACTORES.includes(clave) ? FACTOR : POR_UNIDAD[unidad] ?? null);
// Unidad que se muestra: los factores dicen «factor» aunque la semilla diga `ratio`.
export const unidadVisible = (clave: string, unidad: string) => (FACTORES.includes(clave) ? "factor" : unidad);

// Claves que conviene editar juntas porque tienen orden entre sí (umbral_alerta → las tres del semáforo).
export function grupo(clave: string): string[] {
  const g = new Set([clave]);
  for (let cambio = true; cambio; ) {
    cambio = false;
    for (const o of ORDEN)
      if ((g.has(o.a) || g.has(o.b)) && !(g.has(o.a) && g.has(o.b))) { g.add(o.a); g.add(o.b); cambio = true; }
  }
  const orden = ORDEN.flatMap((o) => [o.a, o.b]);
  return [...g].sort((x, y) => orden.indexOf(x) - orden.indexOf(y));
}

const fmt = (n: number) => String(n);

function leerValor(c: Cambio, r: Rango): { valor: number } | { error: string; umbral: number | null } {
  const t = c.valor.trim().replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(t)) return { error: `«${c.valor}» no es un número (${r.texto})`, umbral: null };
  if ((t.split(".")[1]?.length ?? 0) > DECIMALES_MAX) return { error: `admite hasta ${DECIMALES_MAX} decimales`, umbral: null };
  const v = Number(t);
  if (r.tipo === "entero" && !Number.isInteger(v)) return { error: `${t} debe ser ${r.texto}`, umbral: null };
  if (r.min !== undefined && (r.minAbierto ? v <= r.min : v < r.min)) return { error: `${t} debe ser ${r.texto}`, umbral: r.min };
  if (r.max !== undefined && v > r.max) return { error: `${t} debe ser ${r.texto}`, umbral: r.max };
  return { valor: v };
}

// Valida un lote de cambios contra los vigentes de la emergencia (todos o ninguno, §16). Devuelve las filas a insertar
// (version = mayor versión existente de la clave, en la emergencia o en el global, + 1) o la lista de errores.
export function validarCambios(vigentes: Vigente[], cambios: Cambio[], motivo: string): Resultado {
  const errores: ErrorP1[] = [];
  const por = new Map(vigentes.map((v) => [v.clave, v]));
  const err = (c: Cambio, regla: string, mensaje: string, valor: number | null = null, umbral: number | null = null) =>
    errores.push({ clave: c.clave, pedido: c.valor, valor, umbral, regla, mensaje });

  if (!motivo.trim())
    err({ clave: cambios.map((c) => c.clave).join(", "), valor: cambios.map((c) => c.valor).join(", ") }, "motivo obligatorio", "el motivo es obligatorio (§16)");
  if (!cambios.length) err({ clave: "", valor: "" }, "sin cambios", "no se pidió ningún cambio");

  const nuevos = new Map<string, number>();
  const vistas = new Set<string>();
  for (const c of cambios) {
    if (vistas.has(c.clave)) { err(c, "clave repetida", `${c.clave} viene dos veces en el mismo cambio`); continue; }
    vistas.add(c.clave);
    const v = por.get(c.clave);
    if (!v) { err(c, "clave inexistente", `${c.clave} no existe en parametros; las claves nuevas no se crean desde la pantalla (§16)`); continue; }
    const motivoNo = noEditable(v.clave, v.unidad, v.valor_txt);
    if (motivoNo) { err(c, "clave no editable", `${c.clave}: ${motivoNo}`); continue; }
    const r = rango(v.clave, v.unidad)!;
    const x = leerValor(c, r);
    if ("error" in x) {
      const n = Number(c.valor.trim().replace(",", "."));
      err(c, `rango ${unidadVisible(v.clave, v.unidad)}`, `${c.clave} ${x.error}`, Number.isFinite(n) ? n : null, x.umbral);
      continue;
    }
    nuevos.set(c.clave, x.valor);
  }
  // Orden entre claves con los vigentes combinados con los nuevos. Solo se revisan reglas que tocan una clave pedida.
  if (nuevos.size) {
    const val = (k: string) => nuevos.get(k) ?? (por.has(k) ? Number(por.get(k)!.valor_num) : undefined);
    for (const o of ORDEN) {
      if (!nuevos.has(o.a) && !nuevos.has(o.b)) continue;
      const a = val(o.a), b = val(o.b);
      if (a === undefined || b === undefined) continue;
      if (o.estricto ? a < b : a <= b) continue;
      const op = o.estricto ? "<" : "≤";
      const pedida = nuevos.has(o.a) ? o.a : o.b;
      const otra = pedida === o.a ? o.b : o.a;
      const c = cambios.find((x) => x.clave === pedida)!;
      const origen = (k: string) => (nuevos.has(k) ? "pedido" : "vigente");
      err(c, `orden ${o.a} ${op} ${o.b} (${o.seccion})`,
        `${o.a} ${fmt(a)} debe ser ${op} ${o.b} ${fmt(b)} (${o.a} ${origen(o.a)}, ${o.b} ${origen(o.b)})`,
        nuevos.get(pedida)!, val(otra)!);
    }
  }

  if (errores.length) return { ok: false, errores };
  return {
    ok: true,
    filas: [...nuevos].map(([clave, valor_num]) => {
      const v = por.get(clave)!;
      return { clave, valor_num, unidad: v.unidad, version: v.version_max + 1 };
    }),
  };
}

// Texto de un rechazo P1 para la UI y la alerta: «umbral_alerta 0.97 debe ser < umbral_critico 0.95».
export const explicarP1 = (errores: ErrorP1[]) => errores.map((e) => e.mensaje).join(" · ");

// ── Relajar un control exige segunda firma (PARAMETROS §16 «Qué afloja un control») ───────────────────────────
// Dirección en que cada clave AFLOJA el control. `patron` admite `*` (cualquier texto). Esta tabla es la de §16:
// test/parametros.test.ts la compara con el md y exige que toda clave sembrada editable esté aquí o en SIN_DIRECCION.
export type Afloja = { patron: string; afloja: "sube" | "baja"; porque: string };
export const AFLOJA: Afloja[] = [
  { patron: "umbral_alerta", afloja: "sube", porque: "más uso del rubro antes de avisar al coordinador" },
  { patron: "umbral_critico", afloja: "sube", porque: "más uso del rubro antes de exigir segunda aprobación" },
  { patron: "umbral_bloqueo", afloja: "sube", porque: "más uso del rubro antes de bloquear" },
  { patron: "monto_max_*", afloja: "sube", porque: "asignaciones más grandes por proveedor" },
  { patron: "dias_inscripcion_temprana", afloja: "sube", porque: "más días con el máximo por asignación temprano (el mayor)" },
  { patron: "sobreprecio_*", afloja: "sube", porque: "más sobreprecio antes de alertar o retener" },
  { patron: "prima_emergencia", afloja: "sube", porque: "referencia de precio más alta: más sobreprecio pasa" },
  { patron: "z_*", afloja: "sube", porque: "más desviación antes de alertar o retener" },
  { patron: "score_*", afloja: "sube", porque: "más riesgo de proveedor antes de alertar o rechazar" },
  { patron: "s*_puntos", afloja: "baja", porque: "cada señal de riesgo suma menos al score del proveedor" },
  { patron: "s1_dias", afloja: "baja", porque: "menos empresas cuentan como recién creadas (S1)" },
  { patron: "s4_multiplo", afloja: "sube", porque: "monto pedido más grande antes de disparar S4" },
  { patron: "s6_concentracion", afloja: "sube", porque: "más concentración del rubro antes de disparar S6" },
  { patron: "aprobaciones_*", afloja: "baja", porque: "menos firmas para operar" },
  { patron: "adicion_monto_segunda_firma", afloja: "sube", porque: "adiciones más grandes con una sola firma" },
  { patron: "dup_similitud_items", afloja: "sube", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "dup_tolerancia_*", afloja: "baja", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "dup_ventana_dias", afloja: "baja", porque: "menos facturas casi duplicadas retenidas" },
  { patron: "fracc_ventana_dias", afloja: "baja", porque: "menos asignaciones fraccionadas con segunda firma" },
  { patron: "fracc_min_facturas", afloja: "sube", porque: "hacen falta más facturas para alertar fraccionamiento" },
  { patron: "fracc_umbral_cop", afloja: "sube", porque: "más monto partido antes de alertar fraccionamiento" },
  { patron: "fracc_banda_debajo", afloja: "baja", porque: "banda «justo por debajo» más angosta: menos facturas cuentan" },
  { patron: "tolerancia_cantidad", afloja: "sube", porque: "faltantes más grandes en el recibido sin alerta" },
  { patron: "dias_max_sin_soporte", afloja: "sube", porque: "más días sin constancia de recibido antes de alertar" },
  { patron: "d6_ventana_dias", afloja: "baja", porque: "menos gasto duplicado entre actores detectado" },
  { patron: "d6_tolerancia_necesidad", afloja: "sube", porque: "más cantidad sobre la necesidad antes de alertar" },
  { patron: "ia_confianza_min_campo", afloja: "baja", porque: "menos campos extraídos van a revisión humana" },
  { patron: "croma_cache_ttl_horas", afloja: "sube", porque: "datos de RUES y SECOP más viejos al validar (una sanción reciente tarda más en verse)" },
  { patron: "croma_monto_controles_completos", afloja: "sube", porque: "menos proveedores con controles completos" },
  { patron: "oc_fracc_ventana_dias", afloja: "baja", porque: "menos fraccionamiento detectado en contratos observados" },
  { patron: "oc_fracc_min_contratos", afloja: "sube", porque: "hacen falta más contratos para alertar fraccionamiento" },
  { patron: "oc_concentracion", afloja: "sube", porque: "más concentración antes de alertar" },
  { patron: "oc_concentracion_min_contratos", afloja: "sube", porque: "menos entidades evaluadas por concentración" },
  { patron: "oc_dup_ventana_dias", afloja: "baja", porque: "menos contratos duplicados detectados" },
  { patron: "oc_dup_distancia_objeto", afloja: "baja", porque: "objetos tienen que ser más parecidos para alertar" },
  { patron: "oc_monto_multiplo", afloja: "sube", porque: "más monto antes de alertar C4" },
  { patron: "oc_monto_min_n", afloja: "sube", porque: "menos categorías con mediana para comparar" },
  { patron: "oc_monto_severidad_alta", afloja: "sube", porque: "menos alertas C4 se muestran primero" },
  { patron: "sim_ventana_dias", afloja: "baja", porque: "menos compras anteriores entran en la comparación de compra similar" },
  { patron: "sim_alerta_*", afloja: "sube", porque: "compras más parecidas antes de alertar" },
  { patron: "sim_fracc_ventana_dias", afloja: "baja", porque: "menos compras similares cuentan como fraccionamiento" },
  { patron: "sim_fracc_min_compras", afloja: "sube", porque: "hacen falta más compras similares para alertar fraccionamiento" },
  { patron: "otp_ttl_minutos", afloja: "sube", porque: "el código del SMS sirve por más tiempo" },
  { patron: "otp_intentos_max", afloja: "sube", porque: "más intentos para adivinar el código del SMS" },
  { patron: "reporte_campana_ventana_horas", afloja: "baja", porque: "menos reportes coordinados detectados" },
  { patron: "reporte_campana_min_reportes", afloja: "sube", porque: "hacen falta más reportes para sospechar una campaña" },
  { patron: "reporte_campana_cuentas_nuevas_dias", afloja: "baja", porque: "menos cuentas cuentan como recién creadas" },
  { patron: "reporte_campana_similitud_texto", afloja: "sube", porque: "los textos tienen que ser más parecidos para sospechar una campaña" },
  { patron: "evidencia_exif_max_horas", afloja: "sube", porque: "fotos más viejas pasan como evidencia reciente" },
  { patron: "ciudadano_registros_ip_dia", afloja: "sube", porque: "más cuentas (y más cruces de identidad fallidos) desde una misma red por día" },
  { patron: "ciudadano_cuentas_dispositivo", afloja: "sube", porque: "más cuentas desde un mismo dispositivo" },
  { patron: "evidencia_distancia_max_km", afloja: "sube", porque: "fotos tomadas más lejos del municipio del proyecto pasan sin marca" },
  { patron: "reportes_falsos_suspension", afloja: "sube", porque: "hacen falta más reportes falsos para suspender una cuenta" },
  { patron: "hallazgo_grave_confirmaciones", afloja: "baja", porque: "menos validadores distintos bastan para publicar un hallazgo grave" },
  { patron: "hallazgo_grave_reportes_independientes", afloja: "baja", porque: "menos reportes independientes bastan para publicar un hallazgo grave" },
  { patron: "pqrs_plazo_dias", afloja: "sube", porque: "la entidad tiene más días hábiles para responder una PQRS" },
  { patron: "vigia_hallazgos_dia", afloja: "baja", porque: "menos hallazgos se contrastan con la prensa cada día" },
  { patron: "vigia_ventana_dias", afloja: "baja", porque: "hallazgos más viejos dejan de buscarse en la prensa" },
  { patron: "vigia_busquedas_max", afloja: "baja", porque: "menos búsquedas por hallazgo encuentran menos noticias" },
  { patron: "vigia_noticias_dias", afloja: "baja", porque: "noticias más viejas del mismo proveedor quedan fuera" },
  { patron: "sync_tolerancia_valor", afloja: "sube", porque: "más diferencia de valor con SECOP sin alertar" },
  { patron: "aud_puntos_*", afloja: "baja", porque: "cada regla de auditoría suma menos al score del contrato" },
  { patron: "aud_nivel_*_min", afloja: "sube", porque: "hace falta más score para llegar a cada nivel de auditoría" },
  { patron: "aud_evidencia_vigencia_meses", afloja: "sube", porque: "más antigua puede ser la evidencia de RUES antes de pasar a `EVIDENCIA_VENCIDA` (A17, A27, A21)" },
  { patron: "aud_score_tope", afloja: "baja", porque: "el score de un contrato se corta antes" },
  { patron: "aud_*_desastre_meses", afloja: "sube", porque: "más contratos caben dentro de la vigencia del desastre (A4)" },
  { patron: "aud_plazo_max_dias", afloja: "sube", porque: "plazos más largos antes de A3" },
  { patron: "aud_adicion_max", afloja: "sube", porque: "adiciones más grandes antes de A1" },
  { patron: "aud_monto_percentil", afloja: "sube", porque: "más monto antes de A10" },
  { patron: "aud_matricula_min_dias", afloja: "baja", porque: "menos empresas cuentan como de matrícula reciente (A12)" },
  { patron: "aud_capacidad_multiplo", afloja: "sube", porque: "más adjudicado frente al patrimonio antes de A17" },
  { patron: "aud_capacidad_multiplo_grave", afloja: "sube", porque: "más adjudicado frente al patrimonio antes de A27" },
  { patron: "aud_experiencia_multiplo", afloja: "sube", porque: "contratos más grandes frente al historial antes de A15" },
  { patron: "aud_nomina_salto_min", afloja: "sube", porque: "hace falta un salto mayor de contratos de servicios por urgencia antes de A30" },
  { patron: "aud_proceso_sin_contrato_dias", afloja: "sube", porque: "un proceso tarda más en contar como sin contrato en A23 y A29" },
  { patron: "aud_publicidad_max_sin_contrato", afloja: "sube", porque: "una entidad tolera más procesos sin contrato antes de A29" },
  { patron: "aud_socio_participacion_min", afloja: "sube", porque: "menos socios cuentan como vínculo compartido en A16" },
  { patron: "aud_nomina_min_contratos_mes", afloja: "sube", porque: "hacen falta más contratos en el mes antes de A30" },
  { patron: "aud_smmlv_cop", afloja: "sube", porque: "más monto en contratación directa antes de A18" },
  { patron: "aud_pn_cuantia_min_cop", afloja: "sube", porque: "una persona natural puede firmar más monto antes de A32" },
  { patron: "amp_iva_max", afloja: "sube", porque: "referencia del Acuerdo Marco más alta: más sobreprecio pasa (A14)" },
  { patron: "proyeccion_alerta_dias", afloja: "baja", porque: "menos días de anticipación para avisar que un rubro se agota" },
  { patron: "sync_valor_atipico_factor", afloja: "sube", porque: "un contrato puede valer más veces la mediana de su clase sin alertar" },
  { patron: "sync_factura_dias", afloja: "sube", porque: "más días con una factura sin validar antes de alertar" },
  { patron: "sync_validaciones_max", afloja: "baja", porque: "menos proveedores sin antecedentes revisados con Croma en cada corrida" },
  { patron: "sync_solape_horas", afloja: "baja", porque: "menos margen para cambios que SECOP publica tarde" },
];
// Claves editables que no aflojan ningún control en una dirección: cambiarlas no pide segunda firma. Misma tabla en §16.
export const SIN_DIRECCION: { clave: string; porque: string }[] = [
  { clave: "reserva_absorbe_reducciones_primero", porque: "decide cómo se reparte un recorte, no cuánto control hay; bajar el tope de la reserva exige aprobaciones_reserva con o sin la regla" },
  { clave: "n_min_mediana_local", porque: "más bajo da referencias locales menos estables, más alto deja más ítems sin referencia (SIN_REFERENCIA retiene)" },
  { clave: "ventana_referencia_meses", porque: "más ancha suma precios viejos, más angosta deja más ítems sin referencia" },
  { clave: "croma_creditos_tope_demo", porque: "límite de gasto en Croma, no un control" },
  { clave: "croma_per_page", porque: "paginación" },
  { clave: "vigia_hora", porque: "a qué hora corre el vigía de prensa, no cuánto control hay" },
  { clave: "bog_ventana_dias", porque: "cuántos días de contratos de Bogotá se muestran a la ciudadanía; no decide ningún bloqueo" },
  { clave: "sim_peso_unspsc", porque: "reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay" },
  { clave: "sim_peso_objeto", porque: "reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay" },
  { clave: "sim_peso_items", porque: "reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay" },
  { clave: "proyeccion_ventana_dias", porque: "ventana del ritmo de gasto para proyectar el agotamiento; no decide ningún bloqueo" },
  { clave: "hist_valor_absurdo_cop", porque: "decide qué contrato sale de la línea base por error de digitación; no dispara ni retiene nada" },
  { clave: "hist_ref_min_obs", porque: "más bajo da líneas base menos estables, más alto deja más categorías sin referencia (`suficiente = 0`)" },
  { clave: "hist_ref_min_proveedores", porque: "idem, por diversidad de proveedores" },
  { clave: "hist_croma_presupuesto", porque: "límite de gasto en Croma del histórico, no un control" },
  { clave: "hist_procesos_croma_presupuesto", porque: "límite de gasto en Croma de la muestra de procesos, no un control" },
  { clave: "ciclo_croma_presupuesto", porque: "límite de gasto en Croma por ciclo de auditoría; lo que no entra queda NO_AUDITADO y a la vista, no limpio" },
  { clave: "aud_reputacion_croma_presupuesto", porque: "límite de gasto en Croma de la reputación de los contratistas, no un control (con menos, más contratistas quedan NO_AUDITADO, visibles)" },
  { clave: "aud_reputacion_cache_ttl_horas", porque: "cada cuánto se vuelve a pagar una consulta de la reputación, no un control" },
  { clave: "aud_reputacion_corrida_presupuesto", porque: "límite de gasto en Croma de una corrida nombrada de la reputación, no un control (lo que no entra queda NO_AUDITADO, visible)" },
  { clave: "aud_reputacion_historico_top_empresas", porque: "alcance de gasto en Croma de la reputación histórica, no un control (las que quedan fuera siguen NO_AUDITADO, visibles)" },
  { clave: "aud_reputacion_historico_croma_presupuesto", porque: "límite de gasto en Croma de la reputación de los contratistas históricos, no un control (con menos, más quedan NO_AUDITADO, visibles)" },
  { clave: "aud_regla_ruidosa_pct", porque: "solo marca en `v_tasa_regla` qué reglas no discriminan, no es un control" },
  { clave: "aud_nomina_base_meses", porque: "más larga suaviza la línea base de A30, más corta la vuelve sensible a meses atípicos" },
];
// Claves de texto de la compuerta (PARAMETROS §16 «Claves de texto»). No se editan desde /parametros: cambian por
// semilla o migración revisada, en el mismo PR que PARAMETROS.md. También aflojan en una dirección, que queda escrita
// aquí y en el md (test/parametros.test.ts compara las dos) para quien revise ese PR.
// gate_historial_reglas_firma (ADR 0033): «A32» o «A32, A17» → ["A32", "A17"]. Vacío → []. La compuerta la reexporta;
// libro.ts rechaza al leer un código que no tenga la forma A<n> (falla cerrado).
export const reglasFirma = (txt: string | undefined) => (txt ?? "").split(/[\s,;]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
// Orden de los niveles de auditoría, el mismo de NIVELES_AUDITORIA en compuerta.ts.
const NIVELES = ["SIN_HALLAZGOS", "BAJO", "MEDIO", "ALTO", "CRITICO"];

export type AflojaTexto = { clave: string; afloja: string; porque: string };
export const AFLOJA_TEXTO: AflojaTexto[] = [
  { clave: "gate_historial_nivel_min", afloja: "sube de nivel (MEDIO → ALTO → CRITICO)", porque: "menos contratistas con historial en SECOP piden segunda firma al asignarles (S10)" },
  { clave: "gate_historial_reglas_firma", afloja: "se quita una regla de la lista (o queda vacía)", porque: "un contrato con esa regla deja de pedir segunda firma por sí solo; con la lista vacía, una persona natural con un contrato de cuantía atípica (A32, nivel MEDIO) recibe la asignación con una sola firma" },
];

// Motivos por los que un cambio de una clave de texto afloja su control (vacío = no afloja o la clave no tiene dirección).
export function aflojamientoTexto(clave: string, antes: string, despues: string): string[] {
  const r = AFLOJA_TEXTO.find((x) => x.clave === clave);
  if (!r) return [];
  if (clave === "gate_historial_nivel_min") {
    const rango = (n: string) => NIVELES.indexOf(n);
    // Un nivel desconocido la compuerta lo lee como BAJO (falla cerrado): pasar a uno desconocido no afloja.
    return rango(despues) > rango(antes) && rango(antes) >= 0 ? [`${clave} sube de ${antes} a ${despues}: ${r.porque}`] : [];
  }
  const quitadas = reglasFirma(antes).filter((x) => !reglasFirma(despues).includes(x));
  return quitadas.length ? [`${clave} quita ${quitadas.join(", ")} («${antes}» → «${despues}»): ${r.porque}`] : [];
}

// Y además, sin importar la dirección: un cambio que deja umbral_critico = umbral_bloqueo (desaparece el tramo CRITICO).
export const IGUALDAD_AFLOJA = { a: "umbral_critico", b: "umbral_bloqueo" } as const;

const comoRegex = (patron: string) => new RegExp(`^${patron.split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
export const reglaAfloja = (clave: string): Afloja | undefined => AFLOJA.find((r) => comoRegex(r.patron).test(clave));

// Motivos por los que un cambio afloja un control (vacío = no afloja). `actuales` = vigentes de la emergencia,
// `nuevos` = solo las claves pedidas. Pura: la usan la server action (decide) y el formulario (abre la firma antes).
export function aflojamientos(actuales: Map<string, number>, nuevos: Map<string, number>): string[] {
  const out: string[] = [];
  for (const [clave, nuevo] of nuevos) {
    const r = reglaAfloja(clave), antes = actuales.get(clave);
    if (!r || antes === undefined) continue;
    if (r.afloja === "sube" ? nuevo > antes : nuevo < antes)
      out.push(`${clave} ${r.afloja} de ${fmt(antes)} a ${fmt(nuevo)}: ${r.porque}`);
  }
  const { a, b } = IGUALDAD_AFLOJA;
  if (nuevos.has(a) || nuevos.has(b)) {
    const va = nuevos.get(a) ?? actuales.get(a), vb = nuevos.get(b) ?? actuales.get(b);
    if (va !== undefined && vb !== undefined && va === vb)
      out.push(`${a} = ${b} = ${fmt(va)}: desaparece el tramo CRITICO (se pasa de ALERTA a BLOQUEADO sin segunda aprobación)`);
  }
  return out;
}
