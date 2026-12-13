"use server";
// Ciudadanía (ADR 0029 §4–§5, PARAMETROS §25): registro con cédula + celular únicos, CAPTCHA y Ley 1581; OTP por SMS
// (simulado: la demo muestra el código); reportes con evidencia, EXIF, hora del servidor, geolocalización, radicado y
// hash encadenado. Nada de esto escribe en el libro.
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { q } from "@/lib/ch.ts";
import {
  claveUnica, detectarCampanas, emitirOtp, enmascarar, leerExif, normCedula, normCelular, radicado, revisarEvidencia, validarRegistro,
  verificarCaptcha, verificarOtp,
} from "@/lib/ciudadano.ts";
import { canonico, GENESIS, sha256 } from "@/lib/huella.ts";
import { permitirEscrituraPublica } from "@/lib/publico/limites.ts";
import { cerrarCiudadano, ciudadanoActual, fallarOtp, iniciarCiudadano, intentosOtp, secreto } from "@/lib/ciudadano-sesion.ts";
import { aCH, alerta, insertar, nuevaVersion, prm, sha256Archivo, texto } from "@/lib/paneles.ts";

function ir(ruta: string, p: Record<string, string>): never { redirect(`${ruta}?${new URLSearchParams(p).toString()}`); }
const OTP_DIGITOS = 6; // PARAMETROS §25 «Configuración de la app»: otp_digitos

async function limite(ruta: string) {
  const h = await headers();
  const ip = h.get("x-real-ip") ?? h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!permitirEscrituraPublica(ip).ok) ir(ruta, { err: "LIMITE: demasiados intentos desde esta conexión; probá en un minuto" });
}

async function prmGlobal() { return prm("*", ["otp_ttl_minutos", "otp_intentos_max"] as const); }

async function enviarOtp(id: string, celular: string, ruta: string): Promise<never> {
  const p = await prmGlobal();
  const o = emitirOtp(celular, secreto(), Date.now(), p.otp_ttl_minutos, OTP_DIGITOS);
  // ponytail: SMS simulado. Producción: el código sale por el proveedor de SMS y nunca vuelve al navegador.
  return ir(ruta, { paso: "otp", c: id, d: o.desafio, sms: o.codigo, cel: enmascarar(celular) });
}

export async function registrar(f: FormData) {
  const R = "/ciudadano/registro";
  await limite(R);
  const s = secreto();
  const captcha_ok = verificarCaptcha(texto(f.get("captcha_token")), texto(f.get("captcha")), s, Date.now());
  const cc = normCedula(texto(f.get("cedula"))), cel = normCelular(texto(f.get("celular")));
  const existentes = await q<{ clave_cc: string; clave_cel: string }>(
    `SELECT clave_cc, clave_cel FROM ciudadanos_vigentes WHERE clave_cc = {a:String} OR clave_cel = {b:String}`,
    { a: cc ? claveUnica("CC", cc, s) : "-", b: cel ? claveUnica("CEL", cel, s) : "-" });
  const v = validarRegistro({ cedula: texto(f.get("cedula")), celular: texto(f.get("celular")), acepta_ley1581: f.get("ley1581") === "on", captcha_ok },
    { cc: new Set(existentes.map((x) => x.clave_cc)), cel: new Set(existentes.map((x) => x.clave_cel)) }, s);
  if (!v.ok) ir(R, { err: v.errores.join("; ") });
  const id = crypto.randomUUID(), pii = `pii-${id}`, ahora = aCH();
  // Ley 1581: cédula, celular y nombre solo en personas_pii; ciudadanos guarda HMAC y la máscara del celular.
  await insertar("personas_pii", [{ id: pii, relacion: "CIUDADANO", tipo_documento: "CC", documento: v.cedula, nombre: texto(f.get("nombre")), telefono: v.celular,
    finalidad: "veeduria ciudadana del gasto de la emergencia", consentimiento_ts: ahora, version: 1 }]);
  await insertar("ciudadanos", [{ id, version: 1, clave_cc: claveUnica("CC", v.cedula, s), clave_cel: claveUnica("CEL", v.celular, s), pii_id: pii,
    celular_mascara: enmascarar(v.celular), estado: "PENDIENTE_OTP", acepta_ley1581_ts: ahora, creado_ts: ahora, motivo: "registro web" }]);
  return enviarOtp(id, v.celular, R);
}

