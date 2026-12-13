// Ciudadanos y reportes (ADR 0009 §4–§5, PARAMETROS §20). Funciones puras: sin cookies ni ClickHouse.
// Identidad simulada en la demo con la misma forma que tendría la real: cédula + celular únicos (HMAC con sal del
// servidor, nunca en claro fuera de personas_pii), OTP por SMS y CAPTCHA firmados, aceptación de la Ley 1581.
import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { cosenoTexto } from "./similitud.ts";

// ── Documento y celular ─────────────────────────────────────────────────────────────────────────────────
export const normCedula = (s: string): string | null => {
  const d = s.replace(/[\s.]/g, "");
  return /^\d{6,10}$/.test(d) ? d.replace(/^0+/, "") : null;
};

// Celular colombiano: 10 dígitos que empiezan por 3, con o sin +57.
export const normCelular = (s: string): string | null => {
  const d = s.replace(/[\s()-]/g, "").replace(/^\+?57(?=3\d{9}$)/, "");
  return /^3\d{9}$/.test(d) ? d : null;
};

// Clave de unicidad: HMAC con sal del servidor. Sirve para «ya existe una cuenta» sin poder recuperar el dato.
export const claveUnica = (tipo: "CC" | "CEL", valor: string, secreto: string) =>
  createHmac("sha256", secreto).update(`ciudadano:${tipo}:${valor}`).digest("hex");

export const enmascarar = (cel: string) => `${cel.slice(0, 3)} *** ${cel.slice(-2)}`;

export type Registro = { cedula: string; celular: string; acepta_ley1581: boolean; captcha_ok: boolean };
export type RegistroValido = { ok: true; cedula: string; celular: string } | { ok: false; errores: string[] };

export function validarRegistro(r: Registro, existentes: { cc: Set<string>; cel: Set<string> }, secreto: string): RegistroValido {
  const errores: string[] = [];
  const cc = normCedula(r.cedula), cel = normCelular(r.celular);
  if (!cc) errores.push("la cédula debe tener entre 6 y 10 dígitos");
  if (!cel) errores.push("el celular debe ser colombiano: 10 dígitos que empiezan por 3");
  if (!r.acepta_ley1581) errores.push("hay que aceptar el tratamiento de datos (Ley 1581 de 2012)");
  if (!r.captcha_ok) errores.push("el CAPTCHA no es correcto o venció");
  if (cc && existentes.cc.has(claveUnica("CC", cc, secreto))) errores.push("ya existe una cuenta con esa cédula");
  if (cel && existentes.cel.has(claveUnica("CEL", cel, secreto))) errores.push("ya existe una cuenta con ese celular");
  return errores.length || !cc || !cel ? { ok: false, errores } : { ok: true, cedula: cc, celular: cel };
}

// ── Tokens firmados (OTP, CAPTCHA, sesión ciudadana) ─────────────────────────────────────────────────────
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64url");
const hmac = (datos: string, secreto: string) => createHmac("sha256", secreto).update(datos).digest();

export function firmar(o: Record<string, unknown> & { exp: number }, secreto: string): string {
  const d = b64(JSON.stringify(o));
  return `${d}.${b64(hmac(d, secreto))}`;
}

export function leerFirmado<T extends { exp: number }>(token: string | undefined, secreto: string, ahora = Date.now()): T | null {
  if (!token) return null;
  const [d, f, ...resto] = token.split(".");
  if (!d || !f || resto.length) return null;
  const esperada = hmac(d, secreto), dada = Buffer.from(f, "base64url");
  if (dada.length !== esperada.length || !timingSafeEqual(dada, esperada)) return null;
  try {
    const o = JSON.parse(Buffer.from(d, "base64url").toString("utf8")) as T;
    return typeof o.exp === "number" && o.exp > ahora ? o : null;
  } catch { return null; }
}

const huella = (texto: string, secreto: string) => hmac(texto, secreto).toString("hex");

// OTP: el código va por SMS (simulado: la demo lo muestra en pantalla). El desafío firmado lleva solo hashes.
export type Desafio = { id: string; k: string; h: string; exp: number };
export function emitirOtp(celular: string, secreto: string, ahora: number, ttl_minutos: number, digitos: number,
  aleatorio = (n: number) => randomInt(n)): { codigo: string; desafio: string; id: string } {
  const codigo = String(aleatorio(10 ** digitos)).padStart(digitos, "0");
  const id = huella(`${celular}:${ahora}:${codigo}`, secreto).slice(0, 16);
  const k = claveUnica("CEL", celular, secreto);
  return { codigo, id, desafio: firmar({ id, k, h: huella(`otp:${id}:${codigo}`, secreto), exp: ahora + ttl_minutos * 60_000 }, secreto) };
}

