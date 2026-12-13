// Píldoras: verificación de cifras y de nombres, transición de estados, permisos COMUNICACIONES, generación con
// redactor y renderizador falsos (sin red ni credenciales) y PII ausente en /api/v1/pildoras. Correr: pnpm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { ACCION_ROL, ROLES, conflictoFunciones, tieneRol } from "../lib/permisos.ts";
import { datosDeEvento, datosDeResumen, numerosDe, type EventoPublico } from "../lib/pildoras/hechos.ts";
import { verificarTexto, nucleoRazonSocial, type TextoClaude } from "../lib/pildoras/verificar.ts";
import { transicion } from "../lib/pildoras/estados.ts";
import { redactorClaude, SinCredencial, type Redactor } from "../lib/pildoras/claude.ts";
import { generar, type Fuente } from "../lib/pildoras/generar.ts";
import { htmlPildora } from "../lib/pildoras/plantilla.ts";
import type { Fila } from "../lib/pildoras/almacen.ts";
import { PII_PROHIBIDA, SALIDA, proyectar } from "../lib/publico/redaccion.ts";

const PROV = [
  { nit: "900100003", razon_social: "Importadora Rapida SAS (sintetica)" },
  { nit: "900100001", razon_social: "Carpas del Pacífico S.A.S." },
];
const RECHAZO: EventoPublico = { id: "ev-1", ts: "2026-08-12 15:30:00.000", tipo: "RECHAZO", rubro: "AGUA", monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION" };
const limpio: TextoClaude = {
  titular: "Se detuvo una compra sin cupo",
  frase: "Este dinero no salió porque el rubro ya había llegado a su límite.",
  regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
};

// ── Verificación de cifras ───────────────────────────────────────────────────────────────────────────────
test("cifras: un texto sin números pasa", () => {
  const { datos } = datosDeEvento("e", RECHAZO);
  assert.deepEqual(verificarTexto(limpio, { numeros: numerosDe(datos), proveedores: PROV }), []);
});

test("cifras: un número que no está en los datos se rechaza; uno que sí está, pasa", () => {
  const { datos } = datosDeEvento("e", RECHAZO); // cifra $30.000.000
  const inventado = verificarTexto({ ...limpio, frase: "Se frenaron 45.000.000 de pesos." }, { numeros: numerosDe(datos), proveedores: [] });
  assert.ok(inventado.some((p) => /cifra que no está en los datos/.test(p)), inventado.join(" | "));
  assert.ok(!inventado.join(" ").includes("45"), "el motivo no repite la cifra (podría ser un NIT)");
  const repetido = verificarTexto({ ...limpio, titular: "Se detuvieron 30.000.000" }, { numeros: numerosDe(datos), proveedores: [] });
  assert.ok(!repetido.some((p) => /no está en los datos/.test(p)), "la cifra del evento sí está en los datos");
});

test("cifras: montos en palabras, símbolos y números con letras se rechazan siempre", () => {
  for (const frase of ["Treinta millones no salieron.", "Se ahorró el 15% del rubro.", "Se detuvieron dos facturas.", "Cuesta $ demasiado."]) {
    const p = verificarTexto({ ...limpio, frase }, { numeros: [], proveedores: [] });
    assert.ok(p.length > 0, `debió rechazar: ${frase}`);
  }
  // «una» es artículo, no cifra.
  assert.deepEqual(verificarTexto({ ...limpio, titular: "Una factura repetida fue detenida" }, { numeros: [], proveedores: [] }), []);
});

test("cifras: texto vacío o demasiado largo se rechaza", () => {
  assert.ok(verificarTexto({ ...limpio, titular: "" }, { numeros: [], proveedores: [] }).some((p) => /vacío/.test(p)));
  assert.ok(verificarTexto({ ...limpio, frase: "a ".repeat(200) }, { numeros: [], proveedores: [] }).some((p) => /máximo/.test(p)));
});

// ── Verificación de no-nombres ───────────────────────────────────────────────────────────────────────────
test("nombres: la razón social (con o sin sufijo y tildes) se rechaza", () => {
  assert.equal(nucleoRazonSocial("Importadora Rapida SAS (sintetica)"), "importadora rapida");
  for (const titular of ["Importadora Rápida cobró dos veces", "Carpas del Pacifico intentó cobrar"]) {
    const p = verificarTexto({ ...limpio, titular }, { numeros: [], proveedores: PROV });
    assert.ok(p.some((x) => /nombra a un proveedor/.test(x)), `${titular}: ${p.join(" | ")}`);
  }
});

test("nombres: el NIT y los rastros de empresa (SAS, Ltda., NIT) se rechazan", () => {
  const nit = verificarTexto({ ...limpio, frase: "El proveedor 900100003 fue detenido." }, { numeros: [], proveedores: PROV });
  assert.ok(nit.some((x) => /NIT de un proveedor/.test(x)));
  for (const frase of ["Una empresa SAS fue detenida.", "Un proveedor Ltda. cobró de más.", "El NIT no estaba validado.", "Una S.A. cobró."])
    assert.ok(verificarTexto({ ...limpio, frase }, { numeros: [], proveedores: [] }).some((x) => /empresa/.test(x)), frase);
});

test("lo que ve Claude no tiene cifras, NIT, usuario ni motivo", () => {
  const ev = { ...RECHAZO, proveedor_nit: "900100003", usuario: "coord1", motivo: "Importadora Rapida pidió 30.000.000" } as EventoPublico;
  const { entrada } = datosDeEvento("sismo", ev);
  const json = JSON.stringify(entrada);
  assert.doesNotMatch(json, /\d/, "la entrada a Claude no lleva dígitos");
  assert.doesNotMatch(json, /coord1|Importadora|motivo/i);
  const r = datosDeResumen("sismo", "2026-08-12", { asignado: 5_000_000, asignaciones: 2, detenidos: [{ regla: "D1", n: 2 }] });
  assert.doesNotMatch(JSON.stringify(r.entrada), /\d/);
  assert.equal(r.datos.cifra, "2");
});

test("la plantilla pinta las cifras de los datos y escapa el texto", () => {
  const { datos } = datosDeEvento("sismo", RECHAZO);
  const html = htmlPildora(datos, { ...limpio, titular: "<script>x</script>" });
  assert.match(html, /\$30\.000\.000/);
  assert.match(html, /Datos del libro · \/api\/v1/);
  assert.doesNotMatch(html, /<script>x<\/script>/);
  assert.match(html, /data-duration="8"/);
});

// ── Transición de estados ────────────────────────────────────────────────────────────────────────────────
test("estados: BORRADOR → APROBADA | RECHAZADA, nunca desde otro estado", () => {
  const b = { id: "p1", estado: "BORRADOR" as const, generada_por: "coord1" };
  assert.equal(transicion(b, "APROBADA", "comunica1", ""), null);
  assert.equal(transicion(b, "RECHAZADA", "comunica1", "el titular confunde"), null);
  assert.equal(transicion({ ...b, estado: "APROBADA" }, "RECHAZADA", "comunica1", "x")?.regla, "ESTADO");
  assert.equal(transicion({ ...b, estado: "RECHAZADA" }, "APROBADA", "comunica1", "")?.regla, "ESTADO");
});

test("estados: rechazar exige motivo; quien generó no decide (R1)", () => {
  const b = { id: "p1", estado: "BORRADOR" as const, generada_por: "comunica1" };
  assert.equal(transicion({ ...b, generada_por: "coord1" }, "RECHAZADA", "comunica1", "  ")?.regla, "MOTIVO");
  const r1 = transicion(b, "APROBADA", "comunica1", "");
  assert.equal(r1?.regla, "R1");
  assert.match(r1!.motivo, /comunica1 generó la píldora p1/);
});

// ── Permisos COMUNICACIONES ──────────────────────────────────────────────────────────────────────────────
test("permisos: COMUNICACIONES existe y es el único que aprueba píldoras", () => {
  assert.ok((ROLES as readonly string[]).includes("COMUNICACIONES"));
  assert.equal(ACCION_ROL.aprobar_pildora, "COMUNICACIONES");
  assert.ok(tieneRol([{ rol: "COMUNICACIONES", emergencia_id: "*" }], ACCION_ROL.aprobar_pildora, "sismo-demo"));
  assert.ok(!tieneRol([{ rol: "SUPERVISOR", emergencia_id: "*" }, { rol: "APROBADOR", emergencia_id: "*" }], ACCION_ROL.aprobar_pildora, "sismo-demo"));
  assert.ok(!(Object.entries(ACCION_ROL).some(([a, r]) => r === "COMUNICACIONES" && a !== "aprobar_pildora")), "COMUNICACIONES no mueve plata");
  assert.match(conflictoFunciones({ tipo: "PILDORA", pildora_id: "p", generador: "comunica1", aprobador: "comunica1" }) ?? "", /no puede aprobarla/);
  assert.equal(conflictoFunciones({ tipo: "PILDORA", pildora_id: "p", generador: "sistema", aprobador: "comunica1" }), null);
});

// ── Generación con dependencias falsas ───────────────────────────────────────────────────────────────────
function falsos(texto: TextoClaude) {
  const filas: Fila[] = [];
  const renders: string[] = [];
  const entradas: unknown[] = [];
  const fuente: Fuente = {
    evento: async (_e, id) => (id === RECHAZO.id ? RECHAZO : undefined),
    rechazosConRegla: async () => 3,
    disponibleDespues: async () => 0,
    dia: async () => ({ asignado: 0, asignaciones: 0, detenidos: [] }),
    proveedores: async () => PROV,
    existente: async () => undefined,
  };
  const redactor: Redactor = { modelo: "falso", redactar: async (e) => { entradas.push(e); return texto; } };
  return {
    filas, renders, entradas,
    deps: { fuente, redactor, nuevoId: () => "pid-1", insertar: async (f: Fila) => { filas.push(f); },
      renderizar: async (html: string, id: string) => { renders.push(html); return `/pildoras/${id}.mp4`; } },
  };
}

test("generar: texto limpio → MP4 renderizado y BORRADOR con datos, modelo y evento de origen", async () => {
  const f = falsos(limpio);
  const r = await generar({ emergencia_id: "sismo", evento_id: "ev-1", generada_por: "coord1" }, f.deps);
  assert.deepEqual(r, { ok: true, id: "pid-1", estado: "BORRADOR", mp4: "/pildoras/pid-1.mp4" });
  assert.equal(f.renders.length, 1);
  assert.equal(f.filas.length, 1);
  const fila = f.filas[0];
  assert.equal(fila.estado, "BORRADOR");
  assert.equal(fila.evento_id, "ev-1");
  assert.equal(fila.generada_por, "coord1");
  assert.equal(fila.modelo, "falso");
  assert.equal(JSON.parse(fila.datos).cifra, "$30.000.000");
});

test("generar: si Claude escribe una cifra o un nombre, no hay MP4 y queda RECHAZADA por el verificador", async () => {
  const f = falsos({ ...limpio, titular: "Importadora Rapida pidió 45 millones" });
  const r = await generar({ emergencia_id: "sismo", evento_id: "ev-1", generada_por: "coord1" }, f.deps);
  assert.equal(r.ok, false);
  assert.equal(f.renders.length, 0, "no se renderiza");
  assert.deepEqual(f.filas.map((x) => [x.estado, x.usuario]), [["BORRADOR", "coord1"], ["RECHAZADA", "verificador"]]);
  assert.match(f.filas[1].motivo, /no está en los datos/);
  assert.match(f.filas[1].motivo, /nombra a un proveedor/);
});

test("generar: evento inexistente o que no es un hecho de píldora no llama a Claude", async () => {
  const f = falsos(limpio);
  assert.equal((await generar({ emergencia_id: "sismo", evento_id: "no", generada_por: "coord1" }, f.deps)).ok, false);
  f.deps.fuente.evento = async () => ({ ...RECHAZO, tipo: "ASIGNACION" });
  assert.equal((await generar({ emergencia_id: "sismo", evento_id: "ev-1", generada_por: "coord1" }, f.deps)).ok, false);
  assert.equal(f.entradas.length, 0);
});

// ── Credencial y cliente de Claude ───────────────────────────────────────────────────────────────────────
test("sin ANTHROPIC_API_KEY falla con un mensaje claro", () => {
  const antes = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  try {
    assert.throws(() => redactorClaude(), (e: Error) => e instanceof SinCredencial && /ANTHROPIC_API_KEY/.test(e.message));
  } finally {
    if (antes !== undefined) process.env.ANTHROPIC_API_KEY = antes;
  }
});

test("redactorClaude: pide JSON estructurado al modelo de PARAMETROS §19 y lee la respuesta", async () => {
  let pedido: Record<string, unknown> = {};
  const cliente = { beta: { messages: { create: async (p: Record<string, unknown>) => {
    pedido = p;
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(limpio) }] };
  } } } } as unknown as Anthropic;
  const t = await redactorClaude(cliente).redactar(datosDeEvento("e", RECHAZO).entrada);
  assert.deepEqual(t, limpio);
  assert.equal(pedido.model, "claude-sonnet-5-5");
  assert.equal((pedido.output_config as { format: { type: string } }).format.type, "json_schema");
  assert.doesNotMatch(JSON.stringify(pedido.messages), /\d{2,}/, "Claude no recibe cifras");
});

