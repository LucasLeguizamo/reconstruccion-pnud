"use server";
import { refresh } from "next/cache";
import { registrarRechazoAccion } from "@/lib/libro.ts";
import { ACCION_ROL, rolesEn } from "@/lib/permisos.ts";
import { SinCredencial } from "@/lib/pildoras/claude.ts";
import { generar } from "@/lib/pildoras/generar.ts";
import { renderNoDisponible } from "@/lib/pildoras/render.ts";
import { decidir, depsReales } from "@/lib/pildoras/servicio.ts";
import { alertaR1, emergenciaExiste, exigir, Rechazo, usuarioActual } from "@/lib/sesion.ts";

// Veredicto explicable, como el de la compuerta: regla + motivo.
export type Resultado = { ok: boolean; regla: string; motivo: string; id?: string; mp4?: string } | null;

const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();

// Generar una píldora de un evento del libro. Pide sesión con algún rol en la emergencia (gasta una llamada a Claude
// y un render); quien la genera queda en `generada_por` y no podrá aprobarla. Con sesión y sin rol: alerta R1 + RECHAZO R1.
export async function generarPildora(e: string, evento_id: string): Promise<Resultado> {
  const accion = "generar píldora";
  const u = await usuarioActual();
  // Sin sesión no se escribe nada (como exigir(): un anónimo no puede llenar el libro de rechazos); el botón ya lo dice.
  if (!u) return { ok: false, regla: "R1", motivo: `ingresá con tu usuario para ${accion}` };
  if (!rolesEn(u.roles, e).length) {
    const motivo = `${u.id} no tiene rol en ${e}: ${accion} requiere un usuario de la emergencia`;
    if (await emergenciaExiste(e)) {
      await alertaR1({ emergencia_id: e, usuario: u.id, accion, detalle: `${u.id} intentó «${accion}» del evento ${evento_id} en ${e}: ${motivo}` });
      await registrarRechazoAccion({ emergencia_id: e, usuario: u.id, accion, regla: "R1", motivo });
      refresh();
    }
    return { ok: false, regla: "R1", motivo };
  }
  const sinRender = renderNoDisponible();
  if (sinRender) return { ok: false, regla: "RENDER", motivo: sinRender };
  let deps;
  try {
    deps = depsReales();
  } catch (err) {
    if (err instanceof SinCredencial) return { ok: false, regla: "CREDENCIAL", motivo: err.message };
    throw err;
  }
  try {
    const r = await generar({ emergencia_id: e, evento_id, generada_por: u.id }, deps);
    refresh();
    if (r.ok) return { ok: true, regla: "", id: r.id, mp4: r.mp4,
      motivo: r.repetida ? "Ya había una píldora de este evento: está en la cola"
        : `Borrador listo${r.voz ? " con voz" : ""}: falta la aprobación de COMUNICACIONES en /pildoras/cola${r.aviso ? `. ${r.aviso}` : ""}` };
    return { ok: false, regla: r.problemas ? "VERIFICACION" : "HECHO", motivo: r.motivo, id: r.id };
  } catch (err) {
    console.error("pildoras", err);
    return { ok: false, regla: "GENERACION", motivo: `no se pudo generar: ${(err as Error).message}` };
  }
}

// Aprobar o rechazar un BORRADOR: rol COMUNICACIONES (exigir) y separación de funciones (quien generó no decide).
export async function decidirPildora(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = texto(f.get("id"));
  const decision = f.get("decision") === "RECHAZADA" ? "RECHAZADA" : "APROBADA";
  const accion = decision === "APROBADA" ? "aprobar píldora" : "rechazar píldora";
  let quien: string;
  try {
    quien = (await exigir(ACCION_ROL.aprobar_pildora, e, accion)).id;
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { ok: false, regla: err.regla, motivo: err.motivo };
  }
  const v = await decidir(id, decision, quien, texto(f.get("motivo")));
  if (!v.ok && v.regla === "R1") {
    await alertaR1({ emergencia_id: e, usuario: quien, rol: ACCION_ROL.aprobar_pildora, accion, detalle: `${v.motivo} (${e})`,
      extra: { pildora_id: id, generada_por: v.pildora?.generada_por } });
    await registrarRechazoAccion({ emergencia_id: e, usuario: quien, accion, regla: "R1", motivo: v.motivo });
  }
  refresh();
  if (!v.ok) return { ok: false, regla: v.regla, motivo: v.motivo };
  return { ok: true, regla: "", id, motivo: decision === "APROBADA" ? "Aprobada: ya se ve en /pildoras y en /api/v1/pildoras" : "Rechazada: queda registrada con su motivo" };
}
