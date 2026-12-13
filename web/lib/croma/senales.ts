// Score del proveedor (PARAMETROS §5) desde las respuestas de Croma. Funciones puras: sin red ni ClickHouse.
// Probadas en test/croma.test.ts con respuestas grabadas. Solo se evalúan las señales que estas dos fuentes dan:
//   S1 antigüedad y S7 matrícula ← RUES (`rues/entity-by-nit`, 10 cr.)
//   S3 sin contratos y S8 sanciones SECOP ← SECOP (`secop/profile`, 1 cr.)
// S2, S4, S5 y S6 quedan «no evaluada» con el motivo (0 puntos, y la pantalla lo dice): no se inventan.
// S9 capacidad depende de la asignación: la evalúa la compuerta (compuerta.ts, capacidad()); aquí solo patrimonioDeRues().

import type { Patrimonio } from "../compuerta.ts";

// Nombre corto = el de croma_cache.endpoint / croma_llamadas.endpoint / proveedor_senales.croma_endpoint.
export const RUES = "rues/entity-by-nit";
export const PERFIL = "secop/profile";
export const ruta = (endpoint: string) => `/co/${endpoint}/v1`;

// Lo que se usa de cada respuesta (OpenAPI de Croma, RuesEntityData y SecopProfileData). El resto se guarda crudo
// en croma_cache y no se lee.
export type Rues = {
  found: boolean;
  entity?: {
    name?: string | null; registration_status?: string | null; registration_date?: string | null;
    last_renewed_year?: string | null; cancellation_date?: string | null; cancellation_reason?: string | null;
    registration_category?: string | null; updated_date?: string | null;
    primary_activity?: { code?: string | null; description?: string | null } | null;
  } | null;
  related_parties?: { document_type?: string | null; document_number?: string | null; name?: string | null; role?: string | null }[] | null;
  // Estados financieros reportados al renovar. `year` es el año de RENOVACIÓN: reporta el año fiscal anterior.
  financials?: { year?: string | null; equity?: number | null; total_assets?: number | null }[] | null;
};

// Patrimonio del último estado financiero de RUES para S9 (PARAMETROS §5): el del mayor año de renovación con
// `equity` numérico. null si RUES no trae ninguno (S9 queda «sin dato»). Un patrimonio ≤ 0 se devuelve tal cual: la
// compuerta lo trata como sin dato, porque la razón no se define, pero el número queda en el detalle.
export function patrimonioDeRues(rues: Rues | null | undefined, as_of: string | null = null): Patrimonio | null {
  const fs = (rues?.found ? rues.financials ?? [] : [])
    .map((f) => ({ anio: Number(f?.year), equity: f?.equity }))
    .filter((f): f is { anio: number; equity: number } => Number.isInteger(f.anio) && f.anio > 0 && typeof f.equity === "number" && Number.isFinite(f.equity));
  if (!fs.length) return null;
  const u = fs.reduce((a, b) => (b.anio > a.anio ? b : a));
  return { valor: Math.round(u.equity), anio_renovacion: u.anio, as_of };
}
export type Perfil = {
  as_of?: string | null; found: boolean;
  supplier?: {
    name?: string | null; address?: string | null; phone?: string | null; email?: string | null;
    legal_rep_name?: string | null; legal_rep_document?: string | null; legal_rep_document_type?: string | null;
  } | null;
  as_contractor?: {
    contracts?: number; sanctions?: number;
    sanction_records?: { entity?: string | null; resolution_number?: string | null; final_date?: string | null; published_date?: string | null }[];
  } | null;
};

export type PrmScore = {
  s1_dias: number; s1_puntos: number; s3_puntos: number; s7_puntos: number; s8_puntos: number;
  score_alerta_min: number; score_no_validado_min: number;
};
export const CLAVES_SCORE: (keyof PrmScore)[] = ["s1_dias", "s1_puntos", "s3_puntos", "s7_puntos", "s8_puntos", "score_alerta_min", "score_no_validado_min"];

export type Codigo = "S1" | "S2" | "S3" | "S4" | "S5" | "S6" | "S7" | "S8";
export type Senal = {
  codigo: Codigo; evaluada: boolean; disparada: boolean; puntos: number;
  valor: string; umbral: string; valor_num: number; umbral_num: number; unidad: string;
  fuente: string; croma_endpoint: string; as_of: string | null; detalle: string;
};
export type Estado = "VALIDADO" | "VALIDADO_CON_ALERTA" | "NO_VALIDADO";

