// Píldoras desde SECOP II (ADR 0009): de una señal C1–C5 sobre un contrato real a Datos y EntradaClaude, sin entidad ni
// proveedor para Claude, sin acusaciones, y generar() por la emergencia de observación con una fuente falsa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { datosDePanorama, datosDeSecop, lugarDe, nombrePropio, objetoLimpio, type AlertaSecop } from "../lib/pildoras/secop.ts";
import { numerosDe } from "../lib/pildoras/hechos.ts";
import { verificarTexto, type TextoClaude } from "../lib/pildoras/verificar.ts";
import { guionNarrado } from "../lib/pildoras/guion.ts";
import { htmlPapel } from "../lib/pildoras/plantilla-papel.ts";
import { generar, type Fuente } from "../lib/pildoras/generar.ts";
import type { Fila } from "../lib/pildoras/almacen.ts";

const alerta = (o: Partial<AlertaSecop> = {}, k: Partial<AlertaSecop["contrato"]> = {}): AlertaSecop => ({
  alerta_id: "C4:CO1.PCCNTR.999", regla: "C4", valor: 7.34, umbral: 5, abierta_ts: "2026-12-10 14:00:00.000",
  contrato: {
    id_contrato: "CO1.PCCNTR.999", entidad: "MUNICIPIO DE EJEMPLO (SINTETICO)", departamento: "Putumayo", ciudad: "MOCOA",
    fecha_firma: "2026-11-28 10:00:00.000", valor: 1_250_000_000, valor_facturado: 0, valor_pagado: 0, rubro: "ALB",
    objeto: "SUMINISTRO DE 1.200 CARPAS Y KITS DE ALBERGUE TEMPORAL PARA FAMILIAS DAMNIFICADAS POR $1.250.000.000",
    url: "https://community.secop.gov.co/x", persona_natural: false, proveedor: "Carpas del Sur SAS", ...k,
  },
  ...o,
});
const texto: TextoClaude = {
  titular: "Un contrato de carpas en Mocoa llama la atención",
  frase: "Es mucho más grande que los de su tipo. No es una prueba: es una razón para mirar el expediente.",
  regla_en_claro: "Un contrato mucho más grande que los de su tipo se revisa.",
  hooks: ["{CIFRA} en carpas para Mocoa, en un solo contrato", "¿Por qué este contrato es tan grande?"],
};

test("lugar y nombres: SECOP viene en mayúsculas y con «No Definido»", () => {
  assert.equal(nombrePropio("SAN ANDRÉS DE TUMACO"), "San Andrés de Tumaco");
  assert.equal(lugarDe("MOCOA", "Putumayo"), "Mocoa, Putumayo");
  assert.equal(lugarDe("No Definido", "Huila"), "Huila");
  assert.equal(lugarDe("Bogotá", "Distrito Capital de Bogotá"), "Bogotá, Distrito Capital de Bogotá");
  assert.equal(lugarDe("Barranquilla", "Barranquilla"), "Barranquilla");
  assert.equal(lugarDe("", ""), "Colombia");
});

test("objeto para Claude: sin cifras ni símbolos, cortado en palabra", () => {
  const o = objetoLimpio("SUMINISTRO DE 1.200 CARPAS POR $1.250.000.000 (DECRETO N° 0368-2020)", 40);
  assert.ok(!/\d|\$/.test(o), o);
  assert.ok(o.length <= 40 && o.startsWith("suministro de"));
});

test("señal C4: cifra = valor del contrato, línea propia, filas del contrato, nota de cautela", () => {
  const { datos, entrada, prohibidos } = datosDeSecop(alerta());
  assert.equal(datos.tipo, "SECOP");
  assert.equal(datos.emergencia_id, "observacion");
  assert.equal(datos.cifra, "$1.250.000.000");
  assert.deepEqual(datos.lineas, [{ texto: "Veces el valor típico de su categoría", cifra: "7,3" }]);
  assert.deepEqual(datos.filas?.map(([k]) => k), ["Señal", "Entidad", "Lugar", "Firmado", "Contrato"]);
  assert.equal(datos.filas?.[1][1], "Municipio de Ejemplo (sintetico)");
  assert.match(datos.nota ?? "", /no es una prueba/);
  // Claude: lugar y objeto sin cifras; nunca entidad, proveedor ni montos.
  assert.equal(entrada.lugar, "Mocoa, Putumayo");
  assert.equal(entrada.cifra_es, "monto");
  const vista = JSON.stringify(entrada);
  assert.ok(!/\d/.test(vista), vista);
  assert.ok(!/municipio de ejemplo|carpas del sur/i.test(vista));
  assert.deepEqual(prohibidos, [{ nit: "", razon_social: "Carpas del Sur SAS" }]);
});

test("señal C5: la cifra es el exceso; persona natural: sin objeto ni proveedor", () => {
  const { datos, entrada, prohibidos } = datosDeSecop(alerta({ regla: "C5", valor: 30_000_000 },
    { valor: 100_000_000, valor_facturado: 130_000_000, valor_pagado: 120_000_000, persona_natural: true, proveedor: "" }));
  assert.equal(datos.cifra, "$30.000.000");
  assert.deepEqual(datos.lineas, [{ texto: "Valor del contrato", cifra: "$100.000.000" }]);
  assert.equal(entrada.objeto, undefined);
  assert.deepEqual(prohibidos, []);
  assert.throws(() => datosDeSecop(alerta({ regla: "S3" })), /no genera píldora/);
  assert.throws(() => datosDeSecop(alerta({}, { valor: 0 })), /valor 0 en la base/);
  assert.throws(() => datosDeSecop(alerta({ regla: "C5" }, { valor: 0, valor_facturado: 5e9 })), /no confiable/);
});