// `intentos` = fallos previos de este desafío (los cuenta el servidor por id; el token no los guarda).
// `clave_cel` = claveUnica("CEL", celular): el servidor la tiene en `ciudadanos` sin guardar el celular en claro.
export function verificarOtp(desafio: string, codigo: string, clave_cel: string, secreto: string, ahora: number,
  intentos: number, intentos_max: number): { ok: boolean; motivo: string; id?: string } {
  const d = leerFirmado<Desafio>(desafio, secreto, ahora);
  if (!d) return { ok: false, motivo: "el código venció o el desafío no es válido: pedí uno nuevo" };
  if (intentos >= intentos_max) return { ok: false, id: d.id, motivo: `se agotaron los ${intentos_max} intentos: pedí un código nuevo` };
  if (d.k !== clave_cel) return { ok: false, id: d.id, motivo: "el código se envió a otro celular" };
  const ok = d.h === huella(`otp:${d.id}:${codigo.trim()}`, secreto);
  return ok ? { ok: true, id: d.id, motivo: "celular verificado" }
    : { ok: false, id: d.id, motivo: `código incorrecto (quedan ${intentos_max - intentos - 1} intentos)` };
}

// CAPTCHA aritmético firmado. ponytail: en producción, un CAPTCHA real (hCaptcha/Turnstile).
export function emitirCaptcha(secreto: string, ahora: number, ttl_minutos: number, aleatorio = (n: number) => randomInt(n)) {
  const a = 2 + aleatorio(8), b = 2 + aleatorio(8);
  return { pregunta: `¿Cuánto es ${a} + ${b}?`, token: firmar({ h: huella(`captcha:${a + b}`, secreto), exp: ahora + ttl_minutos * 60_000 }, secreto) };
}
export function verificarCaptcha(token: string, respuesta: string, secreto: string, ahora: number): boolean {
  const d = leerFirmado<{ h: string; exp: number }>(token, secreto, ahora);
  return !!d && d.h === huella(`captcha:${Number(respuesta.trim())}`, secreto);
}

// ── Reportes ────────────────────────────────────────────────────────────────────────────────────────────
export const ESTADOS_REPORTE = ["SIN_VERIFICAR", "EN_REVISION", "CONFIRMADO", "DESCARTADO"] as const;
export type EstadoReporte = (typeof ESTADOS_REPORTE)[number];
const PASOS: Record<EstadoReporte, EstadoReporte[]> = {
  SIN_VERIFICAR: ["EN_REVISION", "CONFIRMADO", "DESCARTADO"], EN_REVISION: ["CONFIRMADO", "DESCARTADO"], CONFIRMADO: [], DESCARTADO: [],
};
export const transicionReporte = (de: EstadoReporte, a: EstadoReporte): string | null =>
  PASOS[de].includes(a) ? null : `un reporte ${de} no pasa a ${a}`;
export const visiblePublico = (e: EstadoReporte) => e === "CONFIRMADO";

// Radicado legible y estable: RC-AAAAMMDD-xxxxxx (de la fecha del servidor y el id).
export const radicado = (id: string, ts: string) => `RC-${ts.slice(0, 10).replace(/-/g, "")}-${huella(id, "radicado").slice(0, 6).toUpperCase()}`;

export function estadoRespuesta(reporte_ts: string, respondido: boolean, ahora: number, plazo_horas: number): "RESPONDIO" | "EN_PLAZO" | "NO_RESPONDIO" {
  if (respondido) return "RESPONDIO";
  return ahora - Date.parse(reporte_ts) > plazo_horas * 3_600_000 ? "NO_RESPONDIO" : "EN_PLAZO";
}

// ── EXIF mínimo de un JPEG: fecha original y GPS ─────────────────────────────────────────────────────────
export type Exif = { fecha?: string; lat?: number; lon?: number };

export function leerExif(buf: Uint8Array): Exif | null {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.length < 4 || v.getUint16(0) !== 0xffd8) return null;
  let p = 2;
  while (p + 4 <= buf.length) {
    if (buf[p] !== 0xff) return null;
    const marca = buf[p + 1], largo = v.getUint16(p + 2);
    if (marca === 0xda || marca === 0xd9) return null; // empieza la imagen: no hubo APP1
    if (marca === 0xe1 && String.fromCharCode(...buf.slice(p + 4, p + 8)) === "Exif") return tiff(v, p + 10, p + 2 + largo);
    p += 2 + largo;
  }
  return null;
}

