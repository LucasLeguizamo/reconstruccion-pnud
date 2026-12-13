// Paneles por actor (ADR 0037, PARAMETROS §25): lógica pura de compra similar, huella, ciudadanos, antecedentes,
// donaciones, sincronización, proyección, guion de 45 s y solicitudes. Los valores de prm son los de la semilla.
import assert from "node:assert/strict";
import { test } from "node:test";
import { comprasSimilares, cosenoTexto, fraccionamiento, puntaje, unspscIgual, type Compra, type PrmSim } from "../lib/similitud.ts";
import { encadenar, huellasDiarias, verificarHuellas, canonico, GENESIS } from "../lib/huella.ts";
import {
  claveUnica, detectarCampanas, emitirCaptcha, emitirOtp, leerExif, normCedula, normCelular, radicado, revisarEvidencia,
  transicionReporte, validarRegistro, verificarCaptcha, verificarOtp, estadoRespuesta, visiblePublico,
} from "../lib/ciudadano.ts";
import { decidirAntecedentes, sinAntecedentes, contar } from "../lib/antecedentes.ts";
import { antecedentesMock, cufeMock } from "../lib/croma/mock.ts";
import { montoCop, transicionDonacion, validarAnuncio, type Donacion } from "../lib/donaciones.ts";
import { antecedentes, conciliar, facturadoSinSoporte, facturasPendientes, huella, resumen, valorAtipico } from "../lib/sincronizacion.ts";
import { concepto, rubroDe } from "../lib/secop/clasificar.ts";
import { clausula, palabrasClave } from "../lib/secop/fuentes.ts";
import { agotaPronto, proyectar } from "../lib/proyeccion.ts";
import { guion, revisarEditorial, type Hecho } from "../lib/pildoras/guion45.ts";
import { compararCotizaciones, decidir, puedeAsignar } from "../lib/solicitudes.ts";
import { ACCION_ROL, ROLES, conflictoFunciones } from "../lib/permisos.ts";

const PRM: PrmSim = { sim_ventana_dias: 90, sim_alerta_media: 70, sim_alerta_alta: 90, sim_peso_unspsc: 0.3, sim_peso_objeto: 0.4,
  sim_peso_items: 0.3, sim_fracc_ventana_dias: 30, sim_fracc_min_compras: 3, fracc_umbral_cop: 20_000_000, fracc_banda_debajo: 0.3 };
const compra = (x: Partial<Compra>): Compra => ({ id: "c", entidad: "UNGRD", municipio_dane: "27001", unspsc: "50202301",
  objeto: "Suministro de agua potable en bolsa de 6 litros para familias damnificadas", items: ["BOLSA_AGUA"], monto: 10_000_000,
  fecha: "2026-12-01", proveedor_nit: "900123456", ...x });

// ── Compra similar ─────────────────────────────────────────────────────────────────────────────────────────
test("compra similar: misma clase UNSPSC, objeto casi igual e ítems iguales da alerta ALTA con desglose", () => {
  const nueva = compra({ id: "n", fecha: "2026-12-10", objeto: "Suministro de agua potable en bolsas de 6 litros para familias damnificadas" });
  const r = comprasSimilares(nueva, [compra({ id: "a" })], PRM);
  assert.equal(r.length, 1);
  assert.equal(r[0].nivel, "ALTA");
  assert.ok(r[0].puntaje >= 90, String(r[0].puntaje));
  assert.match(r[0].explicacion, /misma clase.*trigramas.*ítems iguales 100 %/);
});

test("compra similar: otra entidad, otra zona o fuera de la ventana no se compara", () => {
  const nueva = compra({ id: "n", fecha: "2026-12-10" });
  assert.deepEqual(comprasSimilares(nueva, [compra({ id: "a", entidad: "PNUD" }), compra({ id: "b", municipio_dane: "05001" }),
    compra({ id: "c", fecha: "2026-08-01" })], PRM), []);
});

test("compra similar: objeto distinto y otro UNSPSC queda por debajo de la alerta media", () => {
  const otra = compra({ id: "a", unspsc: "56101500", objeto: "Carpas familiares para albergue temporal", items: ["CARPA_4P"] });
  const p = puntaje(compra({ id: "n" }), otra, PRM);
  assert.ok(p.puntaje < 70, String(p.puntaje));
  assert.equal(unspscIgual("50202301", "50202399"), 1);
  assert.equal(unspscIgual("50202301", "50201100"), 0.5);
  assert.ok(cosenoTexto("agua potable", "Agua  potable!") > 0.99);
});

test("compra similar usa el embedding cuando las dos compras lo traen", () => {
  const p = puntaje(compra({ embedding: [1, 0, 0] }), compra({ objeto: "otra cosa", embedding: [1, 0, 0] }), PRM);
  assert.equal(p.metodo_objeto, "embedding");
  assert.equal(p.objeto, 1);
});

