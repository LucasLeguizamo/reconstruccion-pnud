"use server";
// Mis proyectos (contratista): radicar un proyecto ante las entidades validadoras y apelar una decisión ante segunda
// instancia. Al radicar se fijan los bloqueos automáticos (cupo, rubro bloqueado) y se asigna un validador al azar,
// con rotación por rubro y zona y sin conflicto de interés con la empresa (PARAMETROS §26).
import { INSTANCIA } from "@/components/proyecto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { q } from "@/lib/ch.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { aCH, alerta, cop, cuadre, entero, esUsuario, insertar, operador, prm, sha256Archivo, texto, volver } from "@/lib/paneles.ts";
import { comprasSimilares, fraccionamiento, type Compra } from "@/lib/similitud.ts";
import { empresaPorNit } from "@/lib/empresas/lectura.ts";
import { asignar, proyecto, registrarEvento, scoreProveedor } from "@/lib/proyectos/datos.ts";
import { justificacionValida } from "@/lib/proyectos/reglas.ts";

const RUTA = "/contractors/proyectos";
const PRM_SIM = ["sim_ventana_dias", "sim_alerta_media", "sim_alerta_alta", "sim_peso_unspsc", "sim_peso_objeto", "sim_peso_items",
  "sim_fracc_ventana_dias", "sim_fracc_min_compras", "fracc_umbral_cop", "fracc_banda_debajo"] as const;

// Score del proveedor en la emergencia (PARAMETROS §5): si la empresa todavía no está validada como proveedor aquí, se
// valida con Croma (S1, S3, S7, S8). La compuerta lo exige para comprometer el cupo cuando se apruebe el proyecto.
// Caso 2 sobre proyectos: misma emergencia y municipio (la entidad que contrata es la emergencia). Alerta, nunca bloqueo.
async function similares(e: string, id: string, nuevo: Compra) {
  const hist = await q<{ id: string; municipio_dane: string; nombre: string; objeto: string; monto: string; fecha: string; empresa_nit: string }>(
    `SELECT id, municipio_dane, nombre, objeto, monto, toString(toDate(ts)) AS fecha, empresa_nit FROM proyectos FINAL
     WHERE emergencia_id = {e:String} AND id != {id:String} AND estado != 'RECHAZADO'`, { e, id });
  const p = await prm(e, PRM_SIM);
  const historial: Compra[] = hist.map((h) => ({ id: h.id, entidad: e, municipio_dane: h.municipio_dane, unspsc: "", objeto: `${h.nombre}. ${h.objeto}`,
    items: [], monto: Number(h.monto), fecha: h.fecha, proveedor_nit: h.empresa_nit }));
  return { sim: comprasSimilares(nuevo, historial, p), fr: fraccionamiento(nuevo, historial, p), p };
}