export async function ingresar(f: FormData) {
  const R = "/ciudadano/login";
  await limite(R);
  const s = secreto();
  const cc = normCedula(texto(f.get("cedula"))), cel = normCelular(texto(f.get("celular")));
  if (!cc || !cel) ir(R, { err: "cédula o celular inválidos" });
  const [c] = await q<{ id: string; estado: string }>(`SELECT id, toString(estado) AS estado FROM ciudadanos_vigentes WHERE clave_cc = {a:String} AND clave_cel = {b:String}`,
    { a: claveUnica("CC", cc, s), b: claveUnica("CEL", cel, s) });
  if (!c) ir(R, { err: "no hay una cuenta con esa cédula y ese celular: registrate primero" });
  if (c.estado === "SUSPENDIDO") ir(R, { err: "la cuenta está suspendida" });
  return enviarOtp(c.id, cel, R);
}

export async function confirmarOtp(f: FormData) {
  const R = texto(f.get("ruta")) === "/ciudadano/login" ? "/ciudadano/login" : "/ciudadano/registro";
  const id = texto(f.get("c")), d = texto(f.get("d"));
  const [c] = await q<{ clave_cel: string; estado: string }>(`SELECT clave_cel, toString(estado) AS estado FROM ciudadanos_vigentes WHERE id = {id:String}`, { id });
  if (!c) ir(R, { err: "cuenta inexistente" });
  const p = await prmGlobal();
  const desafio = d.split(".")[0] ?? "";
  const v = verificarOtp(d, texto(f.get("codigo")), c.clave_cel, secreto(), Date.now(), intentosOtp(desafio), p.otp_intentos_max);
  if (!v.ok) { fallarOtp(desafio); ir(R, { paso: "otp", c: id, d, err: v.motivo }); }
  if (c.estado === "PENDIENTE_OTP") await nuevaVersion("ciudadanos", "ciudadanos_vigentes", id, { estado: "ACTIVO", motivo: "celular verificado por OTP" });
  await iniciarCiudadano(id);
  redirect("/ciudadano/reportes?ok=" + encodeURIComponent("Identidad verificada: ya podés reportar"));
}

export async function salirCiudadano() { await cerrarCiudadano(); redirect("/ciudadano/login"); }

