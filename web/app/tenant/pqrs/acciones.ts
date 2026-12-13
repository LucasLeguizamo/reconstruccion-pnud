"use server";
// Trámite de PQRS por la entidad destinataria (Ley 1755 de 2015, PARAMETROS §25): pasar a trámite, responder o trasladar
// por competencia. Solo un COORDINADOR de esa entidad; cada paso es una versión nueva, nunca se edita la anterior.
import { redirect } from "next/navigation";
import { q } from "@/lib/ch.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { COLUMNAS_PQRS, type FilaPqrs } from "@/lib/pqrs.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { entidadDe, esUsuario, nuevaVersion, operador, texto } from "@/lib/paneles.ts";

const R = "/tenant/pqrs";
function ir(p: Record<string, string>): never { redirect(`${R}?${new URLSearchParams(p).toString()}`); }

export async function tramitarPqrs(f: FormData) {
  const id = texto(f.get("pqrs")), paso = texto(f.get("paso")), respuesta = texto(f.get("respuesta")), destino = texto(f.get("destino"));
  const [p] = await q<FilaPqrs>(`SELECT ${COLUMNAS_PQRS} FROM pqrs_vigentes WHERE id = {id:String}`, { id });
  if (!p) ir({ err: "la PQRS no existe" });
  const yo = await usuarioActual();
  const e = p.emergencia_id || yo?.roles.find((r) => r.rol === ACCION_ROL.responder_pqrs)?.emergencia_id || "*";
  const u = await operador(ACCION_ROL.responder_pqrs, e, `tramitar la PQRS ${p.radicado}`);
  if (!esUsuario(u)) ir({ err: `R1: ${u.motivo}` });
  if ((await entidadDe(u.id)).entidad !== p.entidad) ir({ err: `la PQRS ${p.radicado} va dirigida a ${p.entidad}: solo esa entidad la tramita` });
  if (p.estado === "RESPONDIDA" || p.estado === "TRASLADADA") ir({ err: `la PQRS ${p.radicado} ya está ${p.estado.toLowerCase()}` });

  if (paso === "TRAMITE") {
    await nuevaVersion("pqrs", "pqrs_vigentes", id, { estado: "EN_TRAMITE", responde: u.id });
    ir({ ok: `PQRS ${p.radicado} en trámite` });
  }
  if (paso === "RESPONDER") {
    if (respuesta.length < 20) ir({ err: "la respuesta debe resolver de fondo la solicitud (mínimo 20 caracteres)" });
    await nuevaVersion("pqrs", "pqrs_vigentes", id, { estado: "RESPONDIDA", respuesta, responde: u.id });
    ir({ ok: `PQRS ${p.radicado} respondida: quien la radicó la ve con su radicado y su código` });
  }
  if (paso === "TRASLADAR") {
    if (destino.length < 3 || respuesta.length < 10) ir({ err: "el traslado exige la entidad competente y el motivo" });
    await nuevaVersion("pqrs", "pqrs_vigentes", id, { estado: "TRASLADADA", traslado_a: destino, respuesta, responde: u.id });
    ir({ ok: `PQRS ${p.radicado} trasladada a ${destino}` });
  }
  ir({ err: "acción desconocida" });
}
