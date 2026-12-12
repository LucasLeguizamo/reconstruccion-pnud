"use server";
import { refresh } from "next/cache";
import { validarProveedor } from "@/lib/croma/proveedor.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { exigir, Rechazo } from "@/lib/sesion.ts";

// Veredicto explicable. Nunca lleva PII: solo NIT, razón social, score, estado, créditos y el motivo.
export type Resultado = { ok: boolean; regla: string; motivo: string; nit?: string; estado?: string; score?: number; creditos?: number } | null;

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();

// Validar proveedor (PARAMETROS §5, §17: rol REVISOR_COMPRAS). Consulta SECOP y RUES vía Croma con caché y tope de
// créditos (lib/croma/proveedor.ts), escribe señales S1–S8, estado y alertas.
export async function validar(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const nit = texto(f.get("nit"));
  let usuario: string;
  try {
    usuario = (await exigir(ACCION_ROL.validar_proveedor, e, `validar proveedor ${nit}`)).id;
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { ok: false, regla: err.regla, motivo: err.motivo };
  }
  const v = await validarProveedor(e, nit, usuario);
  refresh();
  if (!v.ok) return { ok: false, regla: "CROMA", motivo: v.motivo, nit: v.nit, creditos: v.creditos };
  const disparadas = v.senales.filter((s) => s.disparada).map((s) => `${s.codigo} +${s.puntos}`);
  return {
    ok: true, regla: "", nit: v.nit, estado: v.estado, score: v.score, creditos: v.creditos,
    motivo: `${v.razon_social} (NIT ${v.nit}): score ${v.score} → ${v.estado}` +
      (disparadas.length ? ` (${disparadas.join(", ")})` : " (ninguna señal disparada)") +
      ` · ${v.creditos} créditos${v.desde_cache.length ? ` · desde caché: ${v.desde_cache.join(", ")}` : ""}`,
  };
}