// Reporte con evidencia. Fecha y hora del servidor; geolocalización del dispositivo (si la dio); EXIF de la foto.
// Entra SIN_VERIFICAR. Radicado + hash encadenado con el reporte anterior de la emergencia como comprobante.
export async function reportar(f: FormData) {
  const R = "/ciudadano/reportes";
  await limite(R);
  const yo = await ciudadanoActual();
  if (!yo) ir("/ciudadano/login", { err: "ingresá con tu cédula y el código del celular para reportar" });
  const e = texto(f.get("e")), objetivo = texto(f.get("objetivo")), descripcion = texto(f.get("descripcion"));
  if (!e || !objetivo || descripcion.length < 20) ir(R, { e, err: "elegí el contrato o proyecto y describí lo que viste (mínimo 20 caracteres)" });
  const ev = await sha256Archivo(f.get("evidencia"));
  if (!ev.sha256) ir(R, { e, err: "la evidencia es obligatoria (foto, video o documento)" });
  const es_foto = ev.tipo.startsWith("image/");
  const exif = es_foto && ev.bytes ? leerExif(ev.bytes) : null;
  const p = await prm(e, ["evidencia_exif_max_horas", "reporte_campana_ventana_horas", "reporte_campana_min_reportes", "reporte_campana_cuentas_nuevas_dias",
    "reporte_campana_similitud_texto"] as const);
  const usados = new Set((await q<{ h: string }>(`SELECT DISTINCT evidencia_sha256 AS h FROM reportes_ciudadanos WHERE evidencia_sha256 = {h:String}`, { h: ev.sha256 })).map((x) => x.h));
  const marcas = revisarEvidencia({ exif, sha256: ev.sha256, usados, ahora: Date.now(), evidencia_exif_max_horas: p.evidencia_exif_max_horas, es_foto });
  const [rub] = await q<{ rubro: string }>(`SELECT anyIf(rubro, tipo = 'ASIGNACION') AS rubro FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id = {a:String}`, { e, a: objetivo });
  const [prev] = await q<{ hash: string }>(`SELECT hash FROM reportes_ciudadanos WHERE emergencia_id = {e:String} AND version = 1 ORDER BY ts_servidor DESC, id DESC LIMIT 1`, { e });
  const id = crypto.randomUUID(), ts_servidor = aCH(), rad = radicado(id, ts_servidor);
  const geo = (k: string) => { const n = Number(texto(f.get(k))); return texto(f.get(k)) && Number.isFinite(n) ? n : null; };
  const hash_anterior = prev?.hash ?? GENESIS;
  const hash = sha256(`${hash_anterior}|${canonico({ id, radicado: rad, emergencia_id: e, ciudadano_id: yo.id, objetivo, descripcion, evidencia_sha256: ev.sha256, ts_servidor })}`);
  await insertar("reportes_ciudadanos", [{ id, emergencia_id: e, version: 1, radicado: rad, ciudadano_id: yo.id, objetivo, rubro: rub?.rubro ?? "",
    tipo: texto(f.get("tipo")) || "HALLAZGO", descripcion, evidencia_nombre: ev.nombre, evidencia_tipo: ev.tipo, evidencia_sha256: ev.sha256,
    exif_fecha: exif?.fecha ? aCH(new Date(exif.fecha)) : null, exif_lat: exif?.lat ?? null, exif_lon: exif?.lon ?? null, geo_lat: geo("lat"), geo_lon: geo("lon"),
    marcas, estado: "SIN_VERIFICAR", hash, hash_anterior, ts_servidor }]);

  // Campañas coordinadas: los reportes sospechosos pasan a revisión y queda una alerta para el validador.
  const ventana = await q<{ id: string; objetivo: string; ts: string; cuenta: string; texto: string; estado: string }>(
    `SELECT r.id AS id, r.objetivo AS objetivo, toString(r.ts_servidor) AS ts, toString(c.creado_ts) AS cuenta, r.descripcion AS texto, toString(r.estado) AS estado
     FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND objetivo = {o:String}) AS r
     LEFT JOIN (SELECT id, creado_ts FROM ciudadanos_vigentes) AS c ON c.id = r.ciudadano_id`, { e, o: objetivo });
  const camp = detectarCampanas(ventana.map((x) => ({ ...x, ts: x.ts.replace(" ", "T") + "Z", cuenta_creada: x.cuenta.replace(" ", "T") + "Z" })), p, Date.now());
  for (const c of camp) {
    await alerta(e, { regla: "CAMPANA", nivel: "ALERTA", entidad_tipo: "REPORTE", entidad_id: c.objetivo, valor: c.reportes.length, umbral: p.reporte_campana_min_reportes,
      unidad: "reportes", detalle: c.detalle, evidencia: { reportes: c.reportes } });
    for (const rid of c.reportes) if (ventana.find((x) => x.id === rid)?.estado === "SIN_VERIFICAR")
      await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", rid, { estado: "EN_REVISION", motivo: "posible campaña coordinada" });
  }
  ir(R, { e, ok: `Reporte recibido. Radicado ${rad} · hash ${hash}. Queda sin verificar hasta que un validador lo revise${marcas.length ? `; marcas: ${marcas.join("; ")}` : ""}.` });
}
