// Reglas puras de los proyectos y de los controles sobre validadores (PARAMETROS §26). Sin ClickHouse ni sesión:
// las usan las acciones de /tenant/proyectos y se prueban en test/validadores.test.ts.
import { createHash, createHmac } from "node:crypto";

// Copia de PARAMETROS.md §26 (la tabla del md es la fuente).
export const CONTROLES = {
  justificacion_min_caracteres: 15,
  firmas_excepcion: 2,
  firmas_desbloqueo: 2,
  auditoria_muestra: 0.1,
  patron_descarte_min_casos: 3,
  patron_limite_cupo: 0.95,
  horario_desde: 6,
  horario_hasta: 20,
  zona_horaria_offset: -5,
} as const;

export const ESTADOS = ["RADICADO", "EN_REVISION", "OBSERVADO", "APROBADO", "EN_EJECUCION", "FINALIZADO", "PAGO_AUTORIZADO", "CERRADO",
  "BLOQUEADO", "RECHAZADO"] as const;
export type EstadoProyecto = (typeof ESTADOS)[number];
export const DESCARTES: EstadoProyecto[] = ["RECHAZADO", "BLOQUEADO", "OBSERVADO"];
export const CERRADOS: EstadoProyecto[] = ["CERRADO", "RECHAZADO"];

const PASOS: Record<EstadoProyecto, EstadoProyecto[]> = {
  RADICADO: ["EN_REVISION", "RECHAZADO"],
  EN_REVISION: ["APROBADO", "OBSERVADO", "BLOQUEADO", "RECHAZADO"],
  OBSERVADO: ["EN_REVISION", "RECHAZADO"],
  APROBADO: ["EN_EJECUCION", "BLOQUEADO"],
  EN_EJECUCION: ["FINALIZADO", "PAGO_AUTORIZADO", "BLOQUEADO"],
  FINALIZADO: ["PAGO_AUTORIZADO", "OBSERVADO", "BLOQUEADO"],
  PAGO_AUTORIZADO: ["CERRADO"],
  CERRADO: [],
  BLOQUEADO: ["EN_REVISION", "RECHAZADO"],
  RECHAZADO: [],
};
// Estados que avanzan el proyecto hacia el giro: con un bloqueo automático vigente exigen dos firmas.
const AVANZA: EstadoProyecto[] = ["EN_REVISION", "APROBADO", "EN_EJECUCION", "FINALIZADO", "PAGO_AUTORIZADO", "CERRADO"];

export type ProyectoRegla = { estado: EstadoProyecto; excepcion: string; bloqueos: string[] };

export const siguientes = (p: ProyectoRegla): EstadoProyecto[] =>
  PASOS[p.estado].filter((a) => !(p.estado === "EN_EJECUCION" && a === "PAGO_AUTORIZADO" && p.excepcion !== "APROBADA"));

// null si el paso vale; si no, el motivo. `firmas` = personas distintas que firman (quien decide + segundas firmas).
export function transicion(p: ProyectoRegla, a: EstadoProyecto, firmas: number): string | null {
  if (!PASOS[p.estado].includes(a)) return `un proyecto ${p.estado} no pasa a ${a}`;
  if (p.estado === "EN_EJECUCION" && a === "PAGO_AUTORIZADO" && p.excepcion !== "APROBADA")
    return "autorizar el pago antes de finalizar exige una excepción de pago rápido aprobada por dos entidades";
  const retenido = p.estado === "BLOQUEADO" || p.bloqueos.length > 0;
  if (retenido && AVANZA.includes(a) && firmas < CONTROLES.firmas_desbloqueo)
    return `el proyecto está retenido por bloqueo automático (${p.bloqueos.join("; ") || "bloqueado"}): avanzar exige ` +
      `${CONTROLES.firmas_desbloqueo} firmas de entidades distintas; hay ${firmas}`;
  return null;
}

// Separación de funciones (control 11): el pago lo autoriza Pagos, y nunca alguien que decidió sobre el proyecto
// (validador asignado o quien lo movió de columna) ni quien firmó su excepción de pago rápido.
export function separacionPago(usuario: string, p: { validador: string; excepcion_firmas: string[] }, decisores: string[]): string | null {
  if (usuario === p.validador || decisores.includes(usuario))
    return `${usuario} validó este proyecto: quien valida no autoriza el pago (separación de funciones)`;
  if (p.excepcion_firmas.includes(usuario))
    return `${usuario} firmó la excepción de pago rápido de este proyecto: no puede autorizar también el pago`;
  return null;
}

export function justificacionValida(j: string): string | null {
  return j.trim().length < CONTROLES.justificacion_min_caracteres
    ? `toda decisión exige una justificación de al menos ${CONTROLES.justificacion_min_caracteres} caracteres` : null;
}

