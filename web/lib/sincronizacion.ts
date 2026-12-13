// Sincronización con SECOP (PARAMETROS §25, ADR 0037). Todo aquí es puro: cruza contratos observados (fuera del libro)
// con las asignaciones del libro por número de contrato SECOP y NIT, y suma los hallazgos que no son de conciliación
// (valor atípico, antecedentes del proveedor, facturas). Nunca crea eventos en el libro: solo alerta y, si el contrato
// no está registrado, pone al proveedor en revisión.

export type ContratoSecop = { id_contrato: string; nit_entidad: string; proveedor_nit: string; valor: number; unspsc: string;
  objeto: string; fecha_firma: string; rubro_sugerido: string; rubro_por?: string; entidad?: string; proveedor?: string; estado?: string;
  valor_facturado?: number; valor_pagado?: number; url?: string; fuente?: string };
export type AsignacionLibro = { id: string; id_secop: string; proveedor_nit: string; rubro: string; monto: number };

export const RESULTADOS = ["OK", "NO_REGISTRADO", "FUERA_DE_RUBRO", "RUBRO_MAL_ASIGNADO", "SOBRECUPO", "DIFERENCIA_VALOR",
  "VALOR_ATIPICO", "ANTECEDENTES", "FACTURADO_SIN_SOPORTE", "FACTURA_PENDIENTE"] as const;
export type Resultado = (typeof RESULTADOS)[number];
export type Cruce = { id_contrato: string; proveedor_nit: string; resultado: Resultado; asignacion_id: string; rubro: string; detalle: string;
  valor?: number; umbral?: number; unidad?: string };

// Qué dice cada resultado y qué pasa después (panel de sincronización y tablero público).
export const QUE_ES: Record<Resultado, string> = {
  OK: "verificado contra SECOP: número, NIT, rubro y valor coinciden con el libro",
  NO_REGISTRADO: "contrato sin control previo: no pasó por la compuerta y el proveedor queda en revisión",
  FUERA_DE_RUBRO: "el objeto no corresponde a ningún rubro de la emergencia",
  RUBRO_MAL_ASIGNADO: "el libro lo cargó a un rubro distinto al que indica su objeto",
  SOBRECUPO: "su valor supera el disponible del rubro",
  DIFERENCIA_VALOR: "el valor en SECOP no coincide con el registrado en la plataforma",
  VALOR_ATIPICO: "valor muy por encima de contratos de la misma clase UNSPSC",
  ANTECEDENTES: "el proveedor tiene antecedentes o no está habilitado",
  FACTURADO_SIN_SOPORTE: "SECOP reporta más facturado que las facturas validadas en el libro",
  FACTURA_PENDIENTE: "factura cargada que sigue sin validar o sin constancia de recibido",
};

// Qué decide el validador sobre un hallazgo (la alerta queda con la decisión, quién y por qué).
export const DECISIONES_SYNC = {
  REGISTRAR: "registrar en la plataforma: el gasto pasa por la compuerta",
  ESCALAR: "escalar a la Contraloría",
  DESCARTAR: "descartar: no corresponde a esta emergencia",
} as const;
export type DecisionSync = keyof typeof DECISIONES_SYNC;

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

// Huella de lo que se evaluó de un contrato (incluye el rubro clasificado): si no cambia, la próxima corrida no lo
// vuelve a evaluar ni a alertar.
export const huella = (c: ContratoSecop) => [c.valor, c.valor_facturado ?? 0, c.valor_pagado ?? 0, c.estado ?? "", c.rubro_sugerido].join("|");