test("fraccionamiento: 3 compras similares justo bajo el umbral que suman más alertan; 2 no", () => {
  const h = [compra({ id: "a", monto: 18_000_000, fecha: "2026-12-01" }), compra({ id: "b", monto: 19_000_000, fecha: "2026-12-05" })];
  const n = compra({ id: "n", monto: 17_000_000, fecha: "2026-12-10" });
  const f = fraccionamiento(n, h, PRM);
  assert.ok(f);
  assert.equal(f.suma, 54_000_000);
  assert.match(f.detalle, /3 compras similares/);
  assert.equal(fraccionamiento(n, h.slice(0, 1), PRM), null);
  assert.equal(fraccionamiento(compra({ id: "n", monto: 5_000_000 }), h, PRM), null, "fuera de la banda no cuenta");
});

// ── Huella ─────────────────────────────────────────────────────────────────────────────────────────────────
const libro = [
  { id: "e1", ts: "2026-12-10 09:00:00.000", tipo: "ADICION", monto: 100 },
  { id: "e2", ts: "2026-12-10 10:00:00.000", tipo: "ASIGNACION", monto: 40 },
  { id: "e3", ts: "2026-12-11 08:00:00.000", tipo: "RECHAZO", monto: 90 },
];

test("huella: el hash se encadena y la huella del día es el último hash", () => {
  const c = encadenar(libro);
  assert.equal(c[0].hash_anterior, GENESIS);
  assert.equal(c[1].hash_anterior, c[0].hash);
  const h = huellasDiarias(c);
  assert.deepEqual(h.map((x) => [x.dia, x.eventos, x.ultimo_id]), [["2026-12-10", 2, "e2"], ["2026-12-11", 1, "e3"]]);
  assert.equal(h[1].hash, c[2].hash);
  assert.equal(canonico({ b: 1, a: [2, { d: 1, c: 2 }] }), '{"a":[2,{"c":2,"d":1}],"b":1}');
});

test("huella: tocar un evento viejo rompe la huella de ese día y se detecta", () => {
  const publicadas = huellasDiarias(encadenar(libro));
  const tocado = libro.map((e) => (e.id === "e2" ? { ...e, monto: 41 } : e));
  const v = verificarHuellas(huellasDiarias(encadenar(tocado)), publicadas);
  assert.equal(v.ok, false);
  assert.equal(v.dia_roto, "2026-12-10");
  assert.equal(verificarHuellas(huellasDiarias(encadenar(libro)), publicadas).ok, true);
});

// ── Ciudadanos ─────────────────────────────────────────────────────────────────────────────────────────────
const S = "secreto-de-prueba";
test("registro: normaliza cédula y celular, exige Ley 1581 y CAPTCHA, una cuenta por cédula y por celular", () => {
  assert.equal(normCedula("1.020.304.050"), "1020304050");
  assert.equal(normCedula("12"), null);
  assert.equal(normCelular("+57 310 555 1234"), "3105551234");
  assert.equal(normCelular("6015551234"), null);
  const vacio = { cc: new Set<string>(), cel: new Set<string>() };
  assert.deepEqual(validarRegistro({ cedula: "1020304050", celular: "3105551234", acepta_ley1581: true, captcha_ok: true }, vacio, S),
    { ok: true, cedula: "1020304050", celular: "3105551234" });
  const r = validarRegistro({ cedula: "1020304050", celular: "3105551234", acepta_ley1581: false, captcha_ok: false },
    { cc: new Set([claveUnica("CC", "1020304050", S)]), cel: new Set([claveUnica("CEL", "3105551234", S)]) }, S);
  assert.equal(r.ok, false);
  if (!r.ok) assert.equal(r.errores.length, 4);
});

test("OTP: código correcto pasa, incorrecto descuenta intentos, vencido o de otro celular no pasa", () => {
  const t0 = Date.parse("2026-12-12T10:00:00Z");
  const o = emitirOtp("3105551234", S, t0, 10, 6, () => 42);
  const k = claveUnica("CEL", "3105551234", S), otro = claveUnica("CEL", "3109999999", S);
  assert.equal(o.codigo, "000042");
  assert.equal(verificarOtp(o.desafio, "000042", k, S, t0 + 60_000, 0, 3).ok, true);
  assert.match(verificarOtp(o.desafio, "111111", k, S, t0, 0, 3).motivo, /quedan 2 intentos/);
  assert.match(verificarOtp(o.desafio, "000042", k, S, t0, 3, 3).motivo, /se agotaron/);
  assert.match(verificarOtp(o.desafio, "000042", otro, S, t0, 0, 3).motivo, /otro celular/);
  assert.match(verificarOtp(o.desafio, "000042", k, S, t0 + 11 * 60_000, 0, 3).motivo, /venció/);
  assert.equal(verificarOtp(o.desafio, "000042", k, "otro-secreto", t0, 0, 3).ok, false);
});

test("CAPTCHA firmado", () => {
  const c = emitirCaptcha(S, 0, 10, () => 3);
  assert.equal(c.pregunta, "¿Cuánto es 5 + 5?");
  assert.equal(verificarCaptcha(c.token, "10", S, 1000), true);
  assert.equal(verificarCaptcha(c.token, "11", S, 1000), false);
});