test("verificador: el proveedor del contrato y las acusaciones no pasan; el texto prudente sí", () => {
  const { datos, prohibidos } = datosDeSecop(alerta());
  const p = { numeros: numerosDe(datos), proveedores: prohibidos };
  assert.deepEqual(verificarTexto(texto, p), []);
  assert.ok(verificarTexto({ ...texto, titular: "Carpas del Sur se quedó con el contrato" }, p).some((x) => /proveedor/.test(x)));
  for (const mala of ["Posible fraude en Mocoa", "Huele a corrupción", "Un sobrecosto en carpas", "Otra irregularidad en SECOP", "¿Se robaron la plata?"])
    assert.ok(verificarTexto({ ...texto, titular: mala }, p).some((x) => /acusa/.test(x)), mala);
});

test("voz y plantilla: guion sin dígitos; tiquete y nota del código; ficha «La señal»", () => {
  const { datos } = datosDeSecop(alerta());
  const g = guionNarrado(datos, texto);
  assert.match(g, /mil doscientos cincuenta millones de pesos en un contrato muy por encima/i);
  assert.match(g, /SECOP dos/, "la voz dice de dónde sale el dato");
  const html = htmlPapel(datos, texto);
  assert.match(html, /Lupa a SECOP/);
  assert.match(html, /<p class="quien">Mocoa, Putumayo · Municipio de Ejemplo/, "quién y dónde, arriba del hook");
  assert.match(html, /<dt>Contrato<\/dt>/, "el número del contrato, para comprobarlo");
  assert.match(html, /<h3>La señal<span>Monto fuera de lo común<\/span>/);
  assert.match(html, /<p class="nota">Una señal no es una prueba/);
  assert.match(html, /Fuente: SECOP II, datos abiertos/);
});

test("panorama: total, en qué se contrató y cuántas entidades; sin contratos no hay píldora", () => {
  const pan = { hasta: "2026-12-12", dias: 30, contratos: 313, total: 201_493_825_461, entidades: 56, departamentos: 20,
    por_rubro: [{ rubro: "OTRO", valor: 120e9, n: 90 }, { rubro: "SAL", valor: 50e9, n: 100 }, { rubro: "ALB", valor: 20e9, n: 40 }, { rubro: "AGUA", valor: 1e9, n: 3 }] };
  const { datos, entrada } = datosDePanorama(pan);
  assert.equal(datos.cifra, "$201.493.825.461");
  assert.equal(datos.etiqueta_cifra, "en contratos de urgencia firmados en los últimos treinta días");
  assert.deepEqual(datos.lineas.map((l) => l.texto), ["Contratos firmados", "Otros (gestión, servicios…)", "Salud", "Albergue"]);
  assert.deepEqual(entrada.rubros_del_periodo, ["otros gastos", "salud", "albergue"]);
  assert.ok(!/\d/.test(JSON.stringify(entrada)));
  assert.throws(() => datosDePanorama({ ...pan, contratos: 0, total: 0 }), /no hay panorama/);
});

test("generar: por la emergencia de observación lee la señal, guarda el borrador y no consulta proveedores del libro", async () => {
  const filas: Fila[] = [], renders: string[] = [];
  let pidioProveedores = false;
  const fuente: Fuente = {
    evento: async () => undefined, rechazosConRegla: async () => 0, disponibleDespues: async () => 0,
    dia: async () => ({ asignado: 0, asignaciones: 0, detenidos: [] }), existente: async () => undefined,
    proveedores: async () => { pidioProveedores = true; return []; },
    secop: async (id) => (id === "C4:CO1.PCCNTR.999" ? alerta() : undefined),
    panorama: async () => { throw new Error("no se usa"); },
  };
  const deps = { fuente, redactor: { modelo: "falso", redactar: async () => texto }, nuevoId: () => "pid-s",
    insertar: async (f: Fila) => { filas.push(f); }, renderizar: async (html: string, id: string) => { renders.push(html); return `/pildoras/${id}.mp4`; } };
  const r = await generar({ emergencia_id: "observacion", evento_id: "C4:CO1.PCCNTR.999", generada_por: "sistema" }, deps);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(filas[0].evento_id, "C4:CO1.PCCNTR.999");
  assert.equal(JSON.parse(filas[0].datos).hook, "$1.250 millones en carpas para Mocoa, en un solo contrato");
  assert.ok(!pidioProveedores);
  const no = await generar({ emergencia_id: "observacion", evento_id: "C9:x", generada_por: "sistema" }, deps);
  assert.ok(!no.ok && /no existe o ya no está abierta/.test(no.motivo));
  const mal = await generar({ emergencia_id: "observacion", evento_id: "C4:CO1.PCCNTR.999", generada_por: "sistema" },
    { ...deps, nuevoId: () => "pid-m", redactor: { modelo: "falso", redactar: async () => ({ ...texto, titular: "Fraude con carpas en Mocoa" }) } });
  assert.ok(!mal.ok && /acusa/.test(mal.motivo));
});
