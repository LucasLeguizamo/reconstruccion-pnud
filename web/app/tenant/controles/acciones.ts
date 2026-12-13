"use server";
// Segunda instancia y auditoría aleatoria (PARAMETROS §26). Las resuelve CONTROL (Contraloría): la entidad que decidió
// en primera instancia no resuelve su propia apelación. Todo queda como versión nueva y en el registro de decisiones.
import { redirect } from "next/navigation";
import { q } from "@/lib/ch.ts";
import { alertaR1, usuarioActual } from "@/lib/sesion.ts";
import { aCH, insertar, nuevaVersion, texto } from "@/lib/paneles.ts";
import { asignar, guardarProyecto, proyecto, registrarEvento } from "@/lib/proyectos/datos.ts";
import { CERRADOS, justificacionValida, muestraAuditoria } from "@/lib/proyectos/reglas.ts";

function volver(r: { ok: boolean; motivo: string }, ancla = ""): never {
  redirect(`/tenant/controles?${new URLSearchParams({ [r.ok ? "ok" : "err"]: r.motivo })}${ancla}`);
}

async function control(accion: string) {
  const u = await usuarioActual();
  if (!u || !u.roles.some((r) => r.rol === "CONTROL")) {
    await alertaR1({ emergencia_id: "*", usuario: u?.id ?? "anonimo", rol: "CONTROL", accion, detalle: `${u?.id ?? "Sin sesión"} intentó «${accion}» sin rol CONTROL` });
    volver({ ok: false, motivo: `«${accion}» lo hace la segunda instancia (rol CONTROL)` });
  }
  return u;
}

export async function resolverApelacion(f: FormData) {
  const u = await control("resolver una apelación");
  const id = texto(f.get("apelacion")), resolucion = texto(f.get("resolucion"));
  const decision = f.get("decision") === "REVOCA" ? "REVOCA" : "CONFIRMA";
  const sinJ = justificacionValida(resolucion);
  if (sinJ) volver({ ok: false, motivo: sinJ }, "#apelaciones");
  const [a] = await q<Record<string, unknown> & { objeto_tipo: string; objeto_id: string; estado: string; version: number; instancia: string; emergencia_id: string }>(
    `SELECT *, toString(objeto_tipo) AS objeto_tipo, toString(estado) AS estado, toString(instancia) AS instancia FROM apelaciones FINAL WHERE id = {id:String}`, { id });
  if (!a || a.estado !== "RADICADA") volver({ ok: false, motivo: `la apelación ${id} no está pendiente` }, "#apelaciones");
  await insertar("apelaciones", [{ ...a, estado: decision, resolucion, resuelve: u.id, version: Number(a.version) + 1, ts: aCH() }]);

  let efecto = "";
  if (a.objeto_tipo === "PROYECTO") {
    const p = await proyecto(a.objeto_id);
    if (p && decision === "REVOCA") {
      const [ult] = await q<{ usuario: string }>(`SELECT usuario FROM proyecto_eventos WHERE proyecto_id = {p:String} AND tipo = 'DECISION' ORDER BY ts DESC LIMIT 1`, { p: p.id });
      const r = await asignar(p, [ult?.usuario, p.validador].filter(Boolean) as string[]);
      const estado = p.bloqueos.length ? "BLOQUEADO" : "EN_REVISION";
      await guardarProyecto(p, { estado, validador: r.id, asignacion_motivo: r.motivo }, u.id);
      efecto = p.bloqueos.length ? " El proyecto sigue retenido por su bloqueo automático." : ` Vuelve a revisión con otro validador elegido al azar.`;
      await registrarEvento({ proyecto_id: p.id, emergencia_id: p.emergencia_id, tipo: "APELACION_RESUELTA", de_estado: p.estado, a_estado: estado, usuario: u.id,
        entidad: "CONTRALORIA", justificacion: `Segunda instancia revoca: ${resolucion}`, detalle: JSON.stringify({ apelacion: id, validador: r.id }) });
    } else if (p) {
      await registrarEvento({ proyecto_id: p.id, emergencia_id: p.emergencia_id, tipo: "APELACION_RESUELTA", usuario: u.id, entidad: "CONTRALORIA",
        justificacion: `Segunda instancia confirma: ${resolucion}`, detalle: JSON.stringify({ apelacion: id }) });
    }
  } else if (decision === "REVOCA") {
    await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", a.objeto_id, { estado: "EN_REVISION", revisado_por: u.id, motivo: `Segunda instancia revoca el descarte: ${resolucion}` });
    efecto = " El reporte vuelve a revisión.";
  }
  volver({ ok: true, motivo: `Apelación ${id}: la segunda instancia ${decision === "REVOCA" ? "revoca" : "confirma"} la decisión.${efecto}` }, "#apelaciones");
}

export async function registrarAuditoria(f: FormData) {
  const u = await control("registrar una auditoría");
  const id = texto(f.get("proyecto")), nota = texto(f.get("nota"));
  const sinJ = justificacionValida(nota);
  if (sinJ) volver({ ok: false, motivo: sinJ }, "#auditoria");
  const cerrados = await q<{ id: string }>(`SELECT id FROM proyectos FINAL WHERE toString(estado) IN {c:Array(String)}`, { c: CERRADOS });
  if (!muestraAuditoria(cerrados.map((x) => x.id)).includes(id))
    volver({ ok: false, motivo: `${id} no está en la muestra aleatoria: la Contraloría no elige qué casos audita` }, "#auditoria");
  const p = await proyecto(id);
  await registrarEvento({ proyecto_id: id, emergencia_id: p!.emergencia_id, tipo: "AUDITORIA", usuario: u.id, entidad: "CONTRALORIA",
    justificacion: nota, detalle: JSON.stringify({ hallazgo: f.get("hallazgo") === "si" }) });
  volver({ ok: true, motivo: `Auditoría de ${id} registrada. Solo lectura: no cambia la decisión del caso.` }, "#auditoria");
}
