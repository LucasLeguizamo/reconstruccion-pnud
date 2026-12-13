"use server";
import { headers } from "next/headers";
import { refresh } from "next/cache";
import { registrarRechazoAccion } from "@/lib/libro.ts";
import { ACCION_ROL, rolesEn } from "@/lib/permisos.ts";
import { decidir, decidirConR1, preparar } from "@/lib/pqr/servicio.ts";
import type { Paso } from "@/lib/pqr/estados.ts";
import { alertaR1, emergenciaExiste, exigir, Rechazo, usuarioActual } from "@/lib/sesion.ts";

// Veredicto explicable, como el de la compuerta: regla + motivo.
export type Resultado = { ok: boolean; regla: string; motivo: string; id?: string } | null;

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();

async function baseUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

// Preparar el borrador desde una anomalía. Pide sesión con algún rol en la emergencia (como generar una píldora): el
// borrador no sale del sistema, lo firma un SUPERVISOR. Con sesión y sin rol: alerta R1 + RECHAZO R1 en el libro.
export async function prepararPqr(e: string, origen: "ALERTA" | "RECHAZO", origen_id: string): Promise<Resultado> {
  const accion = "preparar PQR a la Contraloría";
  const u = await usuarioActual();
  if (!u) return { ok: false, regla: "R1", motivo: `ingresá con tu usuario para ${accion}` };
  if (!rolesEn(u.roles, e).length) {
    const motivo = `${u.id} no tiene rol en ${e}: ${accion} requiere un usuario de la emergencia`;
    if (await emergenciaExiste(e)) {
      await alertaR1({ emergencia_id: e, usuario: u.id, accion, detalle: `${u.id} intentó «${accion}» de ${origen_id} en ${e}: ${motivo}` });
      await registrarRechazoAccion({ emergencia_id: e, usuario: u.id, accion, regla: "R1", motivo });
      refresh();
    }
    return { ok: false, regla: "R1", motivo };
  }
  const v = await preparar({ emergencia_id: e, origen: origen === "RECHAZO" ? "RECHAZO" : "ALERTA", origen_id, quien: u.id, base_url: await baseUrl() });
  refresh();
  if (!v.ok) return { ok: false, regla: v.regla, motivo: v.motivo };
  return { ok: true, regla: "", id: v.pqr.id, motivo: v.repetida
    ? `Esta anomalía ya tiene la PQR ${v.pqr.id} (${v.pqr.estado}): está en /pqr`
    : `Borrador ${v.pqr.id} listo en /pqr: falta la firma de un SUPERVISOR. El sistema no radica nada.` };
}

const PASOS: Record<string, { paso: Paso; rol: keyof typeof ACCION_ROL; accion: string; ok: string }> = {
  FIRMAR: { paso: "FIRMAR", rol: "firmar_pqr", accion: "firmar PQR", ok: "Firmada: ya se ve en /api/v1/pqr. Radicala en el canal oficial y registrá el número." },
  RADICAR: { paso: "RADICAR", rol: "radicar_pqr", accion: "registrar radicado de PQR", ok: "Radicado registrado: la ciudadanía lo ve en /api/v1/pqr." },
  DESCARTAR: { paso: "DESCARTAR", rol: "descartar_pqr", accion: "descartar PQR", ok: "Descartada: queda registrada con su justificación." },
};

// Firmar, radicar o descartar: rol SUPERVISOR (exigir) y separación de funciones (quien originó la anomalía no decide).
export async function decidirPqr(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = texto(f.get("id"));
  const p = PASOS[texto(f.get("paso"))];
  if (!p) return { ok: false, regla: "ESTADO", motivo: "paso desconocido" };
  let quien: string;
  try {
    quien = (await exigir(ACCION_ROL[p.rol], e, p.accion)).id;
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { ok: false, regla: err.regla, motivo: err.motivo };
  }
  const v = await decidirConR1(
    { emergencia_id: e, id, paso: p.paso, quien, rol: ACCION_ROL[p.rol], accion: p.accion,
      datos: { motivo: texto(f.get("motivo")), radicado: texto(f.get("radicado")), radicado_fecha: texto(f.get("radicado_fecha")) } },
    { decidir, alertaR1, rechazo: (r) => registrarRechazoAccion(r) });
  refresh();
  if (!v.ok) return { ok: false, regla: v.regla, motivo: v.motivo };
  return { ok: true, regla: "", id, motivo: p.ok };
}
