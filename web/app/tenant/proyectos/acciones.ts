"use server";
// Tablero de proyectos de las entidades validadoras (PARAMETROS §26). Cada acción verifica rol en el servidor, exige
// justificación (y evidencia en las decisiones), escribe una versión nueva del proyecto y un evento encadenado en el
// registro de decisiones. Nunca UPDATE ni DELETE.
import { redirect } from "next/navigation";
import { alertaR1, autenticar, usuarioActual } from "@/lib/sesion.ts";
import { conflictoFunciones, tieneRol, type Rol } from "@/lib/permisos.ts";
import { alerta, avisarAgotamiento, cuadre, entidadDe, marcarSimilar, sha256Archivo, texto } from "@/lib/paneles.ts";
import { MARCAS_SIMILAR } from "@/lib/similitud.ts";
import { idIntento, registrar, type Pedido } from "@/lib/libro.ts";
import { asignar, guardarProyecto, proyecto, registrarEvento, scoreProveedor, type Proyecto } from "@/lib/proyectos/datos.ts";
import { q } from "@/lib/ch.ts";
import { ESTADOS, justificacionValida, patrones, separacionPago, transicion, type EstadoProyecto } from "@/lib/proyectos/reglas.ts";

function volver(id: string, r: { ok: boolean; motivo: string }): never {
  redirect(`/tenant/proyectos?${new URLSearchParams({ ver: id, [r.ok ? "ok" : "err"]: r.motivo })}#detalle`);
}

// Sesión + uno de los roles en la emergencia del proyecto; si no, alerta R1 y vuelve con el motivo.
async function quien(id: string, roles: Rol[], accion: string): Promise<{ u: NonNullable<Awaited<ReturnType<typeof usuarioActual>>>; p: Proyecto }> {
  const [u, p] = await Promise.all([usuarioActual(), proyecto(id)]);
  if (!p) volver(id, { ok: false, motivo: `el proyecto ${id} no existe` });
  if (!u || !roles.some((r) => tieneRol(u.roles, r, p.emergencia_id))) {
    const motivo = `«${accion}» requiere rol ${roles.join(" o ")} en ${p.emergencia_id}`;
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: u?.id ?? "anonimo", accion, detalle: `${u?.id ?? "Sin sesión"}: ${motivo}`, extra: { proyecto: id } });
    volver(id, { ok: false, motivo });
  }
  return { u, p };
}

async function evidenciaDe(f: FormData) {
  const a = await sha256Archivo(f.get("evidencia_archivo"));
  return [texto(f.get("evidencia")), a.sha256 ? `${a.nombre} sha256:${a.sha256}` : ""].filter(Boolean).join(" · ");
}

// Segunda firma en el mismo equipo: APROBADOR vigente, con su PIN, de una entidad distinta a la de quien decide.
async function segunda(f: FormData, u: { id: string }, e: string): Promise<{ firmas: string[]; error?: string }> {
  const aprobador = texto(f.get("aprobador"));
  if (!aprobador) return { firmas: [u.id] };
  const propia = conflictoFunciones({ tipo: "FIRMA", solicitante: u.id, aprobadores: [aprobador] });
  if (propia) return { firmas: [u.id], error: propia };
  const a = await autenticar(aprobador, texto(f.get("pin_aprobador")));
  if (!a) return { firmas: [u.id], error: `PIN incorrecto para ${aprobador}` };
  if (!tieneRol(a.roles, "APROBADOR", e)) return { firmas: [u.id], error: `${aprobador} no tiene rol APROBADOR en ${e}` };
  const [mia, suya] = await Promise.all([entidadDe(u.id), entidadDe(aprobador)]);
  const otra = conflictoFunciones({ tipo: "ENTIDAD", solicitante: u.id, aprobador, entidad_solicitante: mia.entidad, entidad_aprobador: suya.entidad });
  if (otra) return { firmas: [u.id], error: otra.replace("el cambio de presupuesto", "levantar un bloqueo") };
  return { firmas: [u.id, aprobador] };
}