// JPEG mínimo con EXIF (TIFF little endian): DateTimeOriginal en el IFD Exif y GPS N/W.
function jpegConExif(fecha: string, gps = true): Uint8Array {
  const b: number[] = [];
  const u16 = (n: number) => b.push(n & 255, n >> 8), u32 = (n: number) => b.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24);
  const entrada = (tag: number, tipo: number, n: number, v: number) => { u16(tag); u16(tipo); u32(n); u32(v); };
  // TIFF: cabecera 8, IFD0 en 8 con 2 entradas (Exif ptr, GPS ptr) = 2+24+4 = 30 → Exif IFD en 38
  b.push(0x49, 0x49); u16(42); u32(8);
  u16(2); entrada(0x8769, 4, 1, 38); entrada(0x8825, 4, 1, gps ? 56 : 0); u32(0);
  // Exif IFD en 38: 1 entrada DateTimeOriginal (20 bytes ASCII en 112) → 2+12+4 = 18 → GPS en 56
  u16(1); entrada(0x9003, 2, 20, 112); u32(0);
  // GPS IFD en 56: 4 entradas → 2+48+4 = 54 → datos en 110 (2 de relleno) y fecha en 112
  u16(4); entrada(1, 2, 2, 0x4e); entrada(2, 5, 3, 132); entrada(3, 2, 2, 0x57); entrada(4, 5, 3, 156); u32(0);
  b.push(0, 0);
  for (const c of fecha) b.push(c.charCodeAt(0)); b.push(0);
  for (const [g, m, s] of [[5, 41, 0], [76, 39, 36]]) { u32(g); u32(1); u32(m); u32(1); u32(s); u32(1); }
  const tiff = b;
  const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255, ...app1, 0xff, 0xd9]);
}

test("EXIF: lee fecha (hora de Colombia) y GPS de un JPEG; sin EXIF devuelve null", () => {
  const e = leerExif(jpegConExif("2026:12:11 09:30:00"));
  assert.equal(e?.fecha, "2026-12-11T14:30:00.000Z");
  assert.ok(Math.abs((e?.lat ?? 0) - 5.6833) < 0.001);
  assert.ok(Math.abs((e?.lon ?? 0) + 76.66) < 0.001);
  assert.equal(leerExif(new Uint8Array([0xff, 0xd8, 0xff, 0xd9])), null);
  assert.equal(leerExif(new Uint8Array([1, 2, 3])), null);
});

test("evidencia: foto vieja, sin EXIF o repetida queda marcada para revisión", () => {
  const ahora = Date.parse("2026-12-12T15:00:00Z");
  const exif = leerExif(jpegConExif("2026:12:01 09:30:00"));
  assert.match(revisarEvidencia({ exif, sha256: "x", usados: new Set(), ahora, evidencia_exif_max_horas: 72, es_foto: true })[0], /se tomó hace \d+ h/);
  assert.match(revisarEvidencia({ exif: null, sha256: "x", usados: new Set(["x"]), ahora, evidencia_exif_max_horas: 72, es_foto: true }).join(" "),
    /repetida.*no trae fecha EXIF/);
  assert.deepEqual(revisarEvidencia({ exif: leerExif(jpegConExif("2026:12:12 08:00:00")), sha256: "y", usados: new Set(), ahora, evidencia_exif_max_horas: 72, es_foto: true }), []);
});

test("reportes: estados, visibilidad pública, radicado y derecho de respuesta", () => {
  assert.equal(transicionReporte("SIN_VERIFICAR", "CONFIRMADO"), null);
  assert.match(transicionReporte("DESCARTADO", "CONFIRMADO") ?? "", /no pasa/);
  assert.equal(visiblePublico("SIN_VERIFICAR"), false);
  assert.equal(visiblePublico("CONFIRMADO"), true);
  assert.match(radicado("abc", "2026-12-12 10:00:00"), /^RC-20261212-[0-9A-F]{6}$/);
  const t = "2026-12-10T10:00:00Z";
  assert.equal(estadoRespuesta(t, false, Date.parse("2026-12-11T10:00:00Z"), 48), "EN_PLAZO");
  assert.equal(estadoRespuesta(t, false, Date.parse("2026-12-13T10:00:01Z"), 48), "NO_RESPONDIO");
  assert.equal(estadoRespuesta(t, true, Date.parse("2026-12-20T10:00:00Z"), 48), "RESPONDIO");
});

test("campaña coordinada: 5 reportes del mismo contrato en 24 h de cuentas nuevas o texto copiado", () => {
  const prm = { reporte_campana_ventana_horas: 24, reporte_campana_min_reportes: 5, reporte_campana_cuentas_nuevas_dias: 7, reporte_campana_similitud_texto: 0.8 };
  const ahora = Date.parse("2026-12-12T20:00:00Z");
  const rs = Array.from({ length: 5 }, (_, i) => ({ id: `r${i}`, objetivo: "CTO-1", ts: `2026-12-12T1${i}:00:00Z`,
    cuenta_creada: "2026-12-11T00:00:00Z", texto: `Texto distinto número ${i} sobre otra cosa ${"xyz".repeat(i)}` }));
  assert.equal(detectarCampanas(rs, prm, ahora).length, 1);
  const viejas = rs.map((r, i) => ({ ...r, cuenta_creada: "2025-01-01T00:00:00Z", texto: ["agua", "carpas", "mercados", "medicinas", "escuela"][i] }));
  assert.deepEqual(detectarCampanas(viejas, prm, ahora), []);
  const copiadas = viejas.map((r) => ({ ...r, texto: "La obra del puente está abandonada y nadie trabaja desde hace un mes" }));
  assert.equal(detectarCampanas(copiadas, prm, ahora)[0]?.parecidos, 5);
});

