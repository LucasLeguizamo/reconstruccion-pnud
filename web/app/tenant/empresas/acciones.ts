"use server";
// Decisión de una entidad revisora sobre una empresa registrada: habilitar o rechazar, siempre con justificación.
// Una empresa INVALIDA (antigüedad, NIT distinto, impedimentos) no se puede habilitar: las reglas de PARAMETROS §25 mandan.
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cliente, q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { aCH, alerta, emergencia, insertar, prm, texto } from "@/lib/paneles.ts";
import { ROLES_DECIDEN } from "@/lib/empresas/lectura.ts";
import { consultarAntecedentes, evaluarEmpresa } from "@/lib/empresas/registro.ts";
import type { Ficha } from "@/lib/empresas/extraccion.ts";
import { consultar } from "@/lib/croma/proveedor.ts";
import { mockActivo } from "@/lib/croma/externos.ts";
import { RUES, type Rues } from "@/lib/croma/senales.ts";

function volver(r: { ok?: string; err?: string; ver?: string }): never {
  redirect(`/tenant/empresas?${new URLSearchParams(r as Record<string, string>).toString()}${r.ver ? "#detalle" : ""}`);
}

export async function decidirEmpresa(f: FormData) {
  const u = await usuarioActual();
  if (!u || !u.roles.some((r) => (ROLES_DECIDEN as readonly string[]).includes(r.rol)))
    volver({ err: "Solo Revisión de compras o Coordinación pueden habilitar o rechazar empresas." });
  const nit = texto(f.get("nit")), decision = texto(f.get("decision")), justificacion = texto(f.get("justificacion"));
  if (decision !== "HABILITADA" && decision !== "RECHAZADA") volver({ err: "Decisión no válida." });
  if (justificacion.length < 15) volver({ err: "Escribe una justificación de al menos 15 caracteres." });
  const [fila] = await q<Record<string, unknown> & { estado: string; version: string; razon_social: string }>(
    `SELECT *, toString(estado) AS estado FROM empresas_registro FINAL WHERE id = {n:String}`, { n: nit });
  if (!fila) volver({ err: `No existe una empresa con NIT ${nit}.` });
  if (decision === "HABILITADA" && fila.estado === "INVALIDA") volver({ err: `${fila.razon_social} es inválida por reglas del registro: no se puede habilitar.` });
  await insertar("empresas_registro", [{ ...fila, estado: decision, revisor: u!.id, justificacion, version: Number(fila.version) + 1, usuario: u!.id, ts: aCH() }]);
  revalidatePath("/tenant/empresas");
  volver({ ok: `${fila.razon_social}: ${decision === "HABILITADA" ? "habilitada" : "rechazada"}.` });
}

type FilaEmpresa = Record<string, unknown> & { id: string; estado: string; version: string; razon_social: string; fecha_constitucion: string | null;
  estado_matricula: string; terceros: string; extraccion: string; dv: string; ciiu: string; actividad: string; municipio: string; direccion: string };