const DIA = 86_400_000;
const fecha = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const miles = (n: number) => n.toLocaleString("es-CO");

// Año de renovación exigible hoy: la matrícula se renueva entre el 1 de enero y el 31 de marzo (Código de Comercio
// art. 33; PARAMETROS §5 «S7»). Hasta el 31 de marzo inclusive basta la del año anterior.
export function anioExigible(hoy: Date): number {
  const y = hoy.getUTCFullYear();
  return hoy.getUTCMonth() > 2 ? y : y - 1; // getUTCMonth: 0 = enero, 2 = marzo
}

const noEvaluada = (codigo: Codigo, motivo: string): Senal => ({
  codigo, evaluada: false, disparada: false, puntos: 0, valor: "", umbral: "", valor_num: 0, umbral_num: 0, unidad: "",
  fuente: "NO_EVALUADA", croma_endpoint: "", as_of: null, detalle: `No evaluada: ${motivo}`,
});

// Una señal por código S1–S8, en orden. `rues_as_of`: cuándo se consultó RUES (endpoint live: el dato es de ese momento).
export function evaluarSenales(a: {
  rues: Rues; perfil: Perfil; prm: PrmScore; declaratoria: string; hoy: Date; rues_as_of: string;
}): Senal[] {
  const { rues, perfil, prm } = a;
  const e = rues.found ? rues.entity ?? null : null;
  const perfilAsOf = perfil.as_of ?? null;
  const viaRues = `RUES vía Croma, al ${a.rues_as_of.slice(0, 10)}`;
  const viaSecop = `SECOP vía Croma${perfilAsOf ? `, al ${perfilAsOf.slice(0, 10)}` : ""}`;

  // S1: matrícula < s1_dias antes de la declaratoria (una matrícula posterior a la declaratoria también dispara).
  let s1: Senal;
  if (!e?.registration_date) s1 = noEvaluada("S1", rues.found ? "RUES no trae fecha de matrícula" : "el NIT no tiene matrícula en RUES (ver S7)");
  else {
    const dias = Math.round((fecha(a.declaratoria).getTime() - fecha(e.registration_date).getTime()) / DIA);
    const disparada = dias < prm.s1_dias;
    s1 = {
      codigo: "S1", evaluada: true, disparada, puntos: disparada ? prm.s1_puntos : 0,
      valor: e.registration_date.slice(0, 10), umbral: `< ${prm.s1_dias} días antes de la declaratoria ${a.declaratoria}`,
      valor_num: dias, umbral_num: prm.s1_dias, unidad: "dias", fuente: "RUES", croma_endpoint: RUES, as_of: a.rues_as_of,
      detalle: `Matrícula ${e.registration_date.slice(0, 10)}: ${miles(dias)} días ${dias >= 0 ? "antes" : "después"} de la declaratoria` +
        ` (${disparada ? "dispara" : "no dispara"}: umbral < ${prm.s1_dias} días) (${viaRues})`,
    };
  }

  // S7: matrícula cancelada / no ACTIVA, o renovada por última vez antes del año exigible. Sin matrícula: también dispara.
  let s7: Senal;
  const exigible = anioExigible(a.hoy);
  if (!rues.found || !e) {
    s7 = {
      codigo: "S7", evaluada: true, disparada: true, puntos: prm.s7_puntos, valor: "sin matrícula", umbral: "matrícula ACTIVA",
      valor_num: 0, umbral_num: exigible, unidad: "anio", fuente: "RUES", croma_endpoint: RUES, as_of: a.rues_as_of,
      detalle: `RUES no tiene matrícula mercantil para este NIT (${viaRues})`,
    };
  } else {
    const estado = (e.registration_status ?? "").trim().toUpperCase();
    const anio = Number(e.last_renewed_year ?? 0) || 0;
    const cancelada = estado !== "ACTIVA" || !!e.cancellation_date;
    const atrasada = anio < exigible;
    const disparada = cancelada || atrasada;
    const porque = cancelada
      ? `matrícula ${estado || "sin estado"}${e.cancellation_date ? ` desde ${e.cancellation_date}` : ""}${e.cancellation_reason ? ` (${e.cancellation_reason})` : ""}`
      : atrasada ? `renovada por última vez para ${anio || "ningún año"}; exigible ${exigible}` : `ACTIVA y renovada para ${anio} (exigible ${exigible})`;
    s7 = {
      codigo: "S7", evaluada: true, disparada, puntos: disparada ? prm.s7_puntos : 0,
      valor: `${estado || "?"} · renovada ${anio || "—"}`, umbral: `ACTIVA y renovada ≥ ${exigible}`,
      valor_num: anio, umbral_num: exigible, unidad: "anio", fuente: "RUES", croma_endpoint: RUES, as_of: a.rues_as_of,
      detalle: `${disparada ? "Dispara" : "No dispara"}: ${porque} (${viaRues})`,
    };
  }

  // S3 y S8 desde secop/profile. `found: false` = sin ningún registro en SECOP (0 contratos, 0 sanciones).
  const contratos = Number(perfil.as_contractor?.contracts ?? 0);
  const s3d = contratos === 0;
  const s3: Senal = {
    codigo: "S3", evaluada: true, disparada: s3d, puntos: s3d ? prm.s3_puntos : 0, valor: `${miles(contratos)} contratos`, umbral: "0 contratos",
    valor_num: contratos, umbral_num: 0, unidad: "contratos", fuente: "SECOP", croma_endpoint: PERFIL, as_of: perfilAsOf,
    detalle: `${s3d ? "Dispara" : "No dispara"}: ${miles(contratos)} contratos públicos firmados en SECOP I/II (${viaSecop})`,
  };

  const sanciones = Number(perfil.as_contractor?.sanctions ?? 0);
  const s8d = sanciones > 0;
  const primera = perfil.as_contractor?.sanction_records?.[0];
  const s8: Senal = {
    codigo: "S8", evaluada: true, disparada: s8d, puntos: s8d ? prm.s8_puntos : 0, valor: `${miles(sanciones)} sanciones`, umbral: "0 sanciones",
    valor_num: sanciones, umbral_num: 0, unidad: "sanciones", fuente: "SECOP", croma_endpoint: PERFIL, as_of: perfilAsOf,
    detalle: (s8d
      ? `Dispara: ${miles(sanciones)} multas o sanciones en SECOP${primera ? `, p. ej. ${primera.entity ?? "entidad sin nombre"} resolución ${primera.resolution_number ?? "s/n"}${primera.final_date ? ` en firme ${primera.final_date}` : ""}` : ""}`
      : "No dispara: sin multas ni sanciones en SECOP") +
      ` (${viaSecop}). Contraloría y Procuraduría no se consultaron en esta validación`,
  };

  return [
    s1,
    noEvaluada("S2", "falta la tabla CIIU → rubro; el CIIU de RUES queda guardado en el proveedor"),
    s3,
    noEvaluada("S4", "depende del monto pedido: se evalúa al asignar, no al validar"),
    noEvaluada("S5", "los vínculos con otros proveedores se calculan desde el registro propio (09_s5_vinculos)"),
    noEvaluada("S6", "depende de la asignación y del libro: se evalúa al asignar"),
    s7,
    s8,
  ];
}

