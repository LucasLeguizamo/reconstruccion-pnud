// Protección contra reportes malintencionados y PQRS (PARAMETROS §25): funciones puras.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  codigoPqrs, codigoPqrsValido, confirmarGrave, cruzarIdentidad, debeSuspender, detectarCampanas, distanciaKm, eventosDistintos, marcasArchivo,
  radicadoPqrs, redDe, reputacion, revisarLugarYFecha, validarPqrs, venceHabil,
} from "../lib/ciudadano.ts";

const VIGENTE = { found: true, status: "VIGENTE" };
const OFICIAL = { found: true, full_name: "MARÍA JOSÉ PÉREZ GÓMEZ" };

test("identidad: cédula vigente y nombre contenido en el oficial", () => {
  assert.equal(cruzarIdentidad("María José", "Pérez Gómez", { registraduria: VIGENTE, procuraduria: OFICIAL }).ok, true);
  assert.equal(cruzarIdentidad("maria", "perez", { registraduria: VIGENTE, procuraduria: OFICIAL }).ok, true);
});

test("identidad: rechaza nombre ajeno, palabras de más, cédula cancelada o fuente caída", () => {
  assert.match(cruzarIdentidad("Juan", "Pérez", { registraduria: VIGENTE, procuraduria: OFICIAL }).motivo, /no coincide/);
  assert.match(cruzarIdentidad("María Fernanda", "Pérez", { registraduria: VIGENTE, procuraduria: OFICIAL }).motivo, /no coincide/);
  assert.match(cruzarIdentidad("María", "Pérez Rojas", { registraduria: VIGENTE, procuraduria: OFICIAL }).motivo, /no coincide/);
  assert.match(cruzarIdentidad("María", "Pérez", { registraduria: { found: true, status: "CANCELADA POR MUERTE" }, procuraduria: OFICIAL }).motivo, /CANCELADA/);
  assert.match(cruzarIdentidad("María", "Pérez", { registraduria: { found: false, status: null }, procuraduria: OFICIAL }).motivo, /no aparece/);
  assert.equal(cruzarIdentidad("María", "Pérez", { registraduria: null, procuraduria: OFICIAL }).ok, false);
  assert.equal(cruzarIdentidad("María", "Pérez", { registraduria: VIGENTE, procuraduria: null }).ok, false);
});

test("red: mismo /24 da la misma huella y no guarda la IP", () => {
  assert.equal(redDe("190.24.5.10", "s"), redDe("190.24.5.200", "s"));
  assert.notEqual(redDe("190.24.5.10", "s"), redDe("190.24.6.10", "s"));
  assert.ok(!redDe("190.24.5.10", "s").includes("190"));
});

test("evidencia: huellas de editor y de IA en el archivo", () => {
  const b = (t: string) => new TextEncoder().encode(`JFIF....${t}....`);
  assert.deepEqual(marcasArchivo(b("Canon EOS")), []);
  assert.match(marcasArchivo(b("Adobe Photoshop 25.0"))[0], /editor/);
  assert.match(marcasArchivo(b("http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"))[0], /IA/);
});

test("evidencia: lugar y fecha contra el proyecto", () => {
  const majagual = { lat: 8.54, lon: -74.63, nombre: "Majagual" };
  assert.ok(Math.abs(distanciaKm({ lat: 4.711, lon: -74.072 }, { lat: 6.244, lon: -75.581 }) - 240) < 5);
  const cerca = revisarLugarYFecha({ exif: { fecha: "2026-12-10T10:00:00Z", lat: 8.55, lon: -74.62 }, geo: null, lugar: majagual,
    inicio: "2026-12-01T00:00:00Z", distancia_max_km: 25 });
  assert.deepEqual(cerca.marcas, []);
  assert.ok(cerca.distancia_km !== null && cerca.distancia_km < 2);
  const lejos = revisarLugarYFecha({ exif: { fecha: "2026-11-01T10:00:00Z", lat: 4.711, lon: -74.072 }, geo: null, lugar: majagual,
    inicio: "2026-12-01T00:00:00Z", distancia_max_km: 25 });
  assert.equal(lejos.marcas.length, 2);
  assert.match(lejos.marcas[0], /km de Majagual/);
  assert.match(lejos.marcas[1], /anterior al inicio/);
  assert.match(revisarLugarYFecha({ exif: null, geo: null, lugar: majagual, inicio: null, distancia_max_km: 25 }).marcas[0], /sin ubicación/);
  assert.equal(revisarLugarYFecha({ exif: null, geo: { lat: 8.54, lon: -74.63 }, lugar: majagual, inicio: null, distancia_max_km: 25 }).distancia_km, 0);
});