function tiff(v: DataView, t: number, fin: number): Exif | null {
  if (t + 8 > fin) return null;
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o: number) => v.getUint16(t + o, le), u32 = (o: number) => v.getUint32(t + o, le);
  const ifd = (o: number) => {
    const m = new Map<number, { tipo: number; n: number; off: number }>();
    if (t + o + 2 > fin) return m;
    const k = u16(o);
    for (let i = 0; i < k; i++) {
      const e = o + 2 + i * 12;
      if (t + e + 12 > fin) break;
      const tipo = u16(e + 2), n = u32(e + 4);
      const tam = ({ 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 } as Record<number, number>)[tipo] ?? 1;
      m.set(u16(e), { tipo, n, off: tam * n <= 4 ? e + 8 : u32(e + 8) });
    }
    return m;
  };
  const ascii = (x?: { n: number; off: number }) =>
    x ? Array.from({ length: x.n }, (_, i) => v.getUint8(t + x.off + i)).map((c) => String.fromCharCode(c)).join("").replace(/\0.*$/, "") : "";
  const racional = (x: { off: number }, i: number) => u32(x.off + 8 * i) / (u32(x.off + 8 * i + 4) || 1);
  const grados = (x?: { off: number; n: number }) => (x && x.n >= 3 ? racional(x, 0) + racional(x, 1) / 60 + racional(x, 2) / 3600 : undefined);

  const ifd0 = ifd(u32(4));
  const out: Exif = {};
  const exifPtr = ifd0.get(0x8769);
  const fechaTxt = (exifPtr ? ascii(ifd(u32(exifPtr.off)).get(0x9003)) : "") || ascii(ifd0.get(0x0132));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(fechaTxt);
  // EXIF no trae zona horaria: se interpreta como hora de Colombia (UTC−5), donde ocurre la emergencia.
  if (m) out.fecha = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}-05:00`).toISOString();
  const gpsPtr = ifd0.get(0x8825);
  if (gpsPtr) {
    const g = ifd(u32(gpsPtr.off));
    const lat = grados(g.get(2)), lon = grados(g.get(4));
    if (lat !== undefined && lon !== undefined) {
      out.lat = ascii(g.get(1)) === "S" ? -lat : lat;
      out.lon = ascii(g.get(3)) === "W" ? -lon : lon;
    }
  }
  return out;
}

// Marcas de revisión de una evidencia (no rechazan: el reporte entra SIN_VERIFICAR y el revisor las ve).
export function revisarEvidencia(a: { exif: Exif | null; sha256: string; usados: Set<string>; ahora: number; evidencia_exif_max_horas: number;
  es_foto: boolean }): string[] {
  const m: string[] = [];
  if (a.usados.has(a.sha256)) m.push("evidencia repetida: el mismo archivo ya se usó en otro reporte");
  if (!a.es_foto) return m;
  if (!a.exif?.fecha) m.push("la foto no trae fecha EXIF (puede ser una captura, descargada de internet o editada)");
  else {
    const h = (a.ahora - Date.parse(a.exif.fecha)) / 3_600_000;
    if (h > a.evidencia_exif_max_horas) m.push(`la foto se tomó hace ${Math.round(h)} h (> ${a.evidencia_exif_max_horas} h antes del reporte)`);
    if (h < -1) m.push("la fecha EXIF de la foto es posterior al reporte");
  }
  if (a.exif && a.exif.lat === undefined) m.push("la foto no trae ubicación GPS");
  return m;
}

// ── Campañas coordinadas ────────────────────────────────────────────────────────────────────────────────
export type PrmCampana = { reporte_campana_ventana_horas: number; reporte_campana_min_reportes: number;
  reporte_campana_cuentas_nuevas_dias: number; reporte_campana_similitud_texto: number };
export type ReporteCampana = { id: string; objetivo: string; ts: string; cuenta_creada: string; texto: string };

export function detectarCampanas(reportes: ReporteCampana[], prm: PrmCampana, ahora: number) {
  const desde = ahora - prm.reporte_campana_ventana_horas * 3_600_000;
  const porObjetivo = new Map<string, ReporteCampana[]>();
  for (const r of reportes) if (Date.parse(r.ts) >= desde) porObjetivo.set(r.objetivo, [...(porObjetivo.get(r.objetivo) ?? []), r]);
  const out: { objetivo: string; reportes: string[]; nuevas: number; parecidos: number; detalle: string }[] = [];
  for (const [objetivo, rs] of porObjetivo) {
    if (rs.length < prm.reporte_campana_min_reportes) continue;
    const nueva = (r: ReporteCampana) => (Date.parse(r.ts) - Date.parse(r.cuenta_creada)) / 86_400_000 < prm.reporte_campana_cuentas_nuevas_dias;
    const parecido = (r: ReporteCampana) => rs.some((o) => o.id !== r.id && cosenoTexto(o.texto, r.texto) >= prm.reporte_campana_similitud_texto);
    const sospechosos = rs.filter((r) => nueva(r) || parecido(r));
    if (sospechosos.length < prm.reporte_campana_min_reportes) continue;
    const nuevas = rs.filter(nueva).length, parecidos = rs.filter(parecido).length;
    out.push({ objetivo, reportes: sospechosos.map((r) => r.id), nuevas, parecidos,
      detalle: `${rs.length} reportes sobre ${objetivo} en ${prm.reporte_campana_ventana_horas} h: ${nuevas} de cuentas con menos de ` +
        `${prm.reporte_campana_cuentas_nuevas_dias} días, ${parecidos} con texto casi igual a otro (≥ ${Math.round(100 * prm.reporte_campana_similitud_texto)} %)` });
  }
  return out;
}
