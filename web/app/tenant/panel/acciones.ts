"use server";
// Acciones del panel de validadores (ADR 0029). Cada una exige su rol (exigir deja R1 en el libro si falta), exige
// justificación donde la spec la pide y escribe versiones nuevas: nunca UPDATE ni DELETE.
import { q } from "@/lib/ch.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { alertaR1 } from "@/lib/sesion.ts";
import { registrarRechazoAccion } from "@/lib/libro.ts";
import { decidir } from "@/lib/solicitudes.ts";
import { decidirAntecedentes } from "@/lib/antecedentes.ts";
import { antecedentesDe } from "@/lib/croma/externos.ts";
import { transicionReporte, type EstadoReporte } from "@/lib/ciudadano.ts";
import { aCH, alerta, entidadDe, entero, esUsuario, insertar, nuevaVersion, operador, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/tenant/panel";

export async function decidirSolicitud(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("solicitud"));
  const a = f.get("decision") === "BLOQUEADA" ? "BLOQUEADA" : "APROBADA";
  const u = await operador(ACCION_ROL.decidir_solicitud, e, `decidir la solicitud ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const [s] = await q<{ id: string; estado: "PENDIENTE"; solicitante: string; entidad: string; proveedor_nit: string }>(
    `SELECT id, toString(estado) AS estado, solicitante, entidad, proveedor_nit FROM solicitudes_vigentes WHERE id = {id:String} AND emergencia_id = {e:String}`, { id, e });
  if (!s) volver(RUTA, e, { ok: false, regla: "SOLICITUD", motivo: `la solicitud ${id} no existe` });
  const archivo = await sha256Archivo(f.get("evidencia_archivo"));
  const evidencia = [texto(f.get("evidencia")), archivo.sha256 ? `${archivo.nombre} sha256:${archivo.sha256}` : ""].filter(Boolean).join(" · ");
  const mia = await entidadDe(u.id);
  const r = decidir({ solicitud_id: id, solicitante: s.solicitante, decisor: u.id, estado: s.estado, a, justificacion: texto(f.get("justificacion")),
    evidencia, entidad_decisor: mia.entidad, entidad_solicitante: s.entidad, nit_decisor: mia.nit, proveedor_nit: s.proveedor_nit });
  if (!r.ok) {
    if (r.regla === "R1") {
      await alertaR1({ emergencia_id: e, usuario: u.id, accion: "decidir solicitud", detalle: r.motivo, extra: { solicitud: id } });
      await registrarRechazoAccion({ emergencia_id: e, usuario: u.id, accion: "decidir_solicitud", regla: "R1", motivo: r.motivo });
    }
    volver(RUTA, e, { ok: false, regla: r.regla, motivo: r.motivo });
  }
  await nuevaVersion("solicitudes_gasto", "solicitudes_vigentes", id, { estado: a, decisor: u.id, justificacion: texto(f.get("justificacion")), evidencia,
    usuario: u.id, motivo: `${a === "APROBADA" ? "Aprobada" : "Bloqueada"} por ${u.id}` });
  volver(`${RUTA}`, e, { ok: true, motivo: `Solicitud ${id} ${a.toLowerCase()} con justificación y evidencia. ${a === "APROBADA" ? "El contratista ya puede asignarla: la compuerta decide el cupo." : ""}` });
}

// Antecedentes del proveedor (PARAMETROS §25): un bloqueo lo deja NO_VALIDADO (versión nueva); una alerta queda para
// que el validador decida con justificación.
export async function revisarAntecedentes(f: FormData) {
  const e = texto(f.get("e")), nit = texto(f.get("nit"));
  const u = await operador(ACCION_ROL.validar_proveedor, e, `revisar antecedentes de ${nit}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const [p] = await q<Record<string, unknown> & { razon_social: string; version: number }>(
    `SELECT * FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
  if (!p) volver(RUTA, e, { ok: false, regla: "PROVEEDOR", motivo: `${nit} no está inscrito en ${e}` });
  const d = decidirAntecedentes(await antecedentesDe(e, nit, p.razon_social));
  for (const h of [...d.bloquea, ...d.alertas])
    await alerta(e, { regla: `ANT_${h.regla}`, nivel: d.bloquea.includes(h) ? "BLOQUEA" : "ALERTA", entidad_tipo: "PROVEEDOR", entidad_id: nit,
      detalle: `${p.razon_social}: ${h.texto} (fuente ${h.fuente}${h.simulada ? ", SIMULADA" : ""})`, simulada: h.simulada, evidencia: h });
  if (d.estado === "BLOQUEA")
    await insertar("proveedores", [{ ...p, estado: "NO_VALIDADO", score: 100, version: Date.now(), usuario: u.id, ts: aCH() }]);
  const sim = [...d.bloquea, ...d.alertas].some((h) => h.simulada) ? " · fuentes SIMULADAS (CROMA_MOCK=1)" : "";
  volver(RUTA, e, { ok: d.estado !== "BLOQUEA", regla: d.estado === "BLOQUEA" ? "ANTECEDENTES" : undefined,
    motivo: d.estado === "BLOQUEA" ? `${p.razon_social} queda NO_VALIDADO: ${d.bloquea.map((b) => b.texto).join("; ")}${sim}`
      : `${p.razon_social}: ${d.alertas.length ? d.alertas.map((a) => a.texto).join("; ") : "sin bloqueos"}${d.faltan.length ? ` · sin consultar: ${d.faltan.join(", ")}` : ""}${sim}` });
}

// Cerrar una alerta que NO retiene un pago, con justificación obligatoria (versión nueva de la alerta). Las que retienen
// un pago solo se resuelven con dos firmas en /factura (ADR 0007).
export async function cerrarAlerta(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("alerta"));
  const u = await operador(ACCION_ROL.resolver_alerta, e, `cerrar la alerta ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const just = texto(f.get("justificacion"));
  if (!just) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: "cerrar una alerta exige justificación escrita" });
  const [a] = await q<Record<string, unknown> & { nivel: string; entidad_tipo: string; estado: string; detalle: string }>(
    `SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND id = {id:String}`, { e, id });
  if (!a || a.estado !== "ABIERTA") volver(RUTA, e, { ok: false, regla: "ALERTA", motivo: `la alerta ${id} no existe o ya está cerrada` });
  if (a.nivel === "BLOQUEA" && a.entidad_tipo === "FACTURA")
    volver(RUTA, e, { ok: false, regla: "FIRMAS", motivo: "esta alerta retiene un pago: se resuelve en /factura con dos firmas (ADR 0007)" });
  const estado = f.get("resolucion") === "DESCARTADA" ? "DESCARTADA" : "RESUELTA";
  await insertar("alertas", [{ ...a, estado, resuelta_por: u.id, detalle: `${a.detalle} · Revisión de ${u.id}: ${just}`, version: Date.now(), ts: aCH() }]);
  volver(RUTA, e, { ok: true, motivo: `Alerta ${id} ${estado.toLowerCase()} con justificación` });
}