// ── Antecedentes y mock ────────────────────────────────────────────────────────────────────────────────────
test("antecedentes: sanción, RUT suspendido u OFAC bloquean; antecedente judicial del rep. legal solo alerta", () => {
  assert.equal(decidirAntecedentes(antecedentesMock("900123456")).estado, "OK");
  const s = decidirAntecedentes(antecedentesMock("901234567"));
  assert.equal(s.estado, "ALERTA");
  assert.equal(s.alertas[0].regla, "POLICIA");
  assert.equal(s.alertas[0].simulada, true);
  assert.deepEqual(decidirAntecedentes(antecedentesMock("901999888")).bloquea.map((b) => b.regla), ["PROCURADURIA", "SECOP"]);
  assert.deepEqual(decidirAntecedentes(antecedentesMock("902555444")).bloquea.map((b) => b.regla), ["RUT"]);
  assert.deepEqual(decidirAntecedentes(antecedentesMock("999000111")).bloquea.map((b) => b.regla), ["OFAC"]);
  assert.deepEqual(decidirAntecedentes({}).faltan, ["RUT/RUES", "Procuraduría", "Contraloría", "SECOP", "OFAC"]);
  assert.equal(sinAntecedentes({ verdict: "NO REGISTRA SANCIONES" }), true);
  assert.equal(sinAntecedentes({ verdict: "REGISTRA ANTECEDENTES" }), false);
  assert.equal(contar({ found: true, results: [1, 2] }), 2);
  assert.equal(cufeMock("CUFE-NOEXISTE-123", "1").found, false);
  assert.equal(cufeMock("a1b2c3d4e5f6", "1").found, true);
});

// ── Donaciones ─────────────────────────────────────────────────────────────────────────────────────────────
const don = (x: Partial<Donacion> = {}): Donacion => ({ id: "d1", actor_id: "don-1", donante: "Fundacion Esperanza", donante_nit: "900777111",
  estado: "ANUNCIADA", monto: 50_000, moneda: "USD", tasa_cop: 4000, destino_rubro: "R04", evidencia_sha256: "", evidencia_nombre: "", ...x });

test("donaciones: anunciada → recibida (con evidencia) → conciliada (donante limpio); nada se salta", () => {
  assert.equal(montoCop(50_000, "USD", 4000), 200_000_000);
  assert.match(validarAnuncio({ donante: "x", monto: 10, moneda: "EUR", tasa_cop: 0 })[0], /tasa a COP/);
  assert.deepEqual(validarAnuncio({ donante: "x", monto: 10, moneda: "COP", tasa_cop: 0 }), []);
  assert.deepEqual(transicionDonacion(don(), "CONCILIADA", {}), { ok: false, regla: "ESTADO", motivo: "una donación ANUNCIADA no pasa a CONCILIADA (orden: anunciada → recibida → conciliada)" });
  assert.equal(transicionDonacion(don(), "RECIBIDA", {}).ok, false);
  assert.equal(transicionDonacion(don(), "RECIBIDA", { evidencia_sha256: "abc" }).ok, true);
  const recibida = don({ estado: "RECIBIDA", evidencia_sha256: "abc" });
  assert.equal(transicionDonacion(recibida, "CONCILIADA", {}).ok, false);
  assert.equal(transicionDonacion(recibida, "CONCILIADA", { antecedentes: decidirAntecedentes(antecedentesMock("900777111")) }).ok, true);
  const r = transicionDonacion(recibida, "CONCILIADA", { antecedentes: decidirAntecedentes(antecedentesMock("999000111")) });
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.motivo, /OFAC/);
});

// ── Sincronización ─────────────────────────────────────────────────────────────────────────────────────────
test("sincronización: OK, no registrado, sobrecupo, fuera de rubro, rubro mal asignado y diferencia de valor", () => {
  const base = { nit_entidad: "899999", unspsc: "50202301", objeto: "agua", fecha_firma: "2026-12-01" };
  const contratos = [
    { ...base, id_contrato: "C1", proveedor_nit: "1", valor: 100, rubro_sugerido: "R04" },
    { ...base, id_contrato: "C2", proveedor_nit: "2", valor: 50, rubro_sugerido: "R04" },
    { ...base, id_contrato: "C3", proveedor_nit: "3", valor: 9_999, rubro_sugerido: "R04" },
    { ...base, id_contrato: "C4", proveedor_nit: "4", valor: 10, rubro_sugerido: "OTRO" },
    { ...base, id_contrato: "C5", proveedor_nit: "5", valor: 10, rubro_sugerido: "R02" },
    { ...base, id_contrato: "C6", proveedor_nit: "6", valor: 120, rubro_sugerido: "R04" },
    { ...base, id_contrato: "C7", proveedor_nit: "7", valor: 1, rubro_sugerido: "R04", nit_entidad: "otra" },
  ];
  const asig = [{ id: "a1", id_secop: "C1", proveedor_nit: "1", rubro: "R04", monto: 100 }, { id: "a5", id_secop: "C5", proveedor_nit: "5", rubro: "R04", monto: 10 },
    { id: "a6", id_secop: "C6", proveedor_nit: "6", rubro: "R04", monto: 100 }];
  const r = conciliar(contratos, asig, { entidades: new Set(["899999"]), rubros: new Set(["R02", "R04"]), disponible: { R04: 1_000 }, sync_tolerancia_valor: 0.01 });
  assert.deepEqual(r.map((x) => [x.id_contrato, x.resultado]), [["C1", "OK"], ["C2", "NO_REGISTRADO"], ["C3", "SOBRECUPO"], ["C4", "FUERA_DE_RUBRO"],
    ["C5", "RUBRO_MAL_ASIGNADO"], ["C6", "DIFERENCIA_VALOR"]]);
  assert.equal(resumen(r).OK, 1);
});