// ── Asignación al azar con rotación por rubro y zona ──────────────────────────────────────────────────────────
export type Candidato = { id: string; carga: number; conflicto: string };
export type Asignacion = { id: string; motivo: string };

// Entre los validadores sin conflicto ni exclusión, se queda con los de menor carga abierta en el mismo rubro y zona
// (rotación) y elige uno al azar (`azar` en [0, 1)). Sin candidatos: id vacío y el proyecto queda RADICADO.
export function elegirValidador(cs: Candidato[], azar: number, excluir: string[], donde: string): Asignacion {
  const conflicto = cs.filter((c) => c.conflicto);
  const elegibles = cs.filter((c) => !c.conflicto && !excluir.includes(c.id));
  if (!elegibles.length)
    return { id: "", motivo: `sin validador habilitado: ${cs.length} con rol, ${conflicto.length} con conflicto de interés, ${excluir.length} excluidos` };
  const min = Math.min(...elegibles.map((c) => c.carga));
  const pool = elegibles.filter((c) => c.carga === min).sort((a, b) => a.id.localeCompare(b.id));
  const id = pool[Math.min(pool.length - 1, Math.floor(azar * pool.length))].id;
  return { id, motivo: `al azar entre ${pool.length} de ${elegibles.length} validadores habilitados con la menor carga (${min} casos abiertos en ${donde})` +
    (conflicto.length ? `; ${conflicto.length} excluido(s) por conflicto de interés` : "") + (excluir.length ? `; ${excluir.length} excluido(s) por rotación` : "") };
}

// ── Conflicto de interés automático ─────────────────────────────────────────────────────────────────────────
export type Vinculado = { documento: string; rol: string; nombre: string };
export type Hallazgo = { fuente: "RUES" | "SECOP" | "SIGEP" | "PEP"; texto: string; bloquea: boolean; simulada: boolean };
export type Externos = {
  secop: { nits: string[]; simulada: boolean }; // NITs con los que el validador (persona) contrató o pujó en SECOP
  sigep: { servidores: Record<string, string>; simulada: boolean }; // documento de vinculado → entidad donde es servidor
  pep: { documentos: string[]; simulada: boolean }; // vinculados que son personas expuestas políticamente
};

export function conflictoValidador(v: { id: string; documento: string; entidad: string }, empresa: { nit: string; vinculados: Vinculado[] },
  x: Externos): Hallazgo[] {
  const out: Hallazgo[] = [];
  const doc = v.documento.replace(/\D/g, "");
  const propio = doc ? empresa.vinculados.find((p) => p.documento.replace(/\D/g, "") === doc) : undefined;
  if (propio) out.push({ fuente: "RUES", bloquea: true, simulada: false,
    texto: `${v.id} figura como ${propio.rol.toLowerCase()} de la empresa ${empresa.nit} en la Cámara de Comercio (RUES)` });
  if (x.secop.nits.includes(empresa.nit))
    out.push({ fuente: "SECOP", bloquea: true, simulada: x.secop.simulada, texto: `${v.id} tiene contratos o pujas con la empresa ${empresa.nit} en SECOP` });
  for (const p of empresa.vinculados) {
    const ent = x.sigep.servidores[p.documento];
    if (ent && v.entidad && ent.toUpperCase() === v.entidad.toUpperCase())
      out.push({ fuente: "SIGEP", bloquea: true, simulada: x.sigep.simulada,
        texto: `${p.rol.toLowerCase()} de la empresa es servidor de ${ent}, la misma entidad de ${v.id}` });
  }
  return out;
}

// Riesgo de la empresa (no de un validador): vinculados que son personas expuestas políticamente. Alerta, no bloquea.
export const vinculadosPep = (empresa: { vinculados: Vinculado[] }, x: Pick<Externos, "pep">): Hallazgo[] =>
  empresa.vinculados.filter((p) => x.pep.documentos.includes(p.documento))
    .map((p) => ({ fuente: "PEP", bloquea: false, simulada: x.pep.simulada, texto: `${p.rol.toLowerCase()} de la empresa (${p.nombre}) es persona expuesta políticamente` }));

// ── Detección de patrones sobre las decisiones ──────────────────────────────────────────────────────────────
export type DecisionValidador = { proyecto_id: string; validador: string; contratista: string; a_estado: string; ts: string; monto: number; disponible: number };
export type Patron = { regla: "DESCARTE_TOTAL" | "LIMITE_CUPO" | "HORARIO"; validador: string; texto: string; valor: number; umbral: number; proyecto_id?: string };

export const horaLocal = (tsUtc: string) => (new Date(tsUtc.replace(" ", "T") + (tsUtc.endsWith("Z") ? "" : "Z")).getUTCHours() + 24 + CONTROLES.zona_horaria_offset) % 24;