export async function revisarReporte(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("reporte"));
  const u = await operador(ACCION_ROL.revisar_reporte, e, `revisar el reporte ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const a = texto(f.get("estado")) as EstadoReporte, motivo = texto(f.get("motivo"));
  if (!motivo) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: "la revisión de un reporte exige motivo" });
  const [r] = await q<{ estado: EstadoReporte }>(`SELECT toString(estado) AS estado FROM reportes_vigentes WHERE id = {id:String}`, { id });
  const t = r ? transicionReporte(r.estado, a) : `el reporte ${id} no existe`;
  if (t) volver(RUTA, e, { ok: false, regla: "ESTADO", motivo: t });
  await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", id, { estado: a, revisado_por: u.id, motivo });
  volver(RUTA, e, { ok: true, motivo: `Reporte ${id} pasa a ${a}${a === "CONFIRMADO" ? ": se publica en /transparencia sin datos de quien reportó" : ""}` });
}

export async function abrirConvocatoria(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.abrir_convocatoria, e, "abrir convocatoria");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const item = texto(f.get("item"));
  const [cat] = await q<{ unspsc: string; rubro: string }>(`SELECT unspsc_code AS unspsc, rubro FROM catalogo_items FINAL WHERE codigo = {c:String}`, { c: item });
  const objeto = texto(f.get("objeto"));
  if (!objeto || !cat) volver(RUTA, e, { ok: false, regla: "CONVOCATORIA", motivo: "falta el objeto o el ítem del catálogo" });
  const id = `${e}:conv-${crypto.randomUUID().slice(0, 8)}`;
  await insertar("convocatorias", [{ id, emergencia_id: e, version: 1, estado: "ABIERTA", rubro: texto(f.get("rubro")), objeto, unspsc: cat.unspsc, items: [item],
    municipio_dane: texto(f.get("municipio")), presupuesto_ref: entero(f.get("presupuesto")), cierra: texto(f.get("cierra")) || aCH().slice(0, 10), usuario: u.id }]);
  volver(RUTA, e, { ok: true, motivo: `Convocatoria ${id} abierta: los proveedores ya la ven en /providers` });
}

// «Sincronizar ahora» (SUPERVISOR): la misma corrida que el cron de /api/sync.
export async function sincronizarAhora(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.sincronizar, e, "sincronizar con SECOP");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const { sincronizar } = await import("@/lib/sync.ts");
  const r = await sincronizar(e, u.id, "MANUAL");
  volver(RUTA, e, { ok: true, motivo: `Sincronización: ${r.contratos} contratos nuevos desde ${r.desde.slice(0, 16)} · ` +
    Object.entries(r.resumen).filter(([, n]) => n).map(([k, n]) => `${k} ${n}`).join(", ") + ` · ${r.huellas} huella(s) diaria(s) publicada(s)` });
}
