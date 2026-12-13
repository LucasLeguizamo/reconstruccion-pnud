"use server";
// Ciudadanía (ADR 0037 §4–§5, PARAMETROS §25): registro estricto (cédula vigente en la Registraduría y nombre igual al
// oficial), un registro por dispositivo y pocos por red, CAPTCHA y Ley 1581; OTP por SMS; reportes con evidencia guardada
// una sola vez, EXIF, lugar y fecha contra el proyecto, edición o IA, conflicto de interés, hora del servidor, radicado y
// hash encadenado. Nada de esto escribe en el libro.
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { q } from "@/lib/ch.ts";
import {
  claveUnica, cruzarIdentidad, detectarCampanas, emitirOtp, enmascarar, leerExif, marcasArchivo, normCedula, normCelular, palabrasNombre, radicado,
  revisarEvidencia, revisarLugarYFecha, validarRegistro, verificarCaptcha, verificarOtp,
} from "@/lib/ciudadano.ts";
import { objetivos } from "@/lib/ciudadano-objetivos.ts";
import { identidadCedula, ofertasSecop } from "@/lib/croma/externos.ts";
import { canonico, GENESIS, sha256 } from "@/lib/huella.ts";
import { permitirEscrituraPublica } from "@/lib/publico/limites.ts";
import { centroMunicipio } from "@/lib/secop/fuentes.ts";
import { cerrarCiudadano, ciudadanoActual, fallarOtp, iniciarCiudadano, intentosOtp, origen, secreto } from "@/lib/ciudadano-sesion.ts";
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

// Registro estricto (PARAMETROS §25): CAPTCHA, tope de registros por red y de cuentas por dispositivo, una cuenta por
// cédula y por celular, y la identidad cruzada con Registraduría (cédula vigente) y Procuraduría (nombre). Lo barato
// va primero: Croma solo se consulta si todo lo demás pasó. Nunca se muestra el nombre oficial.
// Cruces de identidad fallidos por red en el día (cada cruce consulta dos fuentes pagas): mismo tope que los registros.
const crucesFallidos = new Map<string, { dia: string; n: number }>();
function cruceFallido(red: string, max: number, sumar: boolean): boolean {
  const dia = new Date().toISOString().slice(0, 10);
  const c = crucesFallidos.get(red);
  const n = c?.dia === dia ? c.n : 0;
  if (sumar) crucesFallidos.set(red, { dia, n: n + 1 });
  return n >= max;
}