// ── PII ausente en /api/v1/pildoras ──────────────────────────────────────────────────────────────────────
const prohibida = (k: string) => (PII_PROHIBIDA as readonly string[]).includes(k) || k === "nombre" ||
  /telefono|email|correo|direccion|documento|pii|pin_|representante/i.test(k);

test("PII: la allowlist de píldoras no publica columnas personales", () => {
  for (const c of [...SALIDA.pildoras, ...SALIDA.pildora_datos]) assert.ok(!prohibida(c), c);
  const fila = { id: "p", titular: "t", usuario: "comunica1", nombre: "Camila", pin_hash: "scrypt$x", motivo: "interno", telefono: "300" };
  assert.deepEqual(proyectar("pildoras", [fila]), [{ id: "p", titular: "t" }]);
});

try { process.loadEnvFile("../.env"); } catch {}
test("en vivo: /api/v1/pildoras sin PII ni nombres de proveedor", { skip: !process.env.CLICKHOUSE_URL && "sin credenciales de ClickHouse" }, async () => {
  const { pildorasAprobadas } = await import("../lib/publico/pildoras.ts");
  const { leer } = await import("../lib/publico/ch.ts");
  const r = await pildorasAprobadas(new URLSearchParams("limite=500"));
  const claves = (x: unknown): string[] => Array.isArray(x) ? x.flatMap(claves)
    : x && typeof x === "object" ? Object.entries(x).flatMap(([k, v]) => [...(prohibida(k) ? [k] : []), ...claves(v)]) : [];
  assert.deepEqual(claves(r), []);
  const json = JSON.stringify(r);
  assert.doesNotMatch(json, /scrypt\$|[\w.+-]+@[\w-]+\.[\w.]+/);
  const nombres = await leer<{ razon_social: string }>("SELECT DISTINCT razon_social FROM proveedores FINAL");
  for (const { razon_social } of nombres) {
    const n = nucleoRazonSocial(razon_social);
    if (n.length >= 4) assert.ok(!nucleoRazonSocial(json).includes(n), `una píldora publicada nombra a ${razon_social}`);
  }
});