export async function decidirProyecto(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["REVISOR_COMPRAS", "COORDINADOR"], `decidir el proyecto ${id}`);
  const a = texto(f.get("a")) as EstadoProyecto;
  if (!ESTADOS.includes(a)) volver(id, { ok: false, motivo: "elige a qué columna pasa el proyecto" });
  if (a === "PAGO_AUTORIZADO") {
    const motivo = "el pago lo autoriza Pagos, no quien validó el proyecto (separación de funciones)";
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: u.id, accion: "autorizar pago de un proyecto que validó", detalle: `${u.id} intentó autorizar el pago de ${id}: ${motivo}`, extra: { proyecto: id } });
    volver(id, { ok: false, motivo });
  }
  if (p.validador !== u.id) {
    const motivo = p.validador ? `el proyecto está asignado al azar a otro validador; solo ese validador decide (o Coordinación lo reasigna)`
      : "el proyecto no tiene validador asignado: Coordinación debe asignarlo";
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: u.id, accion: "decidir proyecto ajeno", detalle: `${u.id} intentó decidir ${id}: ${motivo}`, extra: { proyecto: id } });
    volver(id, { ok: false, motivo });
  }
  const justificacion = texto(f.get("justificacion"));
  const evidencia = await evidenciaDe(f);
  const sinJ = justificacionValida(justificacion);
  if (sinJ || !evidencia) volver(id, { ok: false, motivo: sinJ ?? "toda decisión exige evidencia: una referencia o un archivo (se guarda su SHA-256)" });
  const s = await segunda(f, u, p.emergencia_id);
  if (s.error) {
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: texto(f.get("aprobador")), accion: "segunda firma de proyecto", detalle: `${id}: ${s.error}`, extra: { decide: u.id } });
    volver(id, { ok: false, motivo: s.error });
  }
  const t = transicion(p, a, s.firmas.length);
  if (t) volver(id, { ok: false, motivo: t });

  // Aprobar = comprometer el cupo en la compuerta (ASIGNACION en el libro): cupo, proveedor validado, máximo por
  // asignación, S2/S4/S6, fraccionamiento y firmas. Si la compuerta rechaza, el proyecto no avanza y el rechazo queda en el libro.
  const marca = texto(f.get("marca_similar"));
  const [abierta] = await q<{ n: string }>(`SELECT count() AS n FROM alertas FINAL WHERE emergencia_id = {e:String} AND entidad_tipo = 'PROYECTO'
    AND entidad_id = {id:String} AND regla IN ('SIMILAR', 'SIMILAR_FRACC') AND estado = 'ABIERTA'`, { e: p.emergencia_id, id });
  if (Number(abierta?.n) > 0 && a === "APROBADO" && marca !== "COMPLEMENTARIA" && marca !== "POSIBLE_DUPLICIDAD")
    volver(id, { ok: false, motivo: "hay una alerta de compra similar: márcala como complementaria o como posible duplicidad antes de aprobar" });
  if (marca === "COMPLEMENTARIA" || marca === "POSIBLE_DUPLICIDAD") {
    const n = await marcarSimilar(p.emergencia_id, "PROYECTO", id, marca, u.id, justificacion);
    if (n) await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "MARCA_SIMILAR", usuario: u.id,
      justificacion: `Compra similar marcada como ${MARCAS_SIMILAR[marca]}: ${justificacion}`, detalle: JSON.stringify({ marca }) });
  }

  let asignacion = "";
  if (a === "APROBADO") {
    const [val] = await q<{ n: string }>(`SELECT count() AS n FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`,
      { e: p.emergencia_id, n: p.empresa_nit });
    if (!Number(val?.n)) await scoreProveedor(p.emergencia_id, p.empresa_nit, u.id, id);
    const pedido = { emergencia_id: p.emergencia_id, tipo: "ASIGNACION", id: await idIntento(p.emergencia_id, `${id}:asig`), rubro: p.rubro, monto: p.monto, proveedor_nit: p.empresa_nit,
      usuario: u.id, aprobaciones: s.firmas.filter((x) => x !== u.id), motivo: `${p.nombre} (proyecto ${id})`, municipio_dane: p.municipio_dane,
      item_catalogo: "", id_secop: "" } as Pedido;
    const d = await registrar(pedido);
    if (!d.aceptado) {
      await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "CUPO_RECHAZADO", usuario: u.id, justificacion: `La compuerta no comprometió el cupo (${d.regla}): ${d.motivo}`,
        detalle: JSON.stringify({ regla: d.regla, motivo: d.motivo, asignacion: pedido.id }) });
      volver(id, { ok: false, motivo: `La compuerta no compromete el cupo (${d.regla}): ${d.motivo}${d.regla === "FIRMAS" || d.regla === "D5" ? ". Agrega la segunda firma de un aprobador de otra entidad." : ""}` });
    }
    asignacion = pedido.id;
    await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "CUPO_COMPROMETIDO", usuario: u.id,
      justificacion: `Cupo comprometido en ${p.rubro} por la compuerta (asignación ${pedido.id})${d.repetido ? ", ya estaba en el libro" : ""}` +
        `${d.alertas?.length ? ` · ${d.alertas.map((x) => `${x.regla}: ${x.detalle}`).join("; ")}` : ""}`,
      detalle: JSON.stringify({ asignacion: pedido.id, alertas: d.alertas ?? [] }) });
    await avisarAgotamiento(p.emergencia_id, p.rubro);
  }

  const disponible = Number((await cuadre(p.emergencia_id)).find((r) => r.rubro === p.rubro)?.disponible ?? 0);
  const levanta = (p.estado === "BLOQUEADO" || p.bloqueos.length > 0) && s.firmas.length >= 2 && a !== "BLOQUEADO" && a !== "RECHAZADO";
  const { entidad } = await entidadDe(u.id);
  await guardarProyecto(p, { estado: a, ...(levanta ? { bloqueos: [] } : {}) }, u.id);
  const ev = await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "DECISION", de_estado: p.estado, a_estado: a, usuario: u.id, entidad,
    firmas: s.firmas, justificacion, evidencia, detalle: JSON.stringify({ monto: p.monto, disponible, contratista: p.contratista, levanta_bloqueo: levanta }) });
  for (const x of patrones([{ proyecto_id: id, validador: u.id, contratista: p.contratista, a_estado: a, ts: ev.ts, monto: p.monto, disponible }]))
    await alerta(p.emergencia_id, { regla: `PATRON_${x.regla}`, nivel: "ALERTA", entidad_tipo: "VALIDADOR", entidad_id: u.id, detalle: `${u.id} ${x.texto}`,
      valor: x.valor, umbral: x.umbral });
  volver(id, { ok: true, motivo: `${id} pasa a ${a.replace("_", " ").toLowerCase()}${levanta ? " con dos firmas de entidades distintas: bloqueo levantado" : ""}` +
    `${asignacion ? `; cupo comprometido en el libro (${asignacion})` : ""}. Quedó en el registro de decisiones.` });
}

