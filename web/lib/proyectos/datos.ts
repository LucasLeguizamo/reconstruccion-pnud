// Proyectos y registro de decisiones (PARAMETROS §26). Solo servidor: lee ClickHouse, consulta Croma para el conflicto de
// interés y escribe eventos encadenados. Las reglas viven en reglas.ts (puras).
import { randomInt } from "node:crypto";
import { cliente, q } from "../ch.ts";
import { aCH, insertar, prm } from "../paneles.ts";
import { canonico, encadenar, GENESIS, huellasDiarias, sha256, verificarHuellas } from "../huella.ts";
import { consultar, validarProveedor } from "../croma/proveedor.ts";
import { mockActivo } from "../croma/externos.ts";
import { NO_SIMULADA } from "../emergencias.ts";
import { sinAntecedentes } from "../antecedentes.ts";
import { PEP_MOCK, SECOP_PERSONA_MOCK, SIGEP_MOCK } from "../croma/mock.ts";
import { conflictoValidador, elegirValidador, vinculadosPep, type DecisionValidador, type EstadoProyecto, type EventoProyecto, type Externos, type Hallazgo,
  type Vinculado } from "./reglas.ts";

export type Proyecto = {
  id: string; emergencia_id: string; contratista: string; empresa_nit: string; razon_social: string; nombre: string; objeto: string;
  rubro: string; municipio_dane: string; monto: number; estado: EstadoProyecto; urgente: number; urgencia_motivo: string; validador: string;
  asignacion_motivo: string; excepcion: "NINGUNA" | "SOLICITADA" | "APROBADA" | "NEGADA"; excepcion_motivo: string; excepcion_firmas: string[];
  bloqueos: string[]; documento_sha256: string; documento_nombre: string; version: number; usuario: string; ts: string;
};

const COLS = `id, emergencia_id, contratista, empresa_nit, razon_social, nombre, objeto, rubro, municipio_dane, toInt64(monto) AS monto,
  toString(estado) AS estado, urgente, urgencia_motivo, validador, asignacion_motivo, toString(excepcion) AS excepcion, excepcion_motivo,
  excepcion_firmas, bloqueos, documento_sha256, documento_nombre, version, usuario, toString(ts) AS ts`;

const aProyecto = (p: Proyecto): Proyecto => ({ ...p, monto: Number(p.monto), urgente: Number(p.urgente), version: Number(p.version) });

export async function proyectos(filtro: { emergencia?: string; contratista?: string } = {}): Promise<Proyecto[]> {
  const w = [filtro.emergencia ? "emergencia_id = {e:String}" : NO_SIMULADA, filtro.contratista ? "contratista = {c:String}" : ""].filter(Boolean);
  const r = await q<Proyecto>(`SELECT ${COLS} FROM proyectos FINAL ${w.length ? `WHERE ${w.join(" AND ")}` : ""} ORDER BY urgente DESC, ts DESC LIMIT 500`,
    { e: filtro.emergencia ?? "", c: filtro.contratista ?? "" });
  return r.map(aProyecto);
}

export async function proyecto(id: string): Promise<Proyecto | null> {
  const [p] = await q<Proyecto>(`SELECT ${COLS} FROM proyectos FINAL WHERE id = {id:String}`, { id });
  return p ? aProyecto(p) : null;
}

export async function guardarProyecto(p: Proyecto, cambios: Partial<Proyecto>, usuario: string) {
  await insertar("proyectos", [{ ...p, ...cambios, version: p.version + 1, usuario, ts: aCH() }]);
}

// ── Registro de decisiones encadenado ────────────────────────────────────────────────────────────────────────
export type Evento = { id: string; proyecto_id: string; emergencia_id: string; tipo: string; de_estado: string; a_estado: string; usuario: string;
  entidad: string; firmas: string[]; justificacion: string; evidencia: string; detalle: string; ts: string };

const CAMPOS = `id, proyecto_id, emergencia_id, tipo, de_estado, a_estado, usuario, entidad, firmas, justificacion, evidencia, detalle, toString(ts) AS ts`;
export const HUELLA_DECISIONES = "_decisiones";