test("sincronización: valor atípico, antecedentes, facturado sin soporte y facturas pendientes", () => {
  const c = { id_contrato: "C1", nit_entidad: "900478966", proveedor_nit: "800", valor: 40_000_000, unspsc: "50202301", objeto: "mercados",
    fecha_firma: "2026-12-01", rubro_sugerido: "ALI", proveedor: "Proveedor X", valor_facturado: 30_000_000 };
  const p = { sync_valor_atipico_factor: 3, n_min_mediana_local: 5 };
  assert.equal(valorAtipico(c, { mediana: 10_000_000, n: 8 }, p)?.valor, 4);
  assert.equal(valorAtipico(c, { mediana: 10_000_000, n: 4 }, p), null, "sin n mínimo no hay referencia");
  assert.equal(valorAtipico(c, { mediana: 20_000_000, n: 8 }, p), null);

  assert.match(antecedentes(c, { estado: "NO_VALIDADO", score: 80, senales: [], registro: "" })!.detalle, /no validado por antecedentes \(score 80\)/);
  assert.match(antecedentes(c, { estado: "VALIDADO", score: 10, senales: [], registro: "INVALIDA" })!.detalle, /registro de la empresa inválido/);
  assert.equal(antecedentes(c, { estado: "VALIDADO_CON_ALERTA", score: 40, senales: [], registro: "" }), null, "con alerta pero sin señales abiertas");
  assert.equal(antecedentes(c, undefined), null);

  const f = facturadoSinSoporte(c, "a1", 10_000_000, 0.01);
  assert.equal(f?.valor, 20_000_000);
  assert.equal(facturadoSinSoporte(c, "a1", 29_800_000, 0.01), null, "dentro de la tolerancia");
  assert.equal(facturadoSinSoporte(c, "", 0, 0.01), null, "sin asignación no hay con qué comparar");

  const fs = facturasPendientes([
    { id: "f1", asignacion_id: "a1", nit: "800", numero: "FE-1", total: 1, estado: "CARGADA", dias: 6 },
    { id: "f2", asignacion_id: "a1", nit: "800", numero: "FE-2", total: 1, estado: "PENDIENTE_SOPORTE", dias: 9 },
    { id: "f3", asignacion_id: "a1", nit: "800", numero: "FE-3", total: 1, estado: "CARGADA", dias: 5 },
    { id: "f4", asignacion_id: "a1", nit: "800", numero: "FE-4", total: 1, estado: "PAGADA", dias: 40 },
  ], 5);
  assert.deepEqual(fs.map((x) => x.id_contrato), ["f1", "f2"]);
  assert.notEqual(huella(c), huella({ ...c, valor_facturado: 31_000_000 }), "un cambio de facturado vuelve a evaluar el contrato");
});

test("sincronización: rubro por UNSPSC u objeto y filtro de las fuentes", () => {
  const rubros = [{ codigo: "R02", nombre: "Alimentación" }, { codigo: "R04", nombre: "Agua y saneamiento (WASH)" }, { codigo: "R07", nombre: "Coordinación" }];
  assert.deepEqual(concepto("50202301", ""), { concepto: "ALIMENTACION", por: "UNSPSC 50" });
  assert.deepEqual(concepto("47101500", "x"), { concepto: "AGUA", por: "UNSPSC 4710" });
  assert.equal(concepto("", "Suministro de carrotanques para La Mojana")?.concepto, "AGUA");
  assert.equal(concepto("", "Compra de llantas"), null);
  assert.equal(rubroDe("ALIMENTACION", rubros), "R02");
  assert.equal(rubroDe("COORDINACION", [{ codigo: "LOG", nombre: "Logistica y transporte" }]), "LOG");
  assert.equal(rubroDe("EDUCACION", rubros), null);

  const w = clausula({ entidades: ["900478966"], municipios: ["MAJAGUAL"], palabras: ["INUNDACI"], desde_firma: "", desde_cambio: "" },
    { nit: "nit_entidad", municipio: "ciudad", objeto: "objeto_del_contrato", urgencia: "justificacion_modalidad_de = 'Urgencia manifiesta'" });
  assert.equal(w, "(nit_entidad in ('900478966') OR upper(ciudad) in ('MAJAGUAL')) AND (justificacion_modalidad_de = 'Urgencia manifiesta' OR " +
    "upper(objeto_del_contrato) like '%INUNDACI%' OR upper(objeto_del_contrato) like '%MAJAGUAL%')");
  assert.equal(clausula({ entidades: [], municipios: [], palabras: ["X"], desde_firma: "", desde_cambio: "" }, { nit: "n", municipio: "m", objeto: "o" }), "false");
  assert.ok(palabrasClave("Inundaciones La Mojana 2026 · respuesta humanitaria").includes("MOJANA"));
  assert.ok(!palabrasClave("Inundaciones La Mojana").includes("LA"));
});