export async function marcarUrgente(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["REVISOR_COMPRAS", "COORDINADOR"], `marcar urgencia de ${id}`);
  const motivo = texto(f.get("motivo"));
  const sinJ = justificacionValida(motivo);
  if (sinJ) volver(id, { ok: false, motivo: sinJ });
  const urgente = p.urgente ? 0 : 1;
  await guardarProyecto(p, { urgente, urgencia_motivo: urgente ? motivo : "" }, u.id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "URGENCIA", usuario: u.id, entidad: (await entidadDe(u.id)).entidad,
    justificacion: `${urgente ? "Marcado urgente" : "Deja de ser urgente"}: ${motivo}` });
  volver(id, { ok: true, motivo: urgente ? `${id} marcado urgente: sube al inicio de su columna` : `${id} ya no es urgente` });
}

export async function solicitarExcepcion(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["REVISOR_COMPRAS", "COORDINADOR"], `pedir excepción de pago rápido para ${id}`);
  if (!p.urgente) volver(id, { ok: false, motivo: "la excepción de pago rápido solo se pide para un proyecto marcado urgente" });
  if (p.excepcion === "SOLICITADA" || p.excepcion === "APROBADA") volver(id, { ok: false, motivo: `la excepción ya está ${p.excepcion.toLowerCase()}` });
  if (p.validador !== u.id && !tieneRol(u.roles, "COORDINADOR", p.emergencia_id))
    volver(id, { ok: false, motivo: "la pide el validador asignado o Coordinación" });
  const motivo = texto(f.get("motivo")), evidencia = await evidenciaDe(f);
  const sinJ = justificacionValida(motivo);
  if (sinJ || !evidencia) volver(id, { ok: false, motivo: sinJ ?? "la excepción exige evidencia de la urgencia" });
  await guardarProyecto(p, { excepcion: "SOLICITADA", excepcion_motivo: motivo, excepcion_firmas: [u.id] }, u.id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "EXCEPCION_SOLICITADA", usuario: u.id, entidad: (await entidadDe(u.id)).entidad,
    firmas: [u.id], justificacion: motivo, evidencia });
  volver(id, { ok: true, motivo: "Excepción solicitada: la aprueba un APROBADOR de otra entidad desde su sesión" });
}