test("campañas: el mismo dispositivo o la misma red cuentan como un solo evento", () => {
  assert.equal(eventosDistintos([{ id: "a", dispositivo: "d1", red: "r1" }, { id: "b", dispositivo: "d1", red: "r2" }, { id: "c", dispositivo: "d2", red: "r2" },
    { id: "d", dispositivo: "d3", red: "r3" }]), 2);
  const ahora = Date.parse("2026-12-13T12:00:00Z");
  const rs = ["a", "b", "c"].map((id, i) => ({ id, objetivo: "P1", ts: "2026-12-13T11:00:00Z", cuenta_creada: "2025-01-01T00:00:00Z",
    texto: `texto distinto número ${i} sobre otra cosa ${id.repeat(i + 1)}`, dispositivo: "mismo", red: `r${i}` }));
  const c = detectarCampanas(rs, { reporte_campana_ventana_horas: 24, reporte_campana_min_reportes: 3, reporte_campana_cuentas_nuevas_dias: 7,
    reporte_campana_similitud_texto: 0.95 }, ahora);
  assert.equal(c.length, 1);
  assert.equal(c[0].eventos, 1);
});

test("hallazgo grave: dos validadores distintos o reportes independientes", () => {
  const prm = { hallazgo_grave_confirmaciones: 2, hallazgo_grave_reportes_independientes: 3 };
  assert.equal(confirmarGrave({ confirmaciones: [], usuario: "v1", independientes: 0, prm }).listo, false);
  assert.equal(confirmarGrave({ confirmaciones: ["v1"], usuario: "v1", independientes: 0, prm }).listo, false);
  assert.equal(confirmarGrave({ confirmaciones: ["v1"], usuario: "v2", independientes: 0, prm }).listo, true);
  assert.equal(confirmarGrave({ confirmaciones: [], usuario: "v1", independientes: 3, prm }).listo, true);
});

test("reputación y suspensión por reporte falso", () => {
  assert.equal(reputacion({ confirmados: 0, descartados: 0, falsos: 0 }).nivel, "NUEVO");
  assert.equal(reputacion({ confirmados: 3, descartados: 1, falsos: 0 }).nivel, "CONFIABLE");
  assert.equal(reputacion({ confirmados: 5, descartados: 0, falsos: 1 }).nivel, "DUDOSO");
  assert.equal(debeSuspender(1, 1), true);
  assert.equal(debeSuspender(0, 1), false);
});

test("PQRS: validación, radicado, plazo hábil y código de consulta", () => {
  const base = { tipo: "QUEJA", entidad: "UNGRD", asunto: "Obra parada", descripcion: "La obra lleva tres semanas sin trabajadores.", anonima: false,
    correo: "", celular: "3105551234", entidades: ["PNUD", "UNGRD"] };
  assert.deepEqual(validarPqrs(base), []);
  assert.ok(validarPqrs({ ...base, celular: "" }).some((e) => /correo o un celular/.test(e)));
  assert.deepEqual(validarPqrs({ ...base, celular: "", anonima: true }), []);
  assert.ok(validarPqrs({ ...base, entidad: "OTRA" }).length > 0);
  assert.match(radicadoPqrs("x", "2026-12-13 10:00:00"), /^PQRS-20261213-[0-9A-F]{6}$/);
  assert.equal(venceHabil("2026-12-11", 1), "2026-12-14"); // viernes → lunes
  assert.equal(venceHabil("2026-12-13", 15), "2027-01-01");
  const c = codigoPqrs("id-1", "s");
  assert.equal(codigoPqrsValido("id-1", c.toLowerCase(), "s"), true);
  assert.equal(codigoPqrsValido("id-2", c, "s"), false);
  assert.equal(codigoPqrsValido("id-1", "", "s"), false);
});