// Revalidación con Croma: RUES (matrícula, fecha, vinculados), RUT y antecedentes de la empresa y de cada tercero.
// Si una fuente no responde y CROMA_MOCK=1, se usa el respaldo rotulado. El resultado queda como versión nueva; si
// aparece un impedimento, la empresa pasa a INVALIDA aunque estuviera habilitada (un bloqueo automático no lo levanta
// un validador).
export async function validarConCroma(f: FormData) {
  const u = await usuarioActual();
  if (!u || !u.roles.some((r) => (ROLES_DECIDEN as readonly string[]).includes(r.rol)))
    volver({ err: "Solo Revisión de compras o Coordinación pueden validar empresas con Croma." });
  const nit = texto(f.get("nit"));
  const [fila] = await q<FilaEmpresa>(`SELECT *, toString(estado) AS estado, ifNull(toString(fecha_constitucion), '') AS fecha_constitucion
    FROM empresas_registro FINAL WHERE id = {n:String}`, { n: nit });
  if (!fila) volver({ err: `No existe una empresa con NIT ${nit}.` });
  const e = await emergencia({});
  const p = await prm(e, ["croma_cache_ttl_horas", "croma_creditos_tope_demo"] as const);

  let guardados: { rol: string; nombre: string; tipo_documento: string; documento: string; pii_id?: string }[] = [];
  try { guardados = JSON.parse(fila.terceros || "[]"); } catch { guardados = []; }
  const ids = guardados.map((t) => t.pii_id).filter(Boolean) as string[];
  const docs = new Map((ids.length ? await q<{ id: string; documento: string }>(`SELECT id, documento FROM personas_pii FINAL WHERE id IN {i:Array(String)}`, { i: ids }) : [])
    .map((d) => [d.id, d.documento]));

  const rues = await consultar<Rues>(cliente(), RUES, { document_number: nit },
    { emergencia_id: e, motivo: `validación de empresa ${nit}`, ttl_horas: p.croma_cache_ttl_horas, tope: p.croma_creditos_tope_demo });
  const ent = rues.ok && rues.data.found ? rues.data.entity : null;
  const notas: string[] = [];
  let fecha = fila.fecha_constitucion || "", matricula = fila.estado_matricula, fuenteFecha = "Cámara de Comercio";
  if (ent) {
    if (ent.registration_date) { fecha = ent.registration_date.slice(0, 10); fuenteFecha = "RUES (Croma)"; }
    if (ent.registration_status) matricula = ent.registration_status.toUpperCase();
    if (ent.name && ent.name.toUpperCase().replace(/[^A-Z0-9]/g, "") !== fila.razon_social.toUpperCase().replace(/[^A-Z0-9]/g, ""))
      notas.push(`RUES registra la razón social «${ent.name}»`);
    notas.push(`RUES consultado (${rues.ok ? rues.fuente : ""}): matrícula ${matricula}${ent.last_renewed_year ? `, renovada ${ent.last_renewed_year}` : ""}`);
  } else notas.push(rues.ok ? `RUES no encontró el NIT ${nit}` : `RUES sin respuesta: ${rues.motivo}${mockActivo() ? " (se usa el respaldo rotulado para antecedentes)" : ""}`);

  const terceros = [...guardados.map((t) => ({ rol: t.rol, nombre: t.nombre, tipo_documento: t.tipo_documento || "CC", documento: docs.get(t.pii_id ?? "") ?? "" }))
    .filter((t) => t.documento)];
  for (const r of rues.ok ? rues.data.related_parties ?? [] : []) {
    const d = String(r.document_number ?? "").replace(/\D/g, "");
    if (d && !terceros.some((t) => t.documento.replace(/\D/g, "") === d))
      terceros.push({ rol: r.role ?? "Vinculado (RUES)", nombre: r.name ?? "", tipo_documento: r.document_type ?? "CC", documento: d });
  }
  let x: { metodo?: string; nit_rut?: string; nit_camara?: string; faltan?: string[] } = {};
  try { x = JSON.parse(fila.extraccion || "{}"); } catch { x = {}; }
  const ficha: Ficha = { nit, dv: fila.dv, razon_social: fila.razon_social, fecha_constitucion: fecha, fuente_fecha: fuenteFecha, ciiu: fila.ciiu,
    actividad: fila.actividad, municipio: fila.municipio, direccion: fila.direccion, estado_matricula: matricula, nit_rut: x.nit_rut ?? nit,
    nit_camara: x.nit_camara ?? nit, terceros, faltan: [], metodo: x.metodo === "REGLAS+CLAUDE" ? "REGLAS+CLAUDE" : "REGLAS" };
  const { empresa, terceros: evaluados } = await consultarAntecedentes(e, ficha);
  const ev = evaluarEmpresa(ficha, aCH().slice(0, 10), empresa, evaluados);
  const decididos = fila.estado === "HABILITADA" || fila.estado === "RECHAZADA";
  const estado = ev.estado === "INVALIDA" || !decididos ? ev.estado : fila.estado;
  const simulada = !!empresa?.bloquea.concat(empresa.alertas).some((h) => h.simulada) || evaluados.some((t) => t.simulada);

  const porDoc = new Map(evaluados.map((t) => [t.documento, t]));
  const nuevosTerceros = [
    ...guardados.map((t) => { const v = porDoc.get(docs.get(t.pii_id ?? "") ?? ""); return v ? { ...t, estado: v.estado, hallazgos: v.hallazgos, simulada: v.simulada } : t; }),
    ...evaluados.filter((t) => !guardados.some((g) => docs.get(g.pii_id ?? "") === t.documento))
      .map((t) => ({ rol: t.rol, nombre: t.nombre, tipo_documento: t.tipo_documento, documento: t.documento.length > 4 ? `••••${t.documento.slice(-4)}` : t.documento,
        estado: t.estado, hallazgos: t.hallazgos, simulada: t.simulada })),
  ];
  await insertar("empresas_registro", [{ ...fila, fecha_constitucion: fecha || null, antiguedad_dias: ev.antiguedad_dias, estado_matricula: matricula, estado,
    motivos: [...notas, ...ev.motivos], terceros: JSON.stringify(nuevosTerceros), antecedentes: JSON.stringify(empresa),
    extraccion: JSON.stringify({ ...x, fuente_fecha: fuenteFecha, croma: { consultado: aCH(), por: u!.id, rues: rues.ok ? rues.fuente : "sin respuesta", simulada } }),
    version: Number(fila.version) + 1, usuario: u!.id, ts: aCH() }]);
  if (estado === "INVALIDA" && fila.estado !== "INVALIDA")
    await alerta(e, { regla: "REGISTRO", nivel: "BLOQUEA", entidad_tipo: "PROVEEDOR", entidad_id: nit, simulada,
      detalle: `Revalidación con Croma de ${fila.razon_social}: INVALIDA · ${ev.motivos.join("; ")}`, evidencia: { rues: rues.ok ? rues.fuente : "sin respuesta" } });
  revalidatePath("/tenant/empresas");
  volver({ ver: nit, ok: `${fila.razon_social} validada con Croma${simulada ? " (con respaldo rotulado)" : ""}: ${estado}${ev.motivos.length ? ` · ${ev.motivos.length} hallazgos` : " · sin hallazgos"}.` });
}