export async function registrar(f: FormData) {
  const R = "/ciudadano/registro";
  await limite(R);
  const s = secreto();
  const nombres = texto(f.get("nombres")), apellidos = texto(f.get("apellidos"));
  const conservar = { nombres, apellidos, cedula: texto(f.get("cedula")), celular: texto(f.get("celular")) };
  const falla = async (err: string): Promise<never> => {
    (await cookies()).set("registro_borrador", JSON.stringify(conservar), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: R, maxAge: 300 });
    return ir(R, { err });
  };
  const captcha_ok = verificarCaptcha(texto(f.get("captcha_token")), texto(f.get("captcha")), s, Date.now());
  const cc = normCedula(texto(f.get("cedula"))), cel = normCelular(texto(f.get("celular")));
  const o = await origen();
  const p = await prm("*", ["ciudadano_registros_ip_dia", "ciudadano_cuentas_dispositivo"] as const);
  const [existentes, [usoRed], [usoDisp]] = await Promise.all([
    q<{ clave_cc: string; clave_cel: string }>(`SELECT clave_cc, clave_cel FROM ciudadanos_vigentes WHERE clave_cc = {a:String} OR clave_cel = {b:String}`,
      { a: cc ? claveUnica("CC", cc, s) : "-", b: cel ? claveUnica("CEL", cel, s) : "-" }),
    q<{ n: string }>(`SELECT count() AS n FROM ciudadanos WHERE version = 1 AND red = {r:String} AND creado_ts > now64(3) - INTERVAL 1 DAY`, { r: o.red }),
    q<{ n: string }>(`SELECT count() AS n FROM ciudadanos_vigentes WHERE dispositivo = {d:String} AND dispositivo != ''`, { d: o.dispositivo }),
  ]);
  if (Number(usoRed?.n ?? 0) >= p.ciudadano_registros_ip_dia)
    await falla(`desde esta red ya se crearon ${p.ciudadano_registros_ip_dia} cuentas hoy: probá mañana o desde otra conexión`);
  if (Number(usoDisp?.n ?? 0) >= p.ciudadano_cuentas_dispositivo) await falla("este dispositivo ya tiene una cuenta de veeduría: ingresá con ella");
  const v = validarRegistro({ cedula: texto(f.get("cedula")), celular: texto(f.get("celular")), acepta_ley1581: f.get("ley1581") === "on", captcha_ok },
    { cc: new Set(existentes.map((x) => x.clave_cc)), cel: new Set(existentes.map((x) => x.clave_cel)) }, s);
  if (!v.ok) await falla(v.errores.join("; "));
  if (palabrasNombre(nombres).length < 1 || palabrasNombre(apellidos).length < 1) await falla("escribí tus nombres y tus apellidos como aparecen en la cédula");
  const ok = v as Extract<typeof v, { ok: true }>;
  if (cruceFallido(o.red, p.ciudadano_registros_ip_dia, false)) await falla("desde esta red hubo demasiados intentos de verificación de identidad hoy: probá mañana");
  const cruce = cruzarIdentidad(nombres, apellidos, await identidadCedula(ok.cedula));
  if (!cruce.ok) { cruceFallido(o.red, p.ciudadano_registros_ip_dia, true); await falla(`no pudimos verificar tu identidad: ${cruce.motivo}`); }
  const id = crypto.randomUUID(), pii = `pii-${id}`, ahora = aCH();
  // Ley 1581: cédula, celular y nombre solo en personas_pii; ciudadanos guarda HMAC y la máscara del celular.
  await insertar("personas_pii", [{ id: pii, relacion: "CIUDADANO", tipo_documento: "CC", documento: ok.cedula, nombre: `${nombres} ${apellidos}`, telefono: ok.celular,
    finalidad: "veeduria ciudadana del gasto de la emergencia", consentimiento_ts: ahora, version: 1 }]);
  await insertar("ciudadanos", [{ id, version: 1, clave_cc: claveUnica("CC", ok.cedula, s), clave_cel: claveUnica("CEL", ok.celular, s), pii_id: pii,
    celular_mascara: enmascarar(ok.celular), estado: "PENDIENTE_OTP", acepta_ley1581_ts: ahora, creado_ts: ahora, motivo: "registro web",
    identidad: "VERIFICADA", identidad_fuente: cruce.motivo, dispositivo: o.dispositivo, red: o.red }]);
  return enviarOtp(id, ok.celular, R);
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
  if (yo.identidad !== "VERIFICADA") ir(R, { err: "solo las cuentas con identidad verificada pueden reportar: creá tu cuenta de nuevo con tu cédula" });
  const e = texto(f.get("e")), objetivo = texto(f.get("objetivo")), descripcion = texto(f.get("descripcion"));
  if (!e || !objetivo || descripcion.length < 20) ir(R, { e, o: objetivo, err: "elegí el contrato o proyecto y describí lo que viste (mínimo 20 caracteres)" });
  const obj = (await objetivos(e)).find((x) => x.id === objetivo);
  if (!obj) ir(R, { e, err: "ese proyecto o contrato no está abierto a reportes en esta emergencia" });
  const camara = f.get("camara");
  const ev = await sha256Archivo(camara instanceof File && camara.size > 0 ? camara : f.get("evidencia"));
  if (!ev.sha256 || !ev.bytes) ir(R, { e, o: objetivo, err: "la evidencia es obligatoria (foto, video o documento)" });
  if (!EVIDENCIA.test(ev.tipo)) ir(R, { e, o: objetivo, err: "la evidencia debe ser foto (JPG, PNG, WEBP, HEIC), video (MP4, MOV, WEBM) o PDF" });
  const es_foto = ev.tipo.startsWith("image/");
  const exif = es_foto ? leerExif(ev.bytes) : null;
  const p = await prm(e, ["evidencia_exif_max_horas", "reporte_campana_ventana_horas", "reporte_campana_min_reportes", "reporte_campana_cuentas_nuevas_dias",
    "reporte_campana_similitud_texto", "evidencia_distancia_max_km"] as const);
  const geo = (k: string) => { const n = Number(texto(f.get(k))); return texto(f.get(k)) && Number.isFinite(n) ? n : null; };
  const gl = geo("lat"), gn = geo("lon");
  const usados = new Set((await q<{ h: string }>(`SELECT DISTINCT evidencia_sha256 AS h FROM reportes_ciudadanos WHERE evidencia_sha256 = {h:String}`, { h: ev.sha256 })).map((x) => x.h));
  const lugar = revisarLugarYFecha({ exif, geo: gl !== null && gn !== null ? { lat: gl, lon: gn } : null, lugar: await centroMunicipio(obj.municipio_dane),
    inicio: obj.inicio ? obj.inicio.replace(" ", "T") + "Z" : null, distancia_max_km: p.evidencia_distancia_max_km });
  const marcas = [
    ...revisarEvidencia({ exif, sha256: ev.sha256, usados, ahora: Date.now(), evidencia_exif_max_horas: p.evidencia_exif_max_horas, es_foto }),
    ...(es_foto ? marcasArchivo(ev.bytes) : []), ...lugar.marcas, ...(await conflictoCiudadano(yo.pii_id, obj.nit)),
  ];
  await guardarEvidencia(ev.sha256, ev.bytes);
  const o = await origen();
  const [prev] = await q<{ hash: string }>(`SELECT hash FROM reportes_ciudadanos WHERE emergencia_id = {e:String} AND version = 1 ORDER BY ts_servidor DESC, id DESC LIMIT 1`, { e });
  const id = crypto.randomUUID(), ts_servidor = aCH(), rad = radicado(id, ts_servidor);
  const hash_anterior = prev?.hash ?? GENESIS;
  const hash = sha256(`${hash_anterior}|${canonico({ id, radicado: rad, emergencia_id: e, ciudadano_id: yo.id, objetivo, descripcion, evidencia_sha256: ev.sha256, ts_servidor })}`);
  const gravedad = f.get("gravedad") === "GRAVE" ? "GRAVE" : "NORMAL";
  await insertar("reportes_ciudadanos", [{ id, emergencia_id: e, version: 1, radicado: rad, ciudadano_id: yo.id, objetivo, rubro: obj.rubro,
    tipo: ["HALLAZGO", "EVIDENCIA", "OTRO"].includes(texto(f.get("tipo"))) ? texto(f.get("tipo")) : "HALLAZGO", descripcion,
    evidencia_nombre: ev.nombre, evidencia_tipo: ev.tipo, evidencia_sha256: ev.sha256,
    exif_fecha: exif?.fecha ? aCH(new Date(exif.fecha)) : null, exif_lat: exif?.lat ?? null, exif_lon: exif?.lon ?? null, geo_lat: gl, geo_lon: gn,
    marcas, estado: "SIN_VERIFICAR", hash, hash_anterior, ts_servidor, gravedad, dispositivo: o.dispositivo, red: o.red, distancia_km: lugar.distancia_km }]);
  await alerta(e, { regla: "REPORTE_CIUDADANO", nivel: gravedad === "GRAVE" ? "ALERTA" : "INFO", entidad_tipo: "REPORTE", entidad_id: id, valor: marcas.length, umbral: 0,
    unidad: "marcas", detalle: `Reporte ${rad}${gravedad === "GRAVE" ? " (grave)" : ""} sobre ${obj.nombre}: sin verificar${marcas.length ? `, ${marcas.length} marca(s) para revisar` : ""}`,
    evidencia: { radicado: rad, objetivo, gravedad } });

  // Campañas coordinadas: los reportes sospechosos pasan a revisión y queda una alerta para el validador.
  const ventana = await q<{ id: string; objetivo: string; ts: string; cuenta: string; texto: string; estado: string; dispositivo: string; red: string }>(
    `SELECT r.id AS id, r.objetivo AS objetivo, toString(r.ts_servidor) AS ts, toString(c.creado_ts) AS cuenta, r.descripcion AS texto, toString(r.estado) AS estado,
            r.dispositivo AS dispositivo, r.red AS red
     FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND objetivo = {o:String}) AS r
     LEFT JOIN (SELECT id, creado_ts FROM ciudadanos_vigentes) AS c ON c.id = r.ciudadano_id`, { e, o: objetivo });
  const camp = detectarCampanas(ventana.map((x) => ({ ...x, ts: x.ts.replace(" ", "T") + "Z", cuenta_creada: x.cuenta.replace(" ", "T") + "Z" })), p, Date.now());
  for (const c of camp) {
    await alerta(e, { regla: "CAMPANA", nivel: "ALERTA", entidad_tipo: "REPORTE", entidad_id: c.objetivo, valor: c.reportes.length, umbral: p.reporte_campana_min_reportes,
      unidad: "reportes", detalle: c.detalle, evidencia: { reportes: c.reportes } });
    for (const rid of c.reportes) if (ventana.find((x) => x.id === rid)?.estado === "SIN_VERIFICAR")
      await nuevaVersion("reportes_ciudadanos", "reportes_vigentes", rid, { estado: "EN_REVISION", motivo: "posible campaña coordinada" });
  }
  ir(R, { e, ok: `Reporte recibido. Radicado ${rad} · hash ${hash}. Queda sin verificar hasta que un validador lo revise.` });
}

