import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aQuien, comoSeEligio, enlace, filtros, legible, LOCALIDADES, nombre, palabras, plata, TEMAS } from "../lib/bogota.ts";

test("plata: la unidad correcta en español (billón = 10^12), también en los bordes del redondeo", () => {
  assert.equal(plata(850_000), "$850.000");
  assert.equal(plata(1_000_000), "$1 millón");
  assert.equal(plata(17_453_492), "$17,5 millones");
  assert.equal(plata(999_960_000), "$1 mil millones");
  assert.equal(plata(45_000_000_000), "$45 mil millones");
  assert.equal(plata(999_960_000_000), "$1 billón");
  assert.equal(plata(2_021_744_048_839), "$2 billones");
  assert.equal(plata(0), "$0");
});

test("legible y nombre: quitan el grito de SECOP sin cambiar palabras", () => {
  assert.equal(legible("PRESTAR SERVICIOS; EN BOGOTÁ  D.C."), "Prestar servicios, en Bogotá D.C.");
  assert.equal(legible("Operación del TransMiCable; fase 2"), "Operación del TransMiCable, fase 2");
  assert.equal(nombre("ALCALDIA LOCAL DE SUBA"), "Alcaldia Local de Suba");
  assert.equal(nombre("ENEL COLOMBIA S.A E.S.P"), "Enel Colombia S.A E.S.P");
  assert.equal(nombre("UNIDAD DE SERVICIOS PÚBLICOS."), "Unidad de Servicios Públicos");
  assert.equal(nombre("SECRETARIA DISTRITAL DEL HABITAT-"), "Secretaria Distrital del Habitat");
  assert.equal(nombre("Jardín Botánico"), "Jardín Botánico");
});

test("comoSeEligio cubre las modalidades que publica SECOP", () => {
  const casos: [string, string][] = [["Licitación pública Obra Publica", "Concurso abierto"], ["Seleccion Abreviada Menor Cuantia Sin Manifestacion Interes", "Concurso corto"],
    ["Selección abreviada subasta inversa", "Concurso corto"], ["Concurso de méritos abierto", "Concurso por experiencia"], ["Mínima cuantía", "Compra pequeña"],
    ["Contratación Directa (con ofertas)", "Sin concurso"], ["Contratación régimen especial", "Reglas propias"], ["No Definido", "No informado"]];
  for (const [m, c] of casos) assert.equal(comoSeEligio(m).corto, c, m);
});

test("aQuien nunca muestra el nombre de una persona (Ley 1581)", () => {
  for (const tipo_de_contrato of ["Prestación de servicios", "Otro"])
    assert.doesNotMatch(aQuien({ persona_natural: 1, tipo_de_contrato, proveedor: "FULANA PEREZ" }), /fulana/i);
  assert.equal(aQuien({ persona_natural: 0, tipo_de_contrato: "Obra", proveedor: "CONSORCIO VIAL" }), "Consorcio Vial");
});

test("filtros: la URL no confiable cae a los valores por defecto; enlace es su inverso", () => {
  assert.deepEqual(filtros({ dias: "9999", tema: "x' OR 1", localidad: ["Suba", "Bosa"], orden: "z", pagina: "-3" }),
    { q: "", localidad: "Suba", tema: "", dias: 30, orden: "recientes", pagina: 1 });
  const f = filtros({ q: "parque", tema: "Salud", dias: "90", orden: "valor", pagina: "2" });
  assert.deepEqual(filtros(Object.fromEntries(new URL(enlace(f, { pagina: 2 }), "http://x").searchParams)), f);
  assert.equal(filtros({ pagina: "1e99" }).pagina, 500);
  assert.deepEqual(palabras("  Vías de BOGOTÁ "), ["vias", "de", "bogota"]);
});

test("los temas y localidades de la página son los de v_contratos_bogota", () => {
  const sql = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8").split("VIEW v_contratos_bogota")[1];
  for (const t of [...TEMAS, ...LOCALIDADES]) assert.ok(sql.includes(`'${t}'`), t);
});