// `disponible`: cupo por rubro hoy (para decir si un contrato no registrado cabría o sería sobrecupo).
// `rubros`: rubros de la emergencia (un rubro sugerido fuera de esta lista = fuera de rubro).
export function conciliar(contratos: ContratoSecop[], asignaciones: AsignacionLibro[], ctx: {
  entidades: Set<string>; rubros: Set<string>; disponible: Record<string, number>; sync_tolerancia_valor: number;
}): Cruce[] {
  const porSecop = new Map(asignaciones.filter((a) => a.id_secop).map((a) => [a.id_secop, a]));
  const out: Cruce[] = [];
  for (const c of contratos) {
    if (!ctx.entidades.has(c.nit_entidad)) continue; // filtro por entidades de la emergencia
    const base = { id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit, rubro: c.rubro_sugerido };
    const a = porSecop.get(c.id_contrato);
    if (!a) {
      const libre = ctx.disponible[c.rubro_sugerido];
      const pagado = c.valor_pagado ? `; SECOP reporta ${cop(c.valor_pagado)} pagado` : "";
      const por = c.rubro_por ? ` (rubro ${c.rubro_sugerido} por ${c.rubro_por})` : "";
      if (!ctx.rubros.has(c.rubro_sugerido))
        out.push({ ...base, resultado: "FUERA_DE_RUBRO", asignacion_id: "",
          detalle: `contrato ${c.id_contrato} (${cop(c.valor)}, UNSPSC ${c.unspsc || "sin código"}) no corresponde a ningún rubro de la emergencia` +
            `${c.rubro_por ? `: ${c.rubro_por}` : ": ni su código UNSPSC ni su objeto indican un rubro"} y no está en el libro${pagado}` });
      else if (libre !== undefined && c.valor > libre)
        out.push({ ...base, resultado: "SOBRECUPO", asignacion_id: "", valor: c.valor, umbral: libre, unidad: "COP",
          detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} no está en el libro y supera el disponible de ${c.rubro_sugerido} (${cop(libre)})${por}${pagado}` });
      else
        out.push({ ...base, resultado: "NO_REGISTRADO", asignacion_id: "", valor: c.valor, unidad: "COP",
          detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} firmado ${c.fecha_firma.slice(0, 10)} no pasó por la compuerta${por}: el proveedor ${c.proveedor_nit} queda en revisión${pagado}` });
      continue;
    }
    if (a.proveedor_nit !== c.proveedor_nit) {
      out.push({ ...base, resultado: "NO_REGISTRADO", asignacion_id: a.id,
        detalle: `el contrato ${c.id_contrato} es de ${c.proveedor_nit} y la asignación ${a.id} de ${a.proveedor_nit}` });
      continue;
    }
    if (c.rubro_sugerido && c.rubro_sugerido !== "OTRO" && c.rubro_sugerido !== a.rubro) {
      out.push({ ...base, resultado: "RUBRO_MAL_ASIGNADO", asignacion_id: a.id, rubro: a.rubro,
        detalle: `por UNSPSC ${c.unspsc} el contrato es de ${c.rubro_sugerido} y se asignó en ${a.rubro}` });
      continue;
    }
    const dif = a.monto ? Math.abs(c.valor - a.monto) / a.monto : 1;
    if (dif > ctx.sync_tolerancia_valor) {
      out.push({ ...base, resultado: "DIFERENCIA_VALOR", asignacion_id: a.id, rubro: a.rubro, valor: dif, umbral: ctx.sync_tolerancia_valor, unidad: "ratio",
        detalle: `SECOP ${cop(c.valor)} vs libro ${cop(a.monto)}: diferencia ${(100 * dif).toFixed(1)} % > ${(100 * ctx.sync_tolerancia_valor).toFixed(1)} %` });
      continue;
    }
    out.push({ ...base, resultado: "OK", asignacion_id: a.id, rubro: a.rubro, detalle: `conciliado con ${a.id}` });
  }
  return out;
}

