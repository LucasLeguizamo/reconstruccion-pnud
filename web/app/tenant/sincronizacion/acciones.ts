"use server";
// Acciones del módulo de sincronización (PARAMETROS §25): correr una sincronización ya (SUPERVISOR) y decidir un
// hallazgo (el validador: registrar en la plataforma, escalar a la Contraloría o descartar, siempre con justificación).
// La alerta queda con una versión nueva que dice qué se decidió, quién y por qué; nada se borra.
import { q } from "@/lib/ch.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { aCH, esUsuario, insertar, operador, texto, volver } from "@/lib/paneles.ts";
import { justificacionValida } from "@/lib/proyectos/reglas.ts";
import { DECISIONES_SYNC, type DecisionSync } from "@/lib/sincronizacion.ts";

const RUTA = "/tenant/sincronizacion";

export async function sincronizarYa(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.sincronizar, e, "sincronizar con SECOP");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const { sincronizar } = await import("@/lib/sync.ts");
  const r = await sincronizar(e, u.id, "MANUAL");
  const caidas = Object.entries(r.fuentes).filter(([, v]) => !v.ok).map(([k]) => k);
  const hallazgos = Object.entries(r.resumen).filter(([k, n]) => n && k !== "OK").map(([k, n]) => `${k} ${n}`);
  volver(RUTA, e, { ok: true, motivo: `Sincronización: ${r.leidos} registros leídos de las fuentes, ${r.contratos} contratos evaluados · ` +
    `${r.resumen.OK} verificados${hallazgos.length ? ` · ${hallazgos.join(", ")}` : " · sin hallazgos nuevos"} · ${r.alertas} alerta(s) nueva(s)` +
    `${caidas.length ? ` · sin respuesta de ${caidas.join(", ")}: se cruzó lo ya guardado` : ""}` });
}

export async function decidirHallazgo(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("alerta")), decision = texto(f.get("decision")) as DecisionSync;
  const u = await operador(ACCION_ROL.decidir_hallazgo_sync, e, `decidir el hallazgo ${id}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  if (!(decision in DECISIONES_SYNC)) volver(RUTA, e, { ok: false, motivo: "elegí qué hacer con el hallazgo" });
  const justificacion = texto(f.get("justificacion"));
  const sinJ = justificacionValida(justificacion);
  if (sinJ) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: sinJ });
  const [a] = await q<Record<string, unknown> & { estado: string; detalle: string; evidencia: string; regla: string }>(
    `SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND id = {id:String} AND startsWith(regla, 'SYNC_')`, { e, id });
  if (!a || a.estado !== "ABIERTA") volver(RUTA, e, { ok: false, motivo: `el hallazgo ${id} no existe o ya tiene decisión` });
  const ts = aCH();
  let ev: Record<string, unknown> = {};
  try { ev = a.evidencia ? JSON.parse(a.evidencia) : {}; } catch { ev = { original: a.evidencia }; }
  await insertar("alertas", [{ ...a, estado: decision === "DESCARTAR" ? "DESCARTADA" : "RESUELTA", resuelta_por: u.id,
    detalle: `${a.detalle} · Decisión de ${u.id}: ${DECISIONES_SYNC[decision]} — ${justificacion}`,
    evidencia: JSON.stringify({ ...ev, decision: { decision, usuario: u.id, justificacion, ts } }), version: Date.now(), ts }]);
  volver(RUTA, e, { ok: true, motivo: `Hallazgo ${a.regla.replace("SYNC_", "")}: ${DECISIONES_SYNC[decision]}. Quedó con tu justificación.` });
}