test("proyección de agotamiento: ritmo de los últimos días y fecha estimada", () => {
  const p = proyectar("R04", 70_000_000, [{ monto: 35_000_000, fecha: "2026-12-10" }, { monto: 35_000_000, fecha: "2026-12-08" }, { monto: 999, fecha: "2026-11-01" }], "2026-12-12", 7);
  assert.equal(p.ritmo_diario, 10_000_000);
  assert.equal(p.dias_para_agotar, 7);
  assert.equal(p.fecha_agotamiento, "2026-12-19");
  assert.equal(proyectar("R04", 10, [], "2026-12-12", 7).dias_para_agotar, null);
});

// ── Guion de 45 s ──────────────────────────────────────────────────────────────────────────────────────────
const hecho: Hecho = { origen: "ALERTA_OBJETIVA", rubro: "R04", rubro_nombre: "Agua y saneamiento", regla: "SOBREPRECIO",
  que_detecto: "Una factura cobra la bolsa de agua por encima del precio techo", estado: "pago retenido hasta resolución con dos firmas",
  cifras: [{ valor: "$9.750", etiqueta: "precio facturado", fuente: "libro, evento FACTURA" }, { valor: "$6.500", etiqueta: "precio techo", fuente: "catálogo" }],
  respuesta: { estado: "NO_RESPONDIO", de: "el contratista" }, expediente_url: "/transparencia?e=pnud-r08" };

test("guion 45 s: cinco tramos con los cortes de §25, derecho de respuesta y sin reporte sin verificar", () => {
  const g = guion(hecho);
  assert.ok(g.ok);
  if (g.ok) {
    assert.deepEqual(g.segmentos.map((s) => [s.nombre, s.desde_s, s.hasta_s]),
      [["gancho", 0, 3], ["contexto", 3, 15], ["que_detecto", 15, 30], ["respuesta", 30, 38], ["estado", 38, 45]]);
    assert.match(g.segmentos[3].texto, /no respondió/);
    assert.match(g.segmentos[2].texto, /no una acusación/);
  }
  assert.equal(guion({ ...hecho, origen: "REPORTE_SIN_VERIFICAR" }).ok, false);
  assert.equal(guion({ ...hecho, expediente_url: "" }).ok, false);
});

test("guion 45 s: lenguaje de hechos, sin política y toda cifra con fuente", () => {
  assert.match(revisarEditorial(["El contratista es corrupto"], [])[0], /lenguaje no permitido/);
  assert.match(revisarEditorial(["El candidato del partido"], []).join(), /lenguaje no permitido/);
  assert.match(revisarEditorial(["Costó 123"], [])[0], /número 123/);
  assert.match(revisarEditorial([], [{ valor: "1", etiqueta: "x", fuente: " " }])[0], /no dice su fuente/);
  assert.deepEqual(revisarEditorial(["Rubro R04 a $9.750."], hecho.cifras), []);
  const g = guion({ ...hecho, que_detecto: "El proveedor es un ladrón" });
  assert.equal(g.ok, false);
});

// ── Solicitudes y cotizaciones ─────────────────────────────────────────────────────────────────────────────
test("solicitudes: decide un validador distinto, con justificación y evidencia; solo una APROBADA se asigna", () => {
  const d = { solicitud_id: "s1", solicitante: "contratista1", decisor: "coord1", estado: "PENDIENTE" as const, a: "APROBADA" as const,
    justificacion: "precio dentro de referencia", evidencia: "acta-01.pdf" };
  assert.deepEqual(decidir(d), { ok: true });
  assert.equal((decidir({ ...d, decisor: "contratista1" }) as { regla: string }).regla, "R1");
  assert.equal((decidir({ ...d, justificacion: " " }) as { regla: string }).regla, "JUSTIFICACION");
  assert.equal((decidir({ ...d, evidencia: "" }) as { regla: string }).regla, "EVIDENCIA");
  assert.equal((decidir({ ...d, estado: "APROBADA" }) as { regla: string }).regla, "ESTADO");
  assert.equal(puedeAsignar("APROBADA"), null);
  assert.match(puedeAsignar("BLOQUEADA") ?? "", /solo una APROBADA/);
});

