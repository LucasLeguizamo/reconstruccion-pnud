"use server";
// Panel de contratistas (ADR 0037). Crear solicitud (con alerta de compra similar, Caso 2), convertir una solicitud
// APROBADA en ASIGNACION por la compuerta (bloquea si excede el cupo) y cargar factura + constancia de recibido de SU
// asignación: el CUFE se valida en la DIAN vía Croma antes de la compuerta (si no existe, se bloquea).
import { q } from "@/lib/ch.ts";
import { idIntento, registrar, registrarRechazo, type Pedido } from "@/lib/libro.ts";
import { segundaFirma } from "@/lib/firma.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { comprasSimilares, fraccionamiento, type Compra } from "@/lib/similitud.ts";
import { puedeAsignar } from "@/lib/solicitudes.ts";
import { validarCufe } from "@/lib/croma/externos.ts";
import type { Linea } from "@/lib/compuerta.ts";
import { aCH, alerta, avisarAgotamiento, comprasSecop, entidadDe, entero, esUsuario, insertar, nuevaVersion, operador, prm, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/contractors";
const PRM_SIM = ["sim_ventana_dias", "sim_alerta_media", "sim_alerta_alta", "sim_peso_unspsc", "sim_peso_objeto", "sim_peso_items",
  "sim_fracc_ventana_dias", "sim_fracc_min_compras", "fracc_umbral_cop", "fracc_banda_debajo"] as const;

export async function crearSolicitud(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.solicitar_gasto, e, "crear solicitud de gasto");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const item = texto(f.get("item")), objeto = texto(f.get("objeto")), monto = entero(f.get("monto"));
  const [cat] = await q<{ unspsc: string }>(`SELECT unspsc_code AS unspsc FROM catalogo_items FINAL WHERE codigo = {c:String} AND activo = 1`, { c: item });
  if (!cat || !objeto || !(monto > 0)) volver(RUTA, e, { ok: false, regla: "SOLICITUD", motivo: "falta el objeto, un ítem del catálogo o un monto válido" });
  // Proveedor: el de la postulación elegida o el NIT escrito.
  const post = texto(f.get("postulacion"));
  const [p] = post ? await q<{ convocatoria_id: string; proveedor_nit: string }>(`SELECT convocatoria_id, proveedor_nit FROM postulaciones WHERE id = {id:String}`, { id: post }) : [];
  const ent = await entidadDe(u.id);
  const id = `${e}:sol-${crypto.randomUUID().slice(0, 8)}`;
  const fila = { id, emergencia_id: e, version: 1, estado: "PENDIENTE", rubro: texto(f.get("rubro")), objeto, unspsc: cat.unspsc, items: [item],
    municipio_dane: texto(f.get("municipio")), monto, proveedor_nit: p?.proveedor_nit ?? texto(f.get("nit")), convocatoria_id: p?.convocatoria_id ?? "",
    postulacion_id: post, id_secop: texto(f.get("id_secop")), solicitante: u.id, entidad: ent.entidad, motivo: texto(f.get("motivo")) || "Solicitud de gasto",
    usuario: u.id, ts: aCH() };
  await insertar("solicitudes_gasto", [fila]);

  // Caso 2: compra similar y fraccionamiento (alerta, nunca bloqueo). Compara con las compras de la misma entidad y zona.
  const hist = await q<{ id: string; entidad: string; municipio_dane: string; unspsc: string; objeto: string; items: string[]; monto: string; fecha: string; proveedor_nit: string }>(
    `SELECT id, entidad, municipio_dane, unspsc, objeto, items, monto, toString(toDate(ts)) AS fecha, proveedor_nit FROM solicitudes_vigentes
     WHERE emergencia_id = {e:String} AND id != {id:String} AND estado != 'BLOQUEADA'`, { e, id });
  const prmSim = await prm(e, PRM_SIM);
  const nueva: Compra = { ...fila, fecha: fila.ts.slice(0, 10) };
  const historial: Compra[] = [...hist.map((h) => ({ ...h, monto: Number(h.monto) })), ...await comprasSecop(ent.entidad, prmSim.sim_ventana_dias)];
  const sim = comprasSimilares(nueva, historial, prmSim);
  const fr = fraccionamiento(nueva, historial, prmSim);
  if (sim[0]) await alerta(e, { regla: "SIMILAR", nivel: "ALERTA", entidad_tipo: "SOLICITUD", entidad_id: id, valor: sim[0].puntaje,
    umbral: sim[0].nivel === "ALTA" ? prmSim.sim_alerta_alta : prmSim.sim_alerta_media, unidad: "puntos",
    detalle: `Compra similar ${sim[0].nivel} (${sim[0].puntaje}/100) a ${sim[0].compra.fuente === "SECOP" ? "el contrato SECOP " : ""}${sim[0].compra.id}: ${sim[0].explicacion}`,
    evidencia: { comparada: sim[0].compra.id, fuente: sim[0].compra.fuente ?? "solicitud", url: sim[0].compra.url } });
  if (fr) await alerta(e, { regla: "SIMILAR_FRACC", nivel: "ALERTA", entidad_tipo: "SOLICITUD", entidad_id: id, valor: fr.suma, umbral: prmSim.fracc_umbral_cop,
    unidad: "COP", detalle: fr.detalle, evidencia: { compras: fr.compras.map((c) => c.id) } });
  volver(RUTA, e, { ok: true, motivo: `Solicitud ${id} creada: queda PENDIENTE hasta que un validador la decida` +
    (sim[0] ? ` · alerta de compra similar ${sim[0].nivel} (${sim[0].puntaje}/100)` : "") + (fr ? " · posible fraccionamiento" : "") });
}

