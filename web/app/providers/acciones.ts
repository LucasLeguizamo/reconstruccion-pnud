"use server";
// Postularse a una convocatoria (ADR 0037): el NIT sale de la entidad del usuario (usuarios_entidad), nunca del formulario.
import { q } from "@/lib/ch.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { entidadDe, entero, esUsuario, insertar, operador, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/providers";

export async function postular(f: FormData) {
  const e = texto(f.get("e")), conv = texto(f.get("convocatoria"));
  const u = await operador(ACCION_ROL.postular, e, `postularse a ${conv}`);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const { nit } = await entidadDe(u.id);
  if (!nit) volver(RUTA, e, { ok: false, regla: "R1", motivo: `${u.id} no está atado a un NIT de proveedor` });
  const [c] = await q<{ estado: string; cierra: string }>(`SELECT toString(estado) AS estado, toString(cierra) AS cierra FROM convocatorias_vigentes WHERE id = {id:String} AND emergencia_id = {e:String}`, { id: conv, e });
  if (!c || c.estado !== "ABIERTA") volver(RUTA, e, { ok: false, regla: "CONVOCATORIA", motivo: `la convocatoria ${conv} no está abierta` });
  const objeto = texto(f.get("objeto")), monto = entero(f.get("monto"));
  if (!objeto || !(monto > 0)) volver(RUTA, e, { ok: false, regla: "POSTULACION", motivo: "falta el objeto del contrato o una cotización válida" });
  const soporte = await sha256Archivo(f.get("cotizacion"));
  await insertar("postulaciones", [{ id: `${e}:post-${crypto.randomUUID().slice(0, 8)}`, emergencia_id: e, convocatoria_id: conv, proveedor_nit: nit, objeto, monto,
    soporte_nombre: soporte.nombre, soporte_sha256: soporte.sha256, usuario: u.id }]);
  const [p] = await q<{ estado: string }>(`SELECT toString(estado) AS estado FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
  volver(RUTA, e, { ok: true, motivo: `Postulación registrada por $${monto.toLocaleString("es-CO")}` +
    (p?.estado === "VALIDADO" ? "" : ` · ojo: tu estado es ${p?.estado ?? "NO INSCRITO"}; solo se asigna a proveedores validados`) });
}