export async function decidirExcepcion(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["APROBADOR"], `aprobar la excepción de pago rápido de ${id}`);
  if (p.excepcion !== "SOLICITADA") volver(id, { ok: false, motivo: "no hay una excepción pendiente" });
  const solicitante = p.excepcion_firmas[0] ?? "";
  const [mia, suya] = await Promise.all([entidadDe(u.id), entidadDe(solicitante)]);
  const r1 = conflictoFunciones({ tipo: "EXCEPCION", solicitante, aprobador: u.id, excepcion: `pago rápido ${id}` }) ??
    conflictoFunciones({ tipo: "ENTIDAD", solicitante, aprobador: u.id, entidad_solicitante: suya.entidad, entidad_aprobador: mia.entidad });
  if (r1) {
    const motivo = r1.replace("el cambio de presupuesto", "la excepción");
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: u.id, accion: "aprobar excepción", detalle: motivo, extra: { proyecto: id } });
    volver(id, { ok: false, motivo });
  }
  const justificacion = texto(f.get("justificacion"));
  const sinJ = justificacionValida(justificacion);
  if (sinJ) volver(id, { ok: false, motivo: sinJ });
  const aprueba = f.get("decision") === "APROBADA";
  await guardarProyecto(p, { excepcion: aprueba ? "APROBADA" : "NEGADA", excepcion_firmas: [solicitante, u.id] }, u.id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: aprueba ? "EXCEPCION_APROBADA" : "EXCEPCION_NEGADA", usuario: u.id,
    entidad: mia.entidad, firmas: [solicitante, u.id], justificacion, detalle: JSON.stringify({ entidades: [suya.entidad, mia.entidad] }) });
  volver(id, { ok: true, motivo: aprueba ? `Excepción aprobada por ${suya.entidad} y ${mia.entidad}: el pago puede autorizarse antes de finalizar y se publica en Transparencia`
    : "Excepción negada" });
}

export async function reasignarProyecto(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["COORDINADOR"], `reasignar ${id}`);
  const motivo = texto(f.get("motivo"));
  const sinJ = justificacionValida(motivo);
  if (sinJ) volver(id, { ok: false, motivo: sinJ });
  const a = await asignar(p, p.validador ? [p.validador] : []);
  if (!a.id) volver(id, { ok: false, motivo: a.motivo });
  await guardarProyecto(p, { validador: a.id, asignacion_motivo: a.motivo, ...(p.estado === "RADICADO" && !p.bloqueos.length ? { estado: "EN_REVISION" as const } : {}) }, u.id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "REASIGNADO", usuario: u.id, entidad: (await entidadDe(u.id)).entidad,
    justificacion: `${motivo} · ${a.motivo}`, detalle: JSON.stringify({ validador: a.id, anterior: p.validador, conflictos: a.conflictos }) });
  volver(id, { ok: true, motivo: `Reasignado al azar: ${a.motivo}` });
}

// Autorizar el pago (control 11): rol PAGADOR, nunca quien decidió sobre el proyecto ni quien firmó su excepción.
export async function autorizarPago(f: FormData) {
  const id = texto(f.get("proyecto"));
  const { u, p } = await quien(id, ["PAGADOR"], `autorizar el pago de ${id}`);
  const decisores = (await q<{ u: string }>(`SELECT DISTINCT usuario AS u FROM proyecto_eventos WHERE proyecto_id = {p:String} AND tipo = 'DECISION'`, { p: id })).map((x) => x.u);
  const sep = separacionPago(u.id, p, decisores);
  if (sep) {
    await alertaR1({ emergencia_id: p.emergencia_id, usuario: u.id, accion: "autorizar pago de un proyecto que validó", detalle: `${id}: ${sep}`, extra: { proyecto: id } });
    volver(id, { ok: false, motivo: sep });
  }
  const justificacion = texto(f.get("justificacion"));
  const evidencia = await evidenciaDe(f);
  const sinJ = justificacionValida(justificacion);
  if (sinJ || !evidencia) volver(id, { ok: false, motivo: sinJ ?? "autorizar un pago exige evidencia: orden de pago, factura o acta" });
  const t = transicion(p, "PAGO_AUTORIZADO", 1);
  if (t) volver(id, { ok: false, motivo: t });
  const { entidad } = await entidadDe(u.id);
  await guardarProyecto(p, { estado: "PAGO_AUTORIZADO" }, u.id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p.emergencia_id, tipo: "PAGO_AUTORIZADO", de_estado: p.estado, a_estado: "PAGO_AUTORIZADO", usuario: u.id,
    entidad, firmas: [u.id], justificacion, evidencia, detalle: JSON.stringify({ monto: p.monto, validador: p.validador, decisores, excepcion: p.excepcion }) });
  volver(id, { ok: true, motivo: `Pago de ${id} autorizado por ${u.nombre} (${entidad}), sin participación de quien validó el proyecto. Quedó en el registro de decisiones.` });
}
