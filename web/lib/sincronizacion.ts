// Sincronización con SECOP (PARAMETROS §25, ADR 0029). conciliar() es pura: cruza contratos observados (fuera del
// libro) con las asignaciones del libro por número de contrato SECOP y NIT, y devuelve un resultado por contrato.
// Nunca crea eventos en el libro: solo alerta y, si el contrato no está registrado, pone al proveedor en revisión.

export type ContratoSecop = { id_contrato: string; nit_entidad: string; proveedor_nit: string; valor: number; unspsc: string;
  objeto: string; fecha_firma: string; rubro_sugerido: string };
export type AsignacionLibro = { id: string; id_secop: string; proveedor_nit: string; rubro: string; monto: number };

export const RESULTADOS = ["OK", "NO_REGISTRADO", "FUERA_DE_RUBRO", "RUBRO_MAL_ASIGNADO", "SOBRECUPO", "DIFERENCIA_VALOR"] as const;
export type Resultado = (typeof RESULTADOS)[number];
export type Cruce = { id_contrato: string; proveedor_nit: string; resultado: Resultado; asignacion_id: string; rubro: string; detalle: string };

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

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
      if (!ctx.rubros.has(c.rubro_sugerido))
        out.push({ ...base, resultado: "FUERA_DE_RUBRO", asignacion_id: "",
          detalle: `contrato ${c.id_contrato} (${cop(c.valor)}, UNSPSC ${c.unspsc}) no corresponde a ningún rubro de la emergencia y no está en el libro` });
      else if (libre !== undefined && c.valor > libre)
        out.push({ ...base, resultado: "SOBRECUPO", asignacion_id: "",
          detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} no está en el libro y supera el disponible de ${c.rubro_sugerido} (${cop(libre)})` });
      else
        out.push({ ...base, resultado: "NO_REGISTRADO", asignacion_id: "",
          detalle: `contrato ${c.id_contrato} por ${cop(c.valor)} firmado ${c.fecha_firma.slice(0, 10)} no pasó por la compuerta: el proveedor ${c.proveedor_nit} queda en revisión` });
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
      out.push({ ...base, resultado: "DIFERENCIA_VALOR", asignacion_id: a.id, rubro: a.rubro,
        detalle: `SECOP ${cop(c.valor)} vs libro ${cop(a.monto)}: diferencia ${(100 * dif).toFixed(1)} % > ${(100 * ctx.sync_tolerancia_valor).toFixed(1)} %` });
      continue;
    }
    out.push({ ...base, resultado: "OK", asignacion_id: a.id, rubro: a.rubro, detalle: `conciliado con ${a.id}` });
  }
  return out;
}

// Resumen de una corrida para el tablero.
export const resumen = (cruces: Cruce[]) =>
  Object.fromEntries(RESULTADOS.map((r) => [r, cruces.filter((c) => c.resultado === r).length])) as Record<Resultado, number>;