// Una sola escritura a la vez en este proceso: cada evento encadena con el último hash del registro.
let cola: Promise<unknown> = Promise.resolve();
export function registrarEvento(ev: Omit<Evento, "id" | "ts" | "entidad" | "firmas" | "evidencia" | "detalle" | "de_estado" | "a_estado"> &
  Partial<Pick<Evento, "entidad" | "firmas" | "evidencia" | "detalle" | "de_estado" | "a_estado">>): Promise<Evento> {
  const run = cola.then(async () => {
    const [ult] = await q<{ hash: string; ts: string }>(`SELECT hash, toString(ts) AS ts FROM proyecto_eventos ORDER BY ts DESC, id DESC LIMIT 1`);
    let ahora = new Date();
    if (ult && aCH(ahora) <= ult.ts) ahora = new Date(Date.parse(ult.ts.replace(" ", "T") + "Z") + 1);
    const e: Evento = { id: crypto.randomUUID(), entidad: "", firmas: [], evidencia: "", detalle: "", de_estado: "", a_estado: "", ...ev, ts: aCH(ahora) };
    const anterior = ult?.hash ?? GENESIS;
    await insertar("proyecto_eventos", [{ ...e, hash_anterior: anterior, hash: sha256(`${anterior}|${canonico(e)}`) }]);
    await publicarHuellas();
    return e;
  });
  cola = run.catch(() => undefined);
  return run;
}

export async function eventosDe(proyecto_id: string): Promise<(Evento & { hash: string })[]> {
  return q(`SELECT ${CAMPOS}, hash FROM proyecto_eventos WHERE proyecto_id = {p:String} ORDER BY ts, id`, { p: proyecto_id });
}

export async function eventos(): Promise<Evento[]> {
  return q(`SELECT ${CAMPOS} FROM proyecto_eventos ORDER BY ts, id`);
}

// Decisiones de validadores (para patrones) y eventos para las estadísticas por validador.
export async function decisiones(): Promise<DecisionValidador[]> {
  const r = await q<DecisionValidador>(`SELECT proyecto_id, usuario AS validador, JSONExtractString(detalle, 'contratista') AS contratista, a_estado,
    toString(ts) AS ts, JSONExtractInt(detalle, 'monto') AS monto, JSONExtractInt(detalle, 'disponible') AS disponible
    FROM proyecto_eventos WHERE tipo = 'DECISION' AND proyecto_id IN (SELECT id FROM proyectos FINAL WHERE ${NO_SIMULADA}) ORDER BY ts`);
  return r.map((d) => ({ ...d, monto: Number(d.monto), disponible: Number(d.disponible) }));
}

export async function eventosEstadistica(): Promise<EventoProyecto[]> {
  return q(`SELECT proyecto_id, if(tipo = 'REASIGNADO', 'ASIGNADO', tipo) AS tipo, a_estado, usuario, toString(ts) AS ts,
    if(tipo IN ('ASIGNADO', 'REASIGNADO'), JSONExtractString(detalle, 'validador'), '') AS detalle FROM proyecto_eventos WHERE proyecto_id IN (SELECT id FROM proyectos FINAL WHERE ${NO_SIMULADA}) ORDER BY ts`);
}

// Recalcula toda la cadena y la compara con los hashes guardados y con las huellas diarias ya publicadas.
export async function verificarRegistro() {
  const [ev, guardados, publicadas] = await Promise.all([
    eventos(),
    q<{ id: string; hash: string }>(`SELECT id, hash FROM proyecto_eventos ORDER BY ts, id`),
    q<{ dia: string; eventos: number; ultimo_id: string; hash: string }>(
      `SELECT toString(dia) AS dia, argMin(eventos, publicada_ts) AS eventos, argMin(ultimo_id, publicada_ts) AS ultimo_id, argMin(hash, publicada_ts) AS hash
       FROM huellas_diarias WHERE emergencia_id = {e:String} GROUP BY dia ORDER BY dia`, { e: HUELLA_DECISIONES }),
  ]);
  const cadena = encadenar(ev);
  const roto = cadena.findIndex((x, i) => x.hash !== guardados[i]?.hash);
  const huellas = huellasDiarias(cadena);
  const v = verificarHuellas(huellas, publicadas);
  return {
    eventos: ev.length, ultimo: cadena.at(-1)?.hash ?? GENESIS, huellas, publicadas,
    ok: roto < 0 && v.ok,
    motivo: roto >= 0 ? `la decisión ${cadena[roto].id} no coincide con su hash guardado: el registro fue alterado` : v.motivo,
  };
}

// Publica (una sola vez) la huella de cada día cerrado del registro de decisiones.
async function publicarHuellas() {
  const hoy = new Date().toISOString().slice(0, 10);
  const [ev, ya] = await Promise.all([eventos(), q<{ dia: string }>(`SELECT DISTINCT toString(dia) AS dia FROM huellas_diarias WHERE emergencia_id = {e:String}`, { e: HUELLA_DECISIONES })]);
  const hechas = new Set(ya.map((x) => x.dia));
  const nuevas = huellasDiarias(encadenar(ev)).filter((h) => h.dia < hoy && !hechas.has(h.dia));
  if (nuevas.length) await insertar("huellas_diarias", nuevas.map((h) => ({ emergencia_id: HUELLA_DECISIONES, ...h, usuario: "sistema", publicada_ts: aCH() })));
}

