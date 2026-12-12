"use server";
import { refresh } from "next/cache";
import { registrar } from "@/lib/libro.ts";

export type Resultado = { aceptado: boolean; regla: string; motivo: string } | null;

const entero = (v: FormDataEntryValue | null) => Number(String(v ?? "").replace(/\D/g, ""));
// ponytail: sin login en la demo; el usuario y la segunda firma vienen del formulario. Producción: sesión con rol.
const usuario = (f: FormData) => String(f.get("usuario") || "coord-1");

export async function asignar(_: Resultado, f: FormData): Promise<Resultado> {
  const d = await registrar({
    emergencia_id: String(f.get("e")), tipo: "ASIGNACION", id: crypto.randomUUID(),
    rubro: String(f.get("rubro")), monto: entero(f.get("monto")), proveedor_nit: String(f.get("nit")),
    usuario: usuario(f), aprobaciones: f.get("segunda") ? ["coord-2"] : [], motivo: String(f.get("motivo") || "Asignación desde la app"),
  });
  refresh();
  return { aceptado: d.aceptado, regla: d.regla, motivo: d.motivo };
}

export async function presupuesto(_: Resultado, f: FormData): Promise<Resultado> {
  const tipo = f.get("tipo") === "REDUCCION" ? "REDUCCION" : "ADICION";
  const d = await registrar({
    emergencia_id: String(f.get("e")), tipo, id: crypto.randomUUID(), monto: entero(f.get("monto")),
    usuario: usuario(f), actor_id: String(f.get("actor") || ""), motivo: String(f.get("motivo") || (tipo === "ADICION" ? "Adición" : "Recorte")),
  });
  refresh();
  const extra = d.eventos.filter((v) => v.tipo === "REPROGRAMACION" || v.tipo === "SOBREGIRO" || v.tipo === "DESBLOQUEO").map((v) => v.motivo);
  return { aceptado: d.aceptado, regla: d.regla, motivo: [d.motivo, ...extra].join(" · ") };
}