export function patrones(ds: DecisionValidador[]): Patron[] {
  const out: Patron[] = [];
  const grupos = new Map<string, DecisionValidador[]>();
  for (const d of ds) grupos.set(`${d.validador}|${d.contratista}`, [...(grupos.get(`${d.validador}|${d.contratista}`) ?? []), d]);
  for (const [k, g] of grupos) {
    const desc = g.filter((d) => DESCARTES.includes(d.a_estado as EstadoProyecto)).length;
    if (g.length >= CONTROLES.patron_descarte_min_casos && desc === g.length) {
      const [v, c] = k.split("|");
      out.push({ regla: "DESCARTE_TOTAL", validador: v, valor: desc, umbral: CONTROLES.patron_descarte_min_casos,
        texto: `${v} descartó ${desc} de ${g.length} decisiones sobre ${c} (todas)` });
    }
  }
  for (const d of ds) {
    if (d.a_estado === "APROBADO" && d.disponible > 0 && d.monto / d.disponible >= CONTROLES.patron_limite_cupo)
      out.push({ regla: "LIMITE_CUPO", validador: d.validador, proyecto_id: d.proyecto_id, valor: Math.round((100 * d.monto) / d.disponible),
        umbral: CONTROLES.patron_limite_cupo * 100, texto: `aprobó ${d.proyecto_id} por el ${Math.round((100 * d.monto) / d.disponible)} % del disponible del rubro` });
    const h = horaLocal(d.ts);
    if (h < CONTROLES.horario_desde || h >= CONTROLES.horario_hasta)
      out.push({ regla: "HORARIO", validador: d.validador, proyecto_id: d.proyecto_id, valor: h, umbral: CONTROLES.horario_desde,
        texto: `pasó ${d.proyecto_id} a ${d.a_estado.replace("_", " ").toLowerCase()} a las ${String(h).padStart(2, "0")}:${d.ts.slice(14, 16)} h (fuera de ${CONTROLES.horario_desde}–${CONTROLES.horario_hasta} h)` });
  }
  return out;
}

// ── Auditoría aleatoria de la Contraloría ──────────────────────────────────────────────────────────────────
// Determinista y verificable: los ceil(muestra × cerrados) casos con menor SHA-256 del id. Nadie elige cuáles.
export function muestraAuditoria(cerrados: string[], muestra: number = CONTROLES.auditoria_muestra): string[] {
  const n = Math.ceil(muestra * cerrados.length);
  return [...cerrados].map((id) => ({ id, h: createHash("sha256").update(id).digest("hex") })).sort((a, b) => a.h.localeCompare(b.h)).slice(0, n).map((x) => x.id);
}

// ── Estadísticas públicas por validador (ID anónimo) ───────────────────────────────────────────────────────
export const idAnonimo = (usuario: string, secreto: string) => `V-${createHmac("sha256", secreto).update(usuario).digest("hex").slice(0, 5).toUpperCase()}`;

export type EventoProyecto = { proyecto_id: string; tipo: string; a_estado: string; usuario: string; ts: string; detalle?: string };
export type Estadistica = { validador: string; casos: number; decisiones: number; descartes: number; excepciones: number; horas_promedio: number | null };

export function estadisticas(ev: EventoProyecto[]): Estadistica[] {
  const m = new Map<string, Estadistica & { esperas: number[] }>();
  const fila = (v: string) => m.get(v) ?? m.set(v, { validador: v, casos: 0, decisiones: 0, descartes: 0, excepciones: 0, horas_promedio: null, esperas: [] }).get(v)!;
  const asignado = new Map<string, { v: string; ts: number }>();
  const t = (s: string) => Date.parse(s.replace(" ", "T") + (s.endsWith("Z") ? "" : "Z"));
  for (const e of [...ev].sort((a, b) => a.ts.localeCompare(b.ts))) {
    if (e.tipo === "ASIGNADO") {
      const v = e.detalle ?? "";
      if (!v) continue;
      fila(v).casos++;
      asignado.set(e.proyecto_id, { v, ts: t(e.ts) });
    } else if (e.tipo === "DECISION") {
      const f = fila(e.usuario);
      f.decisiones++;
      if (DESCARTES.includes(e.a_estado as EstadoProyecto)) f.descartes++;
      const a = asignado.get(e.proyecto_id);
      if (a && a.v === e.usuario) { f.esperas.push((t(e.ts) - a.ts) / 3_600_000); asignado.delete(e.proyecto_id); }
    } else if (e.tipo === "EXCEPCION_SOLICITADA") fila(e.usuario).excepciones++;
  }
  return [...m.values()].map(({ esperas, ...f }) => ({ ...f, horas_promedio: esperas.length ? esperas.reduce((a, b) => a + b, 0) / esperas.length : null }));
}