// ── Vinculados de la empresa y conflicto de interés ─────────────────────────────────────────────────────────────
export async function vinculadosDe(nit: string): Promise<Vinculado[]> {
  const [e] = await q<{ terceros: string }>(`SELECT terceros FROM empresas_registro FINAL WHERE id = {n:String}`, { n: nit });
  let ts: { rol: string; nombre: string; pii_id?: string }[] = [];
  try { ts = e?.terceros ? JSON.parse(e.terceros) : []; } catch { ts = []; }
  const ids = ts.map((t) => t.pii_id).filter(Boolean) as string[];
  const docs = ids.length ? await q<{ id: string; documento: string }>(`SELECT id, documento FROM personas_pii FINAL WHERE id IN {i:Array(String)}`, { i: ids }) : [];
  const m = new Map(docs.map((d) => [d.id, d.documento.replace(/\D/g, "")]));
  return ts.filter((t) => t.pii_id && m.get(t.pii_id)).map((t) => ({ documento: m.get(t.pii_id!)!, rol: t.rol, nombre: t.nombre }));
}

async function ctxCroma(e: string, motivo: string) {
  const p = await prm(e, ["croma_cache_ttl_horas", "croma_creditos_tope_demo"] as const);
  return { emergencia_id: e, motivo, ttl_horas: p.croma_cache_ttl_horas, tope: p.croma_creditos_tope_demo };
}

// SECOP por persona, SIGEP y PEP por vinculado. Lo que no responda: con CROMA_MOCK=1 el mock rotulado; sin mock queda en
// `faltan` (el conflicto no se puede descartar y la UI lo dice).
async function externos(e: string, documentos: string[], vinculados: Vinculado[], empresaNit: string) {
  const ch = cliente();
  const c = await ctxCroma(e, "conflicto de interés de validadores");
  const faltan = new Set<string>();
  const secop = new Map<string, { nits: string[]; simulada: boolean }>();
  type Ofertas = { results?: { process_id?: string; bidder_document?: string }[] };
  const procesos = (doc: string, r: Awaited<ReturnType<typeof consultar<Ofertas>>>) =>
    new Set(r.ok ? (r.data.results ?? []).filter((x) => x.bidder_document === doc && x.process_id).map((x) => x.process_id!) : []);
  let deEmpresa: Set<string> | null = null;
  for (const d of documentos) {
    const r = await consultar<Ofertas>(ch, "secop/bidders-search", { bidder_document: d }, c);
    const propios = procesos(d, r);
    if (r.ok && propios.size && !deEmpresa) deEmpresa = procesos(empresaNit, await consultar<Ofertas>(ch, "secop/bidders-search", { bidder_document: empresaNit }, c));
    if (r.ok) secop.set(d, { nits: [...propios].some((p) => deEmpresa?.has(p)) ? [empresaNit] : [], simulada: false });
    else if (mockActivo()) secop.set(d, { nits: SECOP_PERSONA_MOCK[d] ?? [], simulada: true });
    else { secop.set(d, { nits: [], simulada: false }); faltan.add("SECOP"); }
  }
  const sigep: Externos["sigep"] = { servidores: {}, simulada: false };
  const pep: Externos["pep"] = { documentos: [], simulada: false };
  for (const v of vinculados) {
    const [s, p] = await Promise.all([
      consultar<{ entity_name?: string; results?: { entity_name?: string }[] }>(ch, "sigep/servants-search", { document_number: v.documento }, c),
      consultar<unknown>(ch, "funcion-publica-pep/person", { document_number: v.documento }, c),
    ]);
    if (s.ok) { const ent = s.data.entity_name ?? s.data.results?.[0]?.entity_name; if (ent) sigep.servidores[v.documento] = ent; }
    else if (mockActivo()) { sigep.simulada = true; if (SIGEP_MOCK[v.documento]) sigep.servidores[v.documento] = SIGEP_MOCK[v.documento]; }
    else faltan.add("SIGEP");
    if (p.ok) { if (!sinAntecedentes(p.data)) pep.documentos.push(v.documento); }
    else if (mockActivo()) { pep.simulada = true; if (PEP_MOCK.has(v.documento)) pep.documentos.push(v.documento); }
    else faltan.add("PEP");
  }
  return { secop, sigep, pep, faltan: [...faltan] };
}

export const ROLES_VALIDAN = ["REVISOR_COMPRAS", "COORDINADOR"] as const;
const ABIERTOS = ["RADICADO", "EN_REVISION", "OBSERVADO", "FINALIZADO", "BLOQUEADO"];

export type Conflicto = { validador: string; hallazgos: Hallazgo[] };