test("cotizaciones: solo validados son elegibles, la más baja elegible se marca y el sobreprecio vs mediana alerta", () => {
  const r = compararCotizaciones([
    { id: "1", proveedor_nit: "a", razon_social: "A", proveedor_estado: "VALIDADO", monto: 100, objeto: "" },
    { id: "2", proveedor_nit: "b", razon_social: "B", proveedor_estado: "NO_VALIDADO", monto: 80, objeto: "" },
    { id: "3", proveedor_nit: "c", razon_social: "C", proveedor_estado: "VALIDADO_CON_ALERTA", monto: 150, objeto: "" },
  ], 1.2);
  assert.deepEqual(r.map((x) => [x.id, x.elegible, x.mas_baja]), [["1", true, true], ["3", true, false], ["2", false, false]]);
  assert.match(r[1].alerta, /50 % sobre la mediana/);
  assert.match(r[1].motivo, /segunda firma/);
});

// ── Roles nuevos ───────────────────────────────────────────────────────────────────────────────────────────
test("roles de ADR 0037: contratista, proveedor y control; doble aprobación de otra entidad", () => {
  for (const r of ["CONTRATISTA", "PROVEEDOR", "CONTROL"]) assert.ok((ROLES as readonly string[]).includes(r));
  assert.equal(ACCION_ROL.solicitar_gasto, "CONTRATISTA");
  assert.equal(ACCION_ROL.postular, "PROVEEDOR");
  assert.ok(!Object.values(ACCION_ROL).includes("CONTROL" as never), "CONTROL no escribe");
  const c = (x: Partial<{ solicitante: string; aprobador: string; entidad_solicitante: string; entidad_aprobador: string }>) =>
    conflictoFunciones({ tipo: "ENTIDAD", solicitante: "coord1", aprobador: "aprob2", entidad_solicitante: "PNUD", entidad_aprobador: "UNGRD", ...x });
  assert.equal(c({}), null);
  assert.match(c({ entidad_aprobador: "PNUD" }) ?? "", /misma entidad/);
  assert.match(c({ aprobador: "coord1" }) ?? "", /propio cambio/);
  assert.match(c({ entidad_aprobador: "" }) ?? "", /sin entidad/);
});

test("la asignación arrastra el contrato SECOP sin cambiar la decisión de cupo", async () => {
  const { evaluar } = await import("../lib/compuerta.ts");
  const prm = { umbral_alerta: 0.8, umbral_critico: 0.95, umbral_bloqueo: 1, aprobaciones_critico: 2, aprobaciones_reserva: 2, aprobaciones_proveedor_alerta: 2,
    aprobaciones_sobregiro: 2, reserva_absorbe_reducciones_primero: 1, monto_max_temprano: 0.1, monto_max_tardio: 0.03, dias_inscripcion_temprana: 30,
    sobreprecio_alerta: 1.2, sobreprecio_bloqueo: 1.5, tolerancia_cantidad: 0, adicion_monto_segunda_firma: 2e8, aprobaciones_adicion: 2,
    dup_tolerancia_total: 0.01, dup_ventana_dias: 7, dup_similitud_items: 0.8, dup_tolerancia_cantidad: 0.01, dup_tolerancia_precio: 0.01,
    fracc_ventana_dias: 7, aprobaciones_fraccionamiento: 2, aprobaciones_resolver_alerta: 2,
    aud_capacidad_multiplo: 10, aud_capacidad_multiplo_grave: 50, aud_puntos_A17: 20, aud_puntos_A27: 40, gate_historial_nivel_min: "ALTO", gate_historial_reglas_firma: "A32", s2_puntos: 20, s4_puntos: 15, s6_puntos: 10, s4_multiplo: 5, s6_concentracion: 0.3, score_alerta_min: 30, score_no_validado_min: 60, rubro_reserva: "" };
  const e = { emergencia_id: "pnud-r08", declaratoria: "2026-11-20", hoy: "2026-12-12", total: 10_000_000_000, pesos: { R04: 1_000_000 },
    pesos_base: { R04: 1_000_000 }, comprometido: {}, sobregiro_aceptado: {}, asignaciones: {}, facturas: {}, actores: {}, aprobadores: [], prm };
  const base = { id: "a1", tipo: "ASIGNACION" as const, rubro: "R04", monto: 18_500_000, usuario: "contratista1", motivo: "agua",
    proveedor: { nit: "900123456", estado: "VALIDADO" as const, fecha_inscripcion: "2026-11-21" } };
  const sin = evaluar(e, base), con = evaluar(e, { ...base, id_secop: "CO1.PCCNTR.1" });
  assert.equal(con.aceptado, sin.aceptado);
  assert.equal(con.eventos[0].id_secop, "CO1.PCCNTR.1");
  assert.equal(evaluar(e, { ...base, monto: 1_500_000_000 }).regla, "MONTO_MAX");
});

test("conflicto de interés: el validador no decide solicitudes de su entidad ni de su proveedor", () => {
  const d = { solicitud_id: "s1", solicitante: "contratista1", decisor: "coord1", estado: "PENDIENTE" as const, a: "APROBADA" as const,
    justificacion: "ok", evidencia: "acta.pdf", entidad_decisor: "PNUD", entidad_solicitante: "OPERADOR_MOJANA" };
  assert.deepEqual(decidir(d), { ok: true });
  assert.match((decidir({ ...d, entidad_solicitante: "PNUD" }) as { motivo: string }).motivo, /conflicto de interés/);
  assert.match((decidir({ ...d, nit_decisor: "900123456", proveedor_nit: "900123456" }) as { motivo: string }).motivo, /vinculado al proveedor/);
});