// Valor atípico: total del contrato contra la mediana de los contratos de la misma clase UNSPSC (6 dígitos) en la
// ventana de referencia. Sin n mínimo no se compara (no hay referencia, no hay alerta).
export function valorAtipico(c: ContratoSecop, ref: { mediana: number; n: number } | undefined,
  p: { sync_valor_atipico_factor: number; n_min_mediana_local: number }): Cruce | null {
  if (!ref || ref.n < p.n_min_mediana_local || ref.mediana <= 0) return null;
  const razon = c.valor / ref.mediana;
  if (razon <= p.sync_valor_atipico_factor) return null;
  return { id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit, resultado: "VALOR_ATIPICO", asignacion_id: "", rubro: c.rubro_sugerido,
    valor: razon, umbral: p.sync_valor_atipico_factor, unidad: "ratio",
    detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} es ${razon.toFixed(1)} veces la mediana (${cop(ref.mediana)}) de ${ref.n} contratos de la clase UNSPSC ${c.unspsc.slice(0, 6)} (alerta desde ${p.sync_valor_atipico_factor} veces)` };
}

// Lo que la plataforma ya sabe del proveedor: estado en proveedores (Croma), estado del registro de la empresa y
// señales S abiertas.
export type Antecedente = { estado: string; score: number | null; senales: string[]; registro: string };

export function antecedentes(c: ContratoSecop, a: Antecedente | undefined): Cruce | null {
  if (!a) return null;
  const motivos: string[] = [];
  if (a.estado === "NO_VALIDADO") motivos.push(`no validado por antecedentes${a.score !== null ? ` (score ${a.score})` : ""}`);
  else if (a.estado === "VALIDADO_CON_ALERTA" && a.senales.length) motivos.push(`validado con alerta: ${a.senales.slice(0, 3).join("; ")}`);
  if (a.registro === "INVALIDA" || a.registro === "RECHAZADA") motivos.push(`registro de la empresa ${a.registro === "INVALIDA" ? "inválido" : "rechazado"}`);
  if (!motivos.length) return null;
  return { id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit, resultado: "ANTECEDENTES", asignacion_id: "", rubro: c.rubro_sugerido,
    valor: a.score ?? 0, unidad: "puntos",
    detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} con ${c.proveedor ?? c.proveedor_nit} (NIT ${c.proveedor_nit}): ${motivos.join(" · ")}` };
}

// SECOP dice que el contrato ya facturó más de lo que la compuerta validó para su asignación: hay facturas que no
// pasaron por la plataforma.
export function facturadoSinSoporte(c: ContratoSecop, asignacion_id: string, facturado_libro: number, tolerancia: number): Cruce | null {
  const secop = c.valor_facturado ?? 0;
  if (!asignacion_id || secop <= 0) return null;
  const exceso = secop - facturado_libro;
  if (exceso <= tolerancia * Math.max(c.valor, 1)) return null;
  return { id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit, resultado: "FACTURADO_SIN_SOPORTE", asignacion_id, rubro: c.rubro_sugerido,
    valor: exceso, umbral: tolerancia * c.valor, unidad: "COP",
    detalle: `SECOP reporta ${cop(secop)} facturado en ${c.id_contrato} y el libro solo validó ${cop(facturado_libro)} para ${asignacion_id}: ${cop(exceso)} en facturas sin validar` };
}

export type FacturaLibro = { id: string; asignacion_id: string; nit: string; numero: string; total: number; estado: string; dias: number };

// Facturas del libro que siguen sin validar (CARGADA: sin decisión de la compuerta) o sin constancia de recibido
// (PENDIENTE_SOPORTE) después de `sync_factura_dias`.
export function facturasPendientes(facturas: FacturaLibro[], sync_factura_dias: number): Cruce[] {
  return facturas.filter((f) => (f.estado === "CARGADA" || f.estado === "PENDIENTE_SOPORTE") && f.dias > sync_factura_dias).map((f) => ({
    id_contrato: f.id, proveedor_nit: f.nit, resultado: "FACTURA_PENDIENTE" as const, asignacion_id: f.asignacion_id, rubro: "",
    valor: f.dias, umbral: sync_factura_dias, unidad: "dias",
    detalle: `factura ${f.numero} de ${f.nit} por ${cop(f.total)} lleva ${f.dias} días ${f.estado === "CARGADA" ? "sin validar en la compuerta" : "validada pero sin constancia de recibido"} (alerta desde ${sync_factura_dias} días)` }));
}

// Resumen de una corrida para el tablero.
export const resumen = (cruces: Cruce[]) =>
  Object.fromEntries(RESULTADOS.map((r) => [r, cruces.filter((c) => c.resultado === r).length])) as Record<Resultado, number>;
