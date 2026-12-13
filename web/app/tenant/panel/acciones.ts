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
import { confirmarGrave, debeSuspender, eventosDistintos, transicionReporte, type EstadoReporte } from "@/lib/ciudadano.ts";
import { aCH, alerta, entidadDe, entero, esUsuario, insertar, marcarSimilar, nuevaVersion, operador, prm, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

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
  const marca = texto(f.get("marca_similar"));
  const [abierta] = await q<{ n: string }>(`SELECT count() AS n FROM alertas FINAL WHERE emergencia_id = {e:String} AND entidad_tipo = 'SOLICITUD'
    AND entidad_id = {id:String} AND regla IN ('SIMILAR', 'SIMILAR_FRACC') AND estado = 'ABIERTA'`, { e, id });
  if (Number(abierta?.n) > 0 && a === "APROBADA" && marca !== "COMPLEMENTARIA" && marca !== "POSIBLE_DUPLICIDAD")
    volver(RUTA, e, { ok: false, regla: "SIMILAR", motivo: "hay una alerta de compra similar: márcala como complementaria o como posible duplicidad antes de aprobar" });
  if (marca === "COMPLEMENTARIA" || marca === "POSIBLE_DUPLICIDAD") await marcarSimilar(e, "SOLICITUD", id, marca, u.id, texto(f.get("justificacion")));
  await nuevaVersion("solicitudes_gasto", "solicitudes_vigentes", id, { estado: a, decisor: u.id, justificacion: texto(f.get("justificacion")), evidencia,
    usuario: u.id, motivo: `${a === "APROBADA" ? "Aprobada" : "Bloqueada"} por ${u.id}` });
  volver(`${RUTA}`, e, { ok: true, motivo: `Solicitud ${id} ${a.toLowerCase()} con justificación y evidencia. ${a === "APROBADA" ? "El contratista ya puede asignarla: la compuerta decide el cupo." : ""}` });
}

// Antecedentes del proveedor (PARAMETROS §25): un bloqueo lo deja NO_VALIDADO (versión nueva); una alerta queda para
// que el validador decida con justificación.
export async function revisarAntecedentes(f: FormData) {
  const e = texto(f.get("e")), nit = texto(f.get("nit"));
  const RUTA = f.get("volver") === "/tenant/empresas" ? "/tenant/empresas" : "/tenant/panel";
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

// Revisión de un reporte ciudadano (PARAMETROS §25). Un hallazgo GRAVE no se publica con una sola firma: hace falta otra
// confirmación de un validador distinto o reportes independientes (otros ciudadanos, otros dispositivos y otras redes).
// «Falso» descarta y cuenta para suspender la cuenta de quien reportó.
export async function revisarReporte(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("reporte"));
  const u = await operador(ACCION_ROL.revisar_reporte, e, `revisar el reporte ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const pedido = texto(f.get("estado")), motivo = texto(f.get("motivo"));
  const falso = pedido === "FALSO", a = (falso ? "DESCARTADO" : pedido) as EstadoReporte;
  if (!motivo) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: "la revisión de un reporte exige motivo" });
  const [r] = await q<{ estado: EstadoReporte; gravedad: string; objetivo: string; ciudadano_id: string; dispositivo: string; red: string; confirmaciones: string[]; radicado: string }>(
    `SELECT toString(estado) AS estado, toString(gravedad) AS gravedad, objetivo, ciudadano_id, dispositivo, red, confirmaciones, radicado
     FROM reportes_vigentes WHERE id = {id:String} AND emergencia_id = {e:String}`, { id, e });
  const t = r ? transicionReporte(r.estado, a) : `el reporte ${id} no existe`;
  if (t) volver(RUTA, e, { ok: false, regla: "ESTADO", motivo: t });

  if (a === "CONFIRMADO" && r.gravedad === "GRAVE") {
    const p = await prm(e, ["hallazgo_grave_confirmaciones", "hallazgo_grave_reportes_independientes"] as const);
    const otros = await q<{ id: string; dispositivo: string; red: string }>(
      `SELECT id, dispositivo, red FROM reportes_vigentes WHERE emergencia_id = {e:String} AND objetivo = {o:String} AND id != {id:String}
         AND ciudadano_id != {c:String} AND falso = 0 AND toString(estado) != 'DESCARTADO'
         AND (dispositivo = '' OR dispositivo != {d:String}) AND (red = '' OR red != {r:String})`,
      { e, o: r.objetivo, id, c: r.ciudadano_id, d: r.dispositivo, r: r.red });
    const g = confirmarGrave({ confirmaciones: r.confirmaciones, usuario: u.id, independientes: eventosDistintos(otros), prm: p });
    if (!g.listo) {
      await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", id, { estado: "EN_REVISION", confirmaciones: g.firmas, revisado_por: u.id, motivo });
      volver(RUTA, e, { ok: true, motivo: `Reporte ${r.radicado}: tu confirmación quedó registrada. Falta para publicarlo: ${g.texto}` });
    }
    await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", id, { estado: "CONFIRMADO", confirmaciones: g.firmas, revisado_por: u.id, motivo: `${motivo} · ${g.texto}` });
    volver(RUTA, e, { ok: true, motivo: `Hallazgo grave ${r.radicado} confirmado (${g.texto}): se publica sin datos de quien reportó` });
  }

  await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", id, { estado: a, revisado_por: u.id, motivo, ...(falso ? { falso: 1 } : {}) });
  if (falso) {
    const p = await prm("*", ["reportes_falsos_suspension"] as const);
    const [h] = await q<{ n: string }>(`SELECT count() AS n FROM reportes_vigentes WHERE ciudadano_id = {c:String} AND falso = 1`, { c: r.ciudadano_id });
    if (debeSuspender(Number(h?.n ?? 0), p.reportes_falsos_suspension)) {
      await nuevaVersion("ciudadanos", "ciudadanos_vigentes", r.ciudadano_id, { estado: "SUSPENDIDO", motivo: `reporte falso ${r.radicado}: ${motivo}` });
      await alerta(e, { regla: "REPORTE_FALSO", nivel: "INFO", entidad_tipo: "CIUDADANO", entidad_id: r.ciudadano_id, valor: Number(h?.n ?? 0),
        umbral: p.reportes_falsos_suspension, unidad: "reportes falsos", detalle: `Cuenta suspendida por reporte falso ${r.radicado} (puede apelar el descarte)`, evidencia: { reporte: id } });
      volver(RUTA, e, { ok: true, motivo: `Reporte ${r.radicado} descartado como falso; la cuenta de quien reportó queda suspendida (puede apelar)` });
    }
  }
  volver(RUTA, e, { ok: true, motivo: `Reporte ${r.radicado} pasa a ${a}${falso ? " (falso)" : ""}${a === "CONFIRMADO" ? ": se publica sin datos de quien reportó" : ""}` });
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