export function decidir(senales: Senal[], prm: PrmScore): { score: number; estado: Estado } {
  const score = Math.min(100, senales.reduce((s, x) => s + x.puntos, 0)); // §5: el score se topa en 100
  const estado: Estado = score >= prm.score_no_validado_min ? "NO_VALIDADO" : score >= prm.score_alerta_min ? "VALIDADO_CON_ALERTA" : "VALIDADO";
  return { score, estado };
}

// ¿Se puede gastar `costo` créditos sin pasar el tope? Explicable en ambos casos.
export function presupuesto(gastado: number, costo: number, tope: number): { ok: boolean; motivo: string } {
  const despues = gastado + costo;
  return despues <= tope
    ? { ok: true, motivo: `gastaría ${costo} cr.: ${despues} de ${tope} (croma_creditos_tope_demo)` }
    : { ok: false, motivo: `tope de créditos: van ${gastado} de ${tope} (croma_creditos_tope_demo) y esta consulta cuesta ${costo}; no se llamó a Croma` };
}

// NIT para Croma: solo dígitos, sin dígito de verificación («900.123.456-7» → 900123456).
export function normalizarNit(entrada: string): string | null {
  const sinDv = entrada.trim().replace(/-\d$/, "");
  const d = sinDv.replace(/[.\s]/g, "");
  return /^\d{6,15}$/.test(d) ? d : null;
}