// Solicitud APROBADA → ASIGNACION por la compuerta. Si la compuerta pide otra firma (rubro crítico, proveedor con alerta,
// D5), la da un APROBADOR con su PIN en el mismo formulario.
export async function asignarSolicitud(f: FormData) {
  const e = texto(f.get("e")), sid = texto(f.get("solicitud"));
  const u = await operador(ACCION_ROL.asignar_solicitud, e, `asignar la solicitud ${sid}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const [s] = await q<{ estado: "APROBADA"; rubro: string; monto: string; proveedor_nit: string; objeto: string; solicitante: string; id_secop: string; municipio_dane: string; items: string[] }>(
    `SELECT toString(estado) AS estado, rubro, monto, proveedor_nit, objeto, solicitante, id_secop, municipio_dane, items FROM solicitudes_vigentes WHERE id = {id:String} AND emergencia_id = {e:String}`, { id: sid, e });
  if (!s) volver(RUTA, e, { ok: false, regla: "SOLICITUD", motivo: `la solicitud ${sid} no existe` });
  if (s.solicitante !== u.id) volver(RUTA, e, { ok: false, regla: "R1", motivo: `la solicitud ${sid} es de ${s.solicitante}` });
  const no = puedeAsignar(s.estado);
  if (no) volver(RUTA, e, { ok: false, regla: "ESTADO", motivo: no });
  const aprobador = texto(f.get("aprobador"));
  const pedido = { emergencia_id: e, tipo: "ASIGNACION", id: await idIntento(e, `${sid}:asig`), rubro: s.rubro, monto: Number(s.monto), proveedor_nit: s.proveedor_nit,
    usuario: u.id, aprobaciones: aprobador ? [aprobador] : [], motivo: `${s.objeto} (solicitud ${sid})`, municipio_dane: s.municipio_dane,
    item_catalogo: s.items[0] ?? "", id_secop: s.id_secop } as Pedido;
  const firma = await segundaFirma(f, e, u, pedido, "la asignación");
  if (firma) volver(RUTA, e, { ok: false, regla: firma.regla, motivo: firma.pideFirma ? `${firma.motivo}: elegí un aprobador y su PIN y volvé a enviar` : firma.motivo });
  const d = await registrar(pedido);
  if (!d.aceptado) volver(RUTA, e, { ok: false, regla: d.regla, motivo: d.motivo });
  await nuevaVersion("solicitudes_gasto", "solicitudes_vigentes", sid, { estado: "ASIGNADA", asignacion_id: pedido.id, usuario: u.id, motivo: "Asignada por la compuerta" });
  const pr = await avisarAgotamiento(e, s.rubro);
  volver(RUTA, e, { ok: true, motivo: `Asignación ${pedido.id} aprobada por la compuerta: ${d.motivo}` +
    `${d.alertas?.length ? ` · con alerta: ${d.alertas.map((x) => `${x.regla}: ${x.detalle}`).join("; ")}` : ""}${pr?.dias_para_agotar != null && pr.dias_para_agotar < Infinity ? ` · ${pr.texto}` : ""}` });
}

// Factura + constancia de recibido de una asignación propia. Orden: DIAN (CUFE) → FACTURA (compuerta: D1–D4, catálogo,
// fecha, I2/I4; sobreprecio retiene el pago) → D7 (mismo NIT, total y fecha con otro CUFE) → RECIBIDO (compuerta).
export async function cargarSoporte(f: FormData) {
  const e = texto(f.get("e")), asig = texto(f.get("asignacion"));
  const u = await operador(ACCION_ROL.cargar_soporte, e, "cargar factura y recibido");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const [s] = await q<{ id: string; proveedor_nit: string }>(
    `SELECT id, proveedor_nit FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND asignacion_id = {a:String} AND solicitante = {u:String}`, { e, a: asig, u: u.id });
  if (!s) volver(RUTA, e, { ok: false, regla: "R1", motivo: `la asignación ${asig} no es de una solicitud de ${u.id}` });
  const numero = texto(f.get("numero")), cufe = texto(f.get("cufe")), fecha = texto(f.get("fecha")) || aCH().slice(0, 10);
  const lineas: Linea[] = [{ linea: 1, item: texto(f.get("item")), cantidad: Number(texto(f.get("cantidad")).replace(",", ".")), precio_unitario: entero(f.get("precio")) }];
  const fact = await sha256Archivo(f.get("factura"));
  const rec = await sha256Archivo(f.get("recibido"));
  if (!fact.sha256 || !rec.sha256) volver(RUTA, e, { ok: false, regla: "SOPORTE", motivo: "hay que adjuntar la factura electrónica (PDF o XML) y la constancia de recibido (PDF)" });
  const id = crypto.randomUUID(), factura_id = `fac-${id.slice(0, 8)}`;
  const pedido = { emergencia_id: e, tipo: "FACTURA", id, factura_id, asignacion_id: asig, nit: s.proveedor_nit, numero, cufe,
    sha256: fact.sha256, fecha_emision: fecha, lineas, usuario: u.id, motivo: `Factura ${numero}` } as Pedido;

  const dian = await validarCufe(e, cufe, s.proveedor_nit);
  if (dian.existe !== true) {
    const motivo = `${dian.motivo}${dian.existe === null ? " (falla cerrado: sin validación no hay factura)" : ""}`;
    await registrarRechazo(pedido, "DIAN", motivo);
    await alerta(e, { regla: "DIAN", nivel: "BLOQUEA", entidad_tipo: "FACTURA", entidad_id: factura_id, detalle: `Factura ${numero} de ${s.proveedor_nit}: ${motivo}`,
      simulada: dian.simulada, evidencia: { cufe } });
    volver(RUTA, e, { ok: false, regla: "DIAN", motivo });
  }
  const d = await registrar(pedido);
  if (!d.aceptado) volver(RUTA, e, { ok: false, regla: d.regla, motivo: d.motivo });
  const total = lineas.reduce((a, l) => a + Math.round(l.cantidad * l.precio_unitario), 0);
  const [otra] = await q<{ id: string; cufe: string }>(
    `SELECT id, cufe FROM facturas WHERE emergencia_id = {e:String} AND nit = {n:String} AND total = {t:Int64} AND fecha_emision = {f:Date} AND cufe != {c:String} AND id != {id:String} LIMIT 1`,
    { e, n: s.proveedor_nit, t: total, f: fecha, c: cufe, id: factura_id });
  if (otra) await alerta(e, { regla: "D7", nivel: "ALERTA", entidad_tipo: "FACTURA", entidad_id: factura_id, valor: total, unidad: "COP",
    detalle: `Posible duplicado: mismo NIT ${s.proveedor_nit}, total y fecha que ${otra.id} con otro CUFE`, evidencia: { otra: otra.id } });
  const r = await registrar({ emergencia_id: e, tipo: "RECIBIDO", id: crypto.randomUUID(), factura_id: factura_id, lugar: texto(f.get("lugar")),
    municipio_dane: texto(f.get("municipio")), evidencia: `${rec.nombre} sha256:${rec.sha256}`, cantidades: { 1: Number(texto(f.get("recibida")).replace(",", ".")) },
    usuario: u.id, motivo: "Constancia de recibido" } as Pedido);
  const alertas = (d.alertas ?? []).map((a) => `${a.regla}: ${a.detalle}`);
  volver(RUTA, e, { ok: r.aceptado, regla: r.aceptado ? undefined : r.regla,
    motivo: `${dian.simulada ? "CUFE validado (SIMULADO)" : "CUFE validado en la DIAN"} · factura ${numero} aceptada${alertas.length ? ` con alerta: ${alertas.join("; ")}` : ""}` +
      `${otra ? " · alerta D7 posible duplicado" : ""} · recibido: ${r.aceptado ? "registrado" : `rechazado (${r.regla}: ${r.motivo})`}` });
}


// Derecho de respuesta (ADR 0037): el contratista responde un reporte sobre SU asignación sin saber quién reportó.
export async function responderReporte(f: FormData) {
  const e = texto(f.get("e")), rid = texto(f.get("reporte")), txt = texto(f.get("texto"));
  const u = await operador(ACCION_ROL.responder_reporte, e, `responder el reporte ${rid}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  if (txt.length < 10) volver(RUTA, e, { ok: false, regla: "RESPUESTA", motivo: "escribí la respuesta (mínimo 10 caracteres)" });
  const [r] = await q<{ objetivo: string }>(`SELECT objetivo FROM reportes_vigentes WHERE id = {id:String} AND emergencia_id = {e:String}`, { id: rid, e });
  const [mia] = r ? await q<{ id: string }>(`SELECT id FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND asignacion_id = {a:String} AND solicitante = {u:String}`,
    { e, a: r.objetivo, u: u.id }) : [];
  if (!mia) volver(RUTA, e, { ok: false, regla: "R1", motivo: `el reporte ${rid} no es sobre una asignación de ${u.id}` });
  await insertar("respuestas_reporte", [{ id: crypto.randomUUID(), emergencia_id: e, reporte_id: rid, respondido_por: u.id, texto: txt }]);
  volver(RUTA, e, { ok: true, motivo: "Respuesta registrada: se publica junto al hallazgo si se confirma" });
}