test("presupuesto: vista previa de traslado y cambio de %, y ningún rubro queda bajo lo comprometido", async () => {
  const { impacto, pedidoDe, motivoComprometido } = await import("../lib/presupuesto.ts");
  const prm = { umbral_alerta: 0.8, umbral_critico: 0.95, umbral_bloqueo: 1, aprobaciones_critico: 2, aprobaciones_reserva: 2, aprobaciones_proveedor_alerta: 2,
    aprobaciones_sobregiro: 2, reserva_absorbe_reducciones_primero: 1, monto_max_temprano: 0.1, monto_max_tardio: 0.03, dias_inscripcion_temprana: 30,
    sobreprecio_alerta: 1.2, sobreprecio_bloqueo: 1.5, tolerancia_cantidad: 0, adicion_monto_segunda_firma: 2e8, aprobaciones_adicion: 2,
    dup_tolerancia_total: 0.01, dup_ventana_dias: 7, dup_similitud_items: 0.8, dup_tolerancia_cantidad: 0.01, dup_tolerancia_precio: 0.01,
    fracc_ventana_dias: 7, aprobaciones_fraccionamiento: 2, aprobaciones_resolver_alerta: 2,
    aud_capacidad_multiplo: 10, aud_capacidad_multiplo_grave: 50, aud_puntos_A17: 20, aud_puntos_A27: 40, gate_historial_nivel_min: "ALTO", gate_historial_reglas_firma: "A32", s2_puntos: 20, s4_puntos: 15, s6_puntos: 10, s4_multiplo: 5, s6_concentracion: 0.3, score_alerta_min: 30, score_no_validado_min: 60, rubro_reserva: "" };
  const e = { emergencia_id: "r08", declaratoria: "2026-11-20", hoy: "2026-12-12", total: 1_000_000_000, pesos: { R04: 600_000, R06: 400_000 },
    pesos_base: { R04: 600_000, R06: 400_000 }, comprometido: { R06: 400_000_000 }, sobregiro_aceptado: {}, asignaciones: {}, facturas: {},
    actores: { a: { id: "a", estado: "VERIFICADO" as const, compromiso_monto: 2e9, aportado: 1e9 } }, aprobadores: ["aprob2"], prm };
  const base = { id: "x", usuario: "coord1", motivo: "m", aprobaciones: ["aprob2"] };
  const t = pedidoDe(e, { tipo: "TRASLADO", monto: 100_000_000, de: "R04", a: "R06" }, base);
  assert.ok(!("error" in t));
  const i = impacto(e, t as never);
  assert.equal(i.decision.aceptado, true);
  assert.deepEqual(i.filas.map((f) => [f.rubro, f.tope_antes, f.tope_despues]), [["R04", 600_000_000, 500_000_000], ["R06", 400_000_000, 500_000_000]]);
  const malo = impacto(e, pedidoDe(e, { tipo: "PORCENTAJE", rubro: "R06", pct: 30, contrapartida: "R04" }, base) as never);
  assert.equal(malo.decision.aceptado, false, "la compuerta rechaza dejar R06 sobregirado sin marcarlo");
  const rec = impacto(e, pedidoDe(e, { tipo: "REDUCCION", monto: 200_000_000, actor_id: "a" }, base) as never);
  assert.equal(rec.decision.aceptado, true);
  assert.deepEqual(rec.bajo_comprometido, ["R06"]);
  assert.match(motivoComprometido(rec), /R06 quedaría con tope .* < comprometido/);
  assert.equal(impacto(e, pedidoDe(e, { tipo: "ADICION", monto: 100_000_000, actor_id: "a" }, base) as never).total_despues, 1_100_000_000);
});

test("compra similar sin UNSPSC ni ítems (proyectos): el puntaje se reparte entre los criterios presentes", () => {
  const a = { id: "PRY-1", entidad: "e", municipio_dane: "70001", unspsc: "", objeto: "Reconstrucción del acueducto veredal de San Marcos", items: [], monto: 100, fecha: "2026-12-01", proveedor_nit: "1" };
  const b = { ...a, id: "PRY-2", proveedor_nit: "2", fecha: "2026-12-05" };
  const r = puntaje(b, a, PRM);
  assert.equal(r.puntaje, 100);
  assert.doesNotMatch(r.explicacion, /UNSPSC|ítems/);
  const secop = { ...a, id: "CO1.PCCNTR.1", municipio_dane: "", fuente: "SECOP" as const };
  assert.equal(comprasSimilares(b, [secop], PRM)[0].compra.id, "CO1.PCCNTR.1");
});

test("agotamiento: avisa cuando al ritmo actual el rubro se agota dentro del umbral", () => {
  const p = proyectar("R01", 100_000_000, [{ monto: 70_000_000, fecha: "2026-12-10" }], "2026-12-12", 7);
  assert.equal(Math.ceil(p.dias_para_agotar!), 10);
  assert.ok(agotaPronto(p, 15));
  assert.ok(!agotaPronto(p, 7));
  assert.ok(!agotaPronto(proyectar("R01", 100, [], "2026-12-12", 7), 15));
});