const EVIDENCIA = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime|webm)|application\/pdf)$/;

// Write-once: el archivo se nombra por su SHA-256 y nunca se sobrescribe.
async function guardarEvidencia(sha: string, bytes: Uint8Array) {
  const dir = join(process.cwd(), "..", ".anexos");
  await mkdir(dir, { recursive: true });
  try { await writeFile(join(dir, `${sha}.evidencia`), bytes, { flag: "wx" }); }
  catch (err) { if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err; }
}

// Conflicto de interés de quien reporta: figura en una empresa inscrita (la señalada o una competidora) o compitió con
// la señalada en procesos de SECOP. Son marcas para el validador, no bloquean el reporte.
async function conflictoCiudadano(pii_id: string, nit: string): Promise<string[]> {
  const [p] = await q<{ documento: string }>(`SELECT documento FROM personas_pii FINAL WHERE id = {i:String}`, { i: pii_id });
  const doc = (p?.documento ?? "").replace(/\D/g, "");
  if (!doc) return [];
  const ids = (await q<{ id: string }>(`SELECT id FROM personas_pii FINAL WHERE replaceRegexpAll(documento, '[^0-9]', '') = {d:String}`, { d: doc })).map((x) => x.id);
  const marcas: string[] = [];
  if (ids.length) {
    const emp = await q<{ nit: string; razon: string; terceros: string }>(
      `SELECT nit, razon_social AS razon, terceros FROM empresas_registro FINAL WHERE multiSearchAny(terceros, {i:Array(String)})`, { i: ids });
    for (const x of emp) {
      let ts: { rol?: string; pii_id?: string }[] = [];
      try { ts = JSON.parse(x.terceros); } catch { ts = []; }
      const t = ts.find((y) => y.pii_id && ids.includes(y.pii_id));
      if (!t) continue;
      marcas.push(x.nit === nit
        ? `conflicto de interés: quien reporta figura como ${t.rol ?? "vinculado"} del contratista señalado`
        : `posible competidor: quien reporta figura como ${t.rol ?? "vinculado"} de ${x.razon} (NIT ${x.nit}), otra empresa inscrita`);
    }
  }
  if (nit) {
    const propios = await ofertasSecop(doc, "conflicto de interés de quien reporta");
    if (propios === null) marcas.push("no se pudo consultar en SECOP si quien reporta compite con el contratista");
    else if (propios.length) {
      const del = await ofertasSecop(nit, "conflicto de interés de quien reporta");
      const comunes = propios.filter((x) => del?.includes(x));
      marcas.push(comunes.length
        ? `posible competidor: quien reporta ofertó en ${comunes.length} proceso(s) de SECOP donde también ofertó el contratista señalado`
        : `quien reporta ha presentado ofertas en ${propios.length} proceso(s) de SECOP`);
    }
  }
  return marcas;
}

