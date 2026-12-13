"use server";
// Registro público de un proveedor (ADR 0009). No otorga ningún rol: crea la ficha PENDIENTE, guarda el SHA-256 de RUT y
// Cámara de Comercio y consulta antecedentes. Validar (score S1–S8) y habilitar el usuario lo hacen validadores.
import { headers } from "next/headers";
import { q } from "@/lib/ch.ts";
import { normalizarNit } from "@/lib/croma/senales.ts";
import { decidirAntecedentes } from "@/lib/antecedentes.ts";
import { antecedentesDe } from "@/lib/croma/externos.ts";
import { permitirEscrituraPublica } from "@/lib/publico/limites.ts";
import { aCH, alerta, insertar, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/login/registro";

export async function registrarProveedor(f: FormData) {
  const e = texto(f.get("e"));
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!permitirEscrituraPublica(ip).ok) volver(RUTA, e, { ok: false, regla: "LIMITE", motivo: "demasiados registros desde esta conexión: intentá en un minuto" });
  const nit = normalizarNit(texto(f.get("nit"))), razon = texto(f.get("razon"));
  if (!nit || !razon) volver(RUTA, e, { ok: false, regla: "REGISTRO", motivo: "NIT inválido o falta la razón social" });
  if (f.get("ley1581") !== "on") volver(RUTA, e, { ok: false, regla: "LEY1581", motivo: "hay que aceptar el tratamiento de datos (Ley 1581 de 2012)" });
  const [rut, camara] = await Promise.all([sha256Archivo(f.get("rut")), sha256Archivo(f.get("camara"))]);
  if (!rut.sha256 || !camara.sha256) volver(RUTA, e, { ok: false, regla: "SOPORTE", motivo: "adjuntá el RUT y el certificado de Cámara de Comercio" });
  const [ya] = await q<{ estado: string }>(`SELECT toString(estado) AS estado FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
  if (ya) volver(RUTA, e, { ok: false, regla: "REGISTRO", motivo: `el NIT ${nit} ya está inscrito en ${e} (${ya.estado})` });
  const [emer] = await q<{ d: string }>(`SELECT toString(toDate(declaratoria_ts)) AS d FROM emergencias FINAL WHERE id = {e:String}`, { e });
  if (!emer) volver(RUTA, e, { ok: false, regla: "EMERGENCIA", motivo: `la emergencia ${e} no existe` });
  const [dias] = await q<{ v: number }>(`SELECT toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) WHERE clave = 'dias_inscripcion_temprana'`, { e });
  const hoy = aCH().slice(0, 10);
  const tardia = (Date.parse(hoy) - Date.parse(emer.d)) / 86_400_000 > Number(dias?.v ?? 0);
  await insertar("proveedores", [{ emergencia_id: e, nit, razon_social: razon, ciiu: texto(f.get("ciiu")), fecha_inscripcion: hoy, inscripcion_tardia: tardia ? 1 : 0,
    estado: "PENDIENTE", score: 0, vinculos: [], version: Date.now(), usuario: "registro-web" }]);
  const d = decidirAntecedentes(await antecedentesDe(e, nit, razon));
  await alerta(e, { regla: "REGISTRO", nivel: d.estado === "BLOQUEA" ? "BLOQUEA" : "INFO", entidad_tipo: "PROVEEDOR", entidad_id: nit,
    detalle: `Registro web de ${razon}: antecedentes ${d.estado}${d.bloquea.length ? ` (${d.bloquea.map((b) => b.texto).join("; ")})` : ""}` +
      `${d.faltan.length ? ` · sin consultar: ${d.faltan.join(", ")}` : ""} · falta validar el score S1–S8`,
    evidencia: { rut_sha256: rut.sha256, camara_sha256: camara.sha256, antecedentes: d }, simulada: [...d.bloquea, ...d.alertas].some((x) => x.simulada) });
  volver(RUTA, e, { ok: d.estado !== "BLOQUEA", regla: d.estado === "BLOQUEA" ? "ANTECEDENTES" : undefined,
    motivo: d.estado === "BLOQUEA" ? `${razon} queda registrado pero no podrá recibir asignaciones: ${d.bloquea.map((b) => b.texto).join("; ")}`
      : `${razon} (NIT ${nit}) registrado como PENDIENTE${tardia ? " con inscripción tardía (monto máximo menor)" : ""}. Un validador revisará RUES, SECOP y tu score antes de habilitarte.` });
}