export async function radicarProyecto(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.solicitar_gasto, e, "radicar un proyecto");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const [ue] = await q<{ nit: string }>(`SELECT nit FROM usuarios_entidad_vigente WHERE usuario_id = {u:String}`, { u: u.id });
  const emp = ue?.nit ? await empresaPorNit(ue.nit) : null;
  if (!emp) volver(RUTA, e, { ok: false, regla: "EMPRESA", motivo: "tu usuario no está atado a una empresa registrada con RUT y Cámara de Comercio" });
  if (emp.estado !== "HABILITADA")
    volver(RUTA, e, { ok: false, regla: "EMPRESA", motivo: `tu empresa está ${emp.estado.replace("_", " ").toLowerCase()}: solo una empresa habilitada por una entidad validadora radica proyectos` });

  const nombre = texto(f.get("nombre")), objeto = texto(f.get("objeto")), rubro = texto(f.get("rubro")), municipio = texto(f.get("municipio"));
  const monto = entero(f.get("monto"));
  if (nombre.length < 5 || objeto.length < 15 || !rubro || !(monto > 0))
    volver(RUTA, e, { ok: false, regla: "PROYECTO", motivo: "faltan el nombre, un objeto de al menos 15 caracteres, el rubro o un monto válido" });
  const doc = await sha256Archivo(f.get("documento"));
  const esPdf = doc.bytes && doc.bytes.length > 4 && new TextDecoder().decode(doc.bytes.slice(0, 5)) === "%PDF-";
  if (!esPdf) volver(RUTA, e, { ok: false, regla: "PROYECTO", motivo: "el documento del proyecto es obligatorio y debe ser un PDF" });

  const fila = (await cuadre(e)).find((r) => r.rubro === rubro);
  if (!fila) volver(RUTA, e, { ok: false, regla: "RUBRO", motivo: `el rubro ${rubro} no existe en ${e}` });
  const bloqueos: string[] = [];
  if (fila.estado === "BLOQUEADO" || fila.estado === "SOBREGIRADO") bloqueos.push(`rubro ${rubro} ${fila.estado.toLowerCase()}`);
  else if (monto > Number(fila.disponible)) bloqueos.push(`sin cupo: pide ${cop(monto)} y ${rubro} tiene ${cop(fila.disponible)} disponible`);

  const dir = join(process.cwd(), "..", ".anexos");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, `${doc.sha256}.pdf`), doc.bytes!);

  const id = `PRY-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  const a = await asignar({ emergencia_id: e, rubro, municipio_dane: municipio, empresa_nit: emp.nit });
  const estado = bloqueos.length ? "BLOQUEADO" : a.id ? "EN_REVISION" : "RADICADO";
  await insertar("proyectos", [{ id, emergencia_id: e, contratista: u.id, empresa_nit: emp.nit, razon_social: emp.razon_social, nombre, objeto, rubro,
    municipio_dane: municipio, monto, estado, urgente: 0, validador: a.id, asignacion_motivo: a.motivo, excepcion: "NINGUNA", excepcion_firmas: [], bloqueos,
    documento_sha256: doc.sha256, documento_nombre: doc.nombre, version: 1, usuario: u.id, ts: aCH() }]);
  await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "RADICADO", a_estado: estado, usuario: u.id, entidad: emp.razon_social,
    justificacion: `Radicado por ${emp.razon_social}: ${nombre}`, evidencia: `${doc.nombre} sha256:${doc.sha256}`, detalle: JSON.stringify({ monto, rubro, municipio }) });
  await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "ASIGNADO", usuario: "sistema", justificacion: a.motivo,
    detalle: JSON.stringify({ validador: a.id, conflictos: a.conflictos, faltan: a.faltan }) });
  for (const c of a.conflictos) {
    await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "CONFLICTO", usuario: "sistema",
      justificacion: `Conflicto de interés de ${c.validador}: ${c.hallazgos.map((h) => `${h.fuente} · ${h.texto}`).join("; ")}`,
      detalle: JSON.stringify(c) });
    if (c.hallazgos.some((h) => h.bloquea))
      await alerta(e, { regla: "CONFLICTO", nivel: "ALERTA", entidad_tipo: "PROYECTO", entidad_id: id, simulada: c.hallazgos.some((h) => h.simulada),
        detalle: `${c.validador} excluido del proyecto ${id}: ${c.hallazgos.filter((h) => h.bloquea).map((h) => h.texto).join("; ")}` });
  }
  if (a.alertas.length) {
    const texto = a.alertas.map((h) => `${h.fuente} · ${h.texto}`).join("; ");
    await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "ALERTA_VINCULADO", usuario: "sistema", justificacion: `Alerta sobre la empresa: ${texto}`,
      detalle: JSON.stringify({ hallazgos: a.alertas }) });
    await alerta(e, { regla: "VINCULADO_PEP", nivel: "ALERTA", entidad_tipo: "PROYECTO", entidad_id: id, simulada: a.alertas.some((h) => h.simulada), detalle: `${id}: ${texto}` });
  }
  const sc = await scoreProveedor(e, emp.nit, u.id, id);
  const { sim, fr, p: ps } = await similares(e, id, { id, entidad: e, municipio_dane: municipio, unspsc: "", objeto: `${nombre}. ${objeto}`, items: [], monto,
    fecha: aCH().slice(0, 10), proveedor_nit: emp.nit });
  if (sim[0]) {
    const x = sim[0];
    await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "ALERTA_SIMILAR", usuario: "sistema",
      justificacion: `Compra similar ${x.nivel} (${x.puntaje}/100) a ${x.compra.id}: ${x.explicacion}`,
      detalle: JSON.stringify({ comparada: x.compra.id, puntaje: x.puntaje, nivel: x.nivel, explicacion: x.explicacion }) });
    await alerta(e, { regla: "SIMILAR", nivel: "ALERTA", entidad_tipo: "PROYECTO", entidad_id: id, valor: x.puntaje, unidad: "puntos",
      umbral: x.nivel === "ALTA" ? ps.sim_alerta_alta : ps.sim_alerta_media, detalle: `${id}: compra similar ${x.nivel} (${x.puntaje}/100) a ${x.compra.id}: ${x.explicacion}`,
      evidencia: { comparada: x.compra.id } });
  }
  if (fr) {
    await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "ALERTA_SIMILAR", usuario: "sistema", justificacion: fr.detalle,
      detalle: JSON.stringify({ fraccionamiento: fr.compras.map((c) => c.id), suma: fr.suma }) });
    await alerta(e, { regla: "SIMILAR_FRACC", nivel: "ALERTA", entidad_tipo: "PROYECTO", entidad_id: id, valor: fr.suma, umbral: ps.fracc_umbral_cop, unidad: "COP",
      detalle: `${id}: ${fr.detalle}`, evidencia: { compras: fr.compras.map((c) => c.id) } });
  }
  if (bloqueos.length) {
    await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "BLOQUEO_AUTOMATICO", a_estado: "BLOQUEADO", usuario: "sistema",
      justificacion: `Bloqueo automático: ${bloqueos.join("; ")}. Solo se levanta con dos firmas de entidades distintas.` });
    await alerta(e, { regla: "BLOQUEO_PROYECTO", nivel: "BLOQUEA", entidad_tipo: "PROYECTO", entidad_id: id, detalle: `${id}: ${bloqueos.join("; ")}` });
  }
  volver(RUTA, e, { ok: !bloqueos.length, regla: bloqueos.length ? "BLOQUEO" : undefined,
    motivo: bloqueos.length ? `Proyecto ${id} radicado y retenido: ${bloqueos.join("; ")}`
      : `Proyecto ${id} radicado. ${a.id ? "Se asignó un validador al azar entre los habilitados." : a.motivo}` +
        `${sc.score !== null ? ` Score del proveedor: ${sc.score} (${sc.estado.replaceAll("_", " ").toLowerCase()}).` : ""}` +
        `${sim[0] ? ` Alerta de compra similar ${sim[0].nivel.toLowerCase()} (${sim[0].puntaje}/100) con ${sim[0].compra.id}.` : ""}` });
}

const INSTANCIAS = ["CONTRALORIA", "PROCURADURIA", "VEEDURIA"];

export async function apelarProyecto(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("proyecto"));
  const u = await operador(ACCION_ROL.solicitar_gasto, e, `apelar la decisión sobre ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const p = await proyecto(id);
  if (!p || p.contratista !== u.id) volver(RUTA, e, { ok: false, regla: "APELACION", motivo: `el proyecto ${id} no es tuyo` });
  if (!["RECHAZADO", "BLOQUEADO", "OBSERVADO"].includes(p.estado))
    volver(RUTA, e, { ok: false, regla: "APELACION", motivo: "solo se apela un proyecto rechazado, bloqueado u observado" });
  const motivo = texto(f.get("motivo")), instancia = texto(f.get("instancia"));
  const mal = justificacionValida(motivo);
  if (mal || !INSTANCIAS.includes(instancia)) volver(RUTA, e, { ok: false, regla: "APELACION", motivo: mal ?? "elige la segunda instancia" });
  const [abierta] = await q<{ id: string }>(`SELECT id FROM apelaciones FINAL WHERE objeto_id = {p:String} AND estado = 'RADICADA'`, { p: id });
  if (abierta) volver(RUTA, e, { ok: false, regla: "APELACION", motivo: `ya hay una apelación en curso (${abierta.id})` });
  const ap = `APL-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  await insertar("apelaciones", [{ id: ap, emergencia_id: e, objeto_tipo: "PROYECTO", objeto_id: id, origen: "CONTRATISTA", solicitante: u.id, instancia,
    motivo, estado: "RADICADA", decision_apelada: p.estado, version: 1, ts: aCH() }]);
  await registrarEvento({ proyecto_id: id, emergencia_id: e, tipo: "APELACION", de_estado: p.estado, usuario: u.id,
    justificacion: `Apelación ${ap} ante ${instancia.toLowerCase()}: ${motivo}` });
  volver(RUTA, e, { ok: true, motivo: `Apelación ${ap} radicada ante ${INSTANCIA[instancia] ?? instancia}: la decide una segunda instancia, no el validador que decidió.` });
}