// Asignación al azar con rotación por rubro y zona, sin validadores en conflicto con la empresa del proyecto.
export async function asignar(p: Pick<Proyecto, "emergencia_id" | "rubro" | "municipio_dane" | "empresa_nit">, excluir: string[] = []) {
  const e = p.emergencia_id;
  const us = await q<{ u: string }>(`SELECT DISTINCT usuario_id AS u FROM roles_vigentes(a_fecha = now64(3))
    WHERE rol IN {r:Array(String)} AND emergencia_id IN ({e:String}, '*') ORDER BY u`, { r: [...ROLES_VALIDAN], e });
  const ids = us.map((x) => x.u);
  const [docs, ents, cargas, vinculados] = await Promise.all([
    q<{ id: string; documento: string }>(`SELECT id, documento FROM personas_pii FINAL WHERE id IN {i:Array(String)}`, { i: ids.map((u) => `validador:${u}`) }),
    q<{ usuario_id: string; entidad: string }>(`SELECT usuario_id, entidad FROM usuarios_entidad_vigente WHERE usuario_id IN {i:Array(String)}`, { i: ids }),
    q<{ v: string; n: string }>(`SELECT validador AS v, count() AS n FROM proyectos FINAL WHERE validador IN {i:Array(String)} AND rubro = {r:String}
      AND municipio_dane = {m:String} AND toString(estado) IN {a:Array(String)} GROUP BY validador`, { i: ids, r: p.rubro, m: p.municipio_dane, a: ABIERTOS }),
    vinculadosDe(p.empresa_nit),
  ]);
  const doc = new Map(docs.map((d) => [d.id.replace("validador:", ""), d.documento.replace(/\D/g, "")]));
  const ent = new Map(ents.map((x) => [x.usuario_id, x.entidad]));
  const carga = new Map(cargas.map((x) => [x.v, Number(x.n)]));
  const x = await externos(e, [...new Set([...doc.values()])], vinculados, p.empresa_nit);
  const conflictos: Conflicto[] = [];
  const cands = ids.map((u) => {
    const d = doc.get(u) ?? "";
    const h = conflictoValidador({ id: u, documento: d, entidad: ent.get(u) ?? "" }, { nit: p.empresa_nit, vinculados },
      { secop: x.secop.get(d) ?? { nits: [], simulada: false }, sigep: x.sigep, pep: x.pep });
    if (h.length) conflictos.push({ validador: u, hallazgos: h });
    const sinCedula = d ? "" : "sin cédula registrada: no se puede descartar conflicto";
    return { id: u, carga: carga.get(u) ?? 0, conflicto: [...h.filter((y) => y.bloquea).map((y) => y.texto), sinCedula].filter(Boolean).join("; ") };
  });
  const r = elegirValidador(cands, randomInt(0, 1_000_000) / 1_000_000, excluir, `${p.rubro} · ${p.municipio_dane || "sin zona"}`);
  return { ...r, conflictos, alertas: vinculadosPep({ vinculados }, x), faltan: x.faltan, vinculados: vinculados.length };
}

// Score del proveedor en la emergencia: si aún no está validado, lo valida con Croma (al radicar y, si entonces no se
// pudo, al aprobar). Deja el resultado en la línea de tiempo del proyecto como SCORE_PROVEEDOR.
export async function scoreProveedor(e: string, nit: string, usuario: string, proyecto_id: string) {
  const leer = () => q<{ estado: string; score: number }>(`SELECT toString(estado) AS estado, toUInt8(score) AS score FROM proveedores FINAL
    WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
  let [p] = await leer();
  let motivo = "";
  if (!p) {
    const v = await validarProveedor(e, nit, usuario);
    if (!v.ok) motivo = v.motivo;
    [p] = await leer();
  }
  const [senales] = await q<{ s: string[] }>(`SELECT groupArray(concat(regla, ' · ', detalle)) AS s FROM alertas FINAL
    WHERE emergencia_id = {e:String} AND entidad_tipo = 'PROVEEDOR' AND entidad_id = {n:String} AND match(regla, '^S[0-9]+$')`, { e, n: nit });
  const sc = { estado: p?.estado ?? "SIN_VALIDAR", score: p ? Number(p.score) : null, motivo, senales: senales?.s ?? [] };
  await registrarEvento({ proyecto_id, emergencia_id: e, tipo: "SCORE_PROVEEDOR", usuario: "sistema",
    justificacion: sc.score === null ? `Proveedor ${nit} sin validar en ${e}: ${sc.motivo || "sin datos"}` : `Proveedor ${nit}: score ${sc.score} → ${sc.estado}`,
    detalle: JSON.stringify(sc) });
  return sc;
}