// Apelación del ciudadano ante segunda instancia cuando un validador descartó su reporte (PARAMETROS §26).
export async function apelarReporte(f: FormData) {
  const yo = await ciudadanoActual();
  if (!yo) ir("/ciudadano/login", { err: "Ingresá para apelar" });
  const radicado = texto(f.get("radicado")), motivo = texto(f.get("motivo")), instancia = texto(f.get("instancia"));
  const [r] = await q<{ id: string; emergencia_id: string; estado: string; revisado_por: string }>(
    `SELECT id, emergencia_id, toString(estado) AS estado, revisado_por FROM reportes_vigentes WHERE radicado = {r:String} AND ciudadano_id = {c:String}`,
    { r: radicado, c: yo.id });
  if (!r || r.estado !== "DESCARTADO") ir("/ciudadano/reportes", { err: "Solo se apela un reporte tuyo que fue descartado" });
  if (motivo.length < 15 || !["CONTRALORIA", "PROCURADURIA", "VEEDURIA"].includes(instancia))
    ir("/ciudadano/reportes", { err: "Contá en al menos 15 caracteres por qué apelás y elegí la instancia" });
  const [ya] = await q<{ id: string }>(`SELECT id FROM apelaciones FINAL WHERE objeto_id = {o:String}`, { o: r.id });
  if (ya) ir("/ciudadano/reportes", { err: `Ya apelaste este reporte (${ya.id})` });
  const id = `APL-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
  await insertar("apelaciones", [{ id, emergencia_id: r.emergencia_id, objeto_tipo: "REPORTE", objeto_id: r.id, origen: "CIUDADANO", solicitante: yo.id,
    instancia, motivo, estado: "RADICADA", decision_apelada: `DESCARTADO por ${r.revisado_por || "un validador"}`, version: 1, ts: aCH() }]);
  ir("/ciudadano/reportes", { ok: `Apelación ${id} radicada ante segunda instancia. La resuelve una entidad distinta a la que descartó tu reporte.` });
}
