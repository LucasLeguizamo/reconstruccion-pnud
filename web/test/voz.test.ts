// Voz en off de las píldoras (ADR 0009): números en palabras, guion sin dígitos, cliente de ElevenLabs con fetch falso,
// plantilla con pista de audio y generar() con locutor falso. Sin red ni credenciales. Correr: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { enPalabras, pesosEnPalabras } from "../lib/pildoras/numeros.ts";
import { cifraHablada, guionNarrado } from "../lib/pildoras/guion.ts";
import { locutorEleven, type Locutor } from "../lib/pildoras/voz.ts";
import { duracionVideo, htmlPildora } from "../lib/pildoras/plantilla.ts";
import { datosDeEvento, datosDeResumen, type EventoPublico } from "../lib/pildoras/hechos.ts";
import { generar, type Fuente } from "../lib/pildoras/generar.ts";
import { PILDORA, VOZ } from "../lib/pildoras/config.ts";
import type { Adjunto } from "../lib/pildoras/render.ts";
import type { Redactor } from "../lib/pildoras/claude.ts";
import type { Fila } from "../lib/pildoras/almacen.ts";
import type { TextoClaude } from "../lib/pildoras/verificar.ts";

const ev = (o: Partial<EventoPublico>): EventoPublico =>
  ({ id: "ev-1", ts: "2026-08-12 15:30:00.000", tipo: "RECHAZO", rubro: "AGUA", monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION", ...o });
const limpio: TextoClaude = {
  titular: "Se detuvo una compra sin cupo",
  frase: "Este dinero no salió porque el rubro ya había llegado a su límite.",
  regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
};

// ── Números en palabras ─────────────────────────────────────────────────────────────────────────────────
test("números: casos de borde del español", () => {
  const casos: [number, string][] = [
    [0, "cero"], [1, "uno"], [15, "quince"], [16, "dieciséis"], [21, "veintiuno"], [22, "veintidós"], [31, "treinta y uno"],
    [100, "cien"], [101, "ciento uno"], [500, "quinientos"], [999, "novecientos noventa y nueve"],
    [1000, "mil"], [1001, "mil uno"], [2000, "dos mil"], [21_000, "veintiún mil"], [101_000, "ciento un mil"],
    [1_000_000, "un millón"], [2_000_000, "dos millones"], [21_000_000, "veintiún millones"],
    [1_500_000, "un millón quinientos mil"], [400_000_000, "cuatrocientos millones"],
    [1_000_000_000, "mil millones"], [2_000_000_000, "dos mil millones"], [1_000_000_000_000, "un billón"],
  ];
  for (const [n, esperado] of casos) assert.equal(enPalabras(n), esperado, String(n));
  assert.throws(() => enPalabras(-1));
  assert.throws(() => enPalabras(1.5));
});

test("números: pesos con «de» solo en millones exactos y apócope delante del sustantivo", () => {
  assert.equal(pesosEnPalabras(30_000_000), "treinta millones de pesos");
  assert.equal(pesosEnPalabras(1_000_000), "un millón de pesos");
  assert.equal(pesosEnPalabras(1_500_000), "un millón quinientos mil pesos");
  assert.equal(pesosEnPalabras(21), "veintiún pesos");
  assert.equal(pesosEnPalabras(1), "un peso");
  assert.equal(pesosEnPalabras(2_000_000_000), "dos mil millones de pesos");
});

// ── Guion ───────────────────────────────────────────────────────────────────────────────────────────────
test("guion: la cifra del libro se dice en palabras y con su etiqueta, para cada tipo de hecho", () => {
  assert.equal(cifraHablada(datosDeEvento("e", ev({})).datos), "treinta millones de pesos que no salieron");
  assert.equal(cifraHablada(datosDeEvento("e", ev({ tipo: "ADICION", monto: 400_000_000, regla: "" })).datos),
    "cuatrocientos millones de pesos en nuevos recursos verificados");
  assert.equal(cifraHablada(datosDeEvento("e", ev({ tipo: "REDUCCION", monto: 400_000_000, regla: "" })).datos),
    "cuatrocientos millones de pesos menos en el presupuesto");
  assert.equal(cifraHablada(datosDeEvento("e", ev({ monto: 0, regla: "R1" }), { rechazos_misma_regla: 3 }).datos),
    "tres intentos detenidos por esta regla");
  assert.equal(cifraHablada(datosDeEvento("e", ev({ monto: 0, regla: "R1" }), { rechazos_misma_regla: 1 }).datos),
    "un intento detenido por esta regla");
  const resumen = datosDeResumen("e", "2026-08-12", { asignado: 5e8, asignaciones: 4, detenidos: [{ regla: "CUPO", n: 1 }] });
  assert.equal(cifraHablada(resumen.datos), "un intento detenido");
});

test("guion: titular, fuente y cifra, regla y frase; fecha en palabras, sin dígitos ni código de regla", async () => {
  const { datos } = datosDeEvento("e", ev({}));
  const g = guionNarrado(datos, limpio);
  assert.equal(g, "Se detuvo una compra sin cupo. " +
    "Quedó registrado en el libro público de la emergencia el doce de agosto, en el rubro de agua y saneamiento. Treinta millones de pesos que no salieron. " +
    "Ningún rubro puede gastar más de lo que tiene asignado. Este dinero no salió porque el rubro ya había llegado a su límite.");
  assert.ok(!/\d/.test(g));
  assert.ok(!g.includes("CUPO") && !g.includes(datos.fecha));
  // Si con la fuente se pasa del máximo, la fuente es lo primero que sale (la regla y la frase se quedan).
  const { partesGuion } = await import("../lib/pildoras/guion.ts");
  const holgura = VOZ.max_caracteres_guion - partesGuion(datos, limpio, "ninguno").join(" ").length - 5;
  const largo = { ...limpio, frase: limpio.frase + " " + "a".repeat(holgura) };
  assert.ok(!guionNarrado(datos, largo).includes("libro público"));
  const medio = { ...limpio, frase: limpio.frase + " " + "a".repeat(holgura - 45) };
  assert.match(guionNarrado(datos, medio), /Está en el libro público de la emergencia\./);
});

test("contexto: fecha en palabras y fuente según el tipo de píldora", async () => {
  const { contextoHablado, fechaHablada } = await import("../lib/pildoras/guion.ts");
  assert.equal(fechaHablada("2026-12-01"), "el primero de diciembre");
  assert.equal(fechaHablada("15 de octubre de 2025", true), "el quince de octubre de dos mil veinticinco");
  assert.equal(fechaHablada("sin fecha"), "");
  const { datos } = datosDeEvento("e", ev({}));
  const secop = { ...datos, tipo: "SECOP" as const, filas: [["Lugar", "Neiva, Huila"], ["Firmado", "28 de junio de 2023"]] as [string, string][] };
  assert.equal(contextoHablado(secop), "Lo publica SECOP dos, el portal de compras del Estado: es un contrato de urgencia firmado en Neiva, Huila el veintiocho de junio de dos mil veintitrés");
  assert.match(contextoHablado({ ...datos, tipo: "PANORAMA" }), /^Son datos abiertos de SECOP dos/);
  assert.match(contextoHablado({ ...datos, rubro: "GLOBAL" }), /en el presupuesto total$/);
});

test("guion: si el texto trae dígitos o se pasa de largo, lanza (generar() lo convierte en píldora muda)", () => {
  const { datos } = datosDeEvento("e", ev({}));
  assert.throws(() => guionNarrado(datos, { ...limpio, frase: "Van 30.000.000" }), /dígitos/);
  assert.throws(() => guionNarrado(datos, { ...limpio, frase: "a".repeat(VOZ.max_caracteres_guion) }), /máximo/);
});

// ── Cliente de ElevenLabs con fetch falso ───────────────────────────────────────────────────────────────
test("eleven: llama a with-timestamps con la key en el encabezado y devuelve audio y duración", async () => {
  let pedido: { url: string; init: RequestInit } | undefined;
  const falso = (async (url: string, init: RequestInit) => {
    pedido = { url, init };
    return new Response(JSON.stringify({
      audio_base64: Buffer.from("ID3-falso").toString("base64"),
      alignment: { characters: ["h", "o"], character_start_times_seconds: [0, 0.1], character_end_times_seconds: [0.1, 9.4] },
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  }) as unknown as typeof fetch;
  const l = locutorEleven({ apiKey: "clave-de-prueba", voz: "voz123", fetch: falso });
  const n = await l.narrar("Hola.");
  assert.equal(n.duracion_s, 9.4);
  assert.equal(Buffer.from(n.mp3).toString(), "ID3-falso");
  assert.match(pedido!.url, /\/v1\/text-to-speech\/voz123\/with-timestamps\?output_format=mp3_44100_128$/);
  assert.equal((pedido!.init.headers as Record<string, string>)["xi-api-key"], "clave-de-prueba");
  const cuerpo = JSON.parse(String(pedido!.init.body));
  assert.equal(cuerpo.text, "Hola.");
  assert.equal(cuerpo.model_id, VOZ.modelo);
});

test("eleven: un error HTTP lanza con el estado y el detalle, sin la key", async () => {
  const falso = (async () => new Response('{"detail":"voice_not_found"}', { status: 404 })) as unknown as typeof fetch;
  const l = locutorEleven({ apiKey: "clave-secreta", voz: "nada", fetch: falso });
  await assert.rejects(l.narrar("Hola."), (e: Error) => /404/.test(e.message) && /voice_not_found/.test(e.message) && !e.message.includes("clave-secreta"));
  assert.throws(() => locutorEleven({ apiKey: "k", voz: "../otra/ruta" }), /inválido/);
});

// ── Plantilla con audio ─────────────────────────────────────────────────────────────────────────────────
test("plantilla: sin voz dura lo de siempre; con voz, lo que la voz más el margen, con tope", () => {
  assert.equal(duracionVideo(), PILDORA.duracion_s);
  assert.equal(duracionVideo({ src: "x", duracion_s: 3 }), PILDORA.duracion_s);
  assert.equal(duracionVideo({ src: "x", duracion_s: 14.2 }), Math.ceil(14.2 + VOZ.margen_final_s));
  assert.equal(duracionVideo({ src: "x", duracion_s: 120 }), VOZ.duracion_max_s);
  const { datos } = datosDeEvento("e", ev({}));
  assert.ok(!htmlPildora(datos, limpio).includes("<audio"));
  const html = htmlPildora(datos, limpio, { src: "./assets/voz.mp3", duracion_s: 14.2 });
  assert.match(html, /<audio id="voz" src="\.\/assets\/voz\.mp3" data-start="0" data-duration="15"/);
  assert.match(html, /data-composition-id="main" data-start="0" data-duration="15"/);
});

// ── generar() con locutor falso ─────────────────────────────────────────────────────────────────────────
function falsos(locutor?: Locutor) {
  const filas: Fila[] = [];
  const renders: { html: string; adjuntos?: Adjunto[] }[] = [];
  const guiones: string[] = [];
  const fuente: Fuente = {
    evento: async (_e, id) => (id === "ev-1" ? ev({}) : undefined),
    rechazosConRegla: async () => 3, disponibleDespues: async () => 0,
    dia: async () => ({ asignado: 0, asignaciones: 0, detenidos: [] }),
    proveedores: async () => [], existente: async () => undefined,
  };
  const redactor: Redactor = { modelo: "claude-falso", redactar: async () => limpio };
  const espia: Locutor | undefined = locutor && { ...locutor, narrar: async (g) => { guiones.push(g); return locutor.narrar(g); } };
  return {
    filas, renders, guiones,
    deps: { fuente, redactor, locutor: espia, nuevoId: () => "pid-1", insertar: async (f: Fila) => { filas.push(f); },
      renderizar: async (html: string, id: string, adjuntos?: Adjunto[]) => { renders.push({ html, adjuntos }); return `/pildoras/${id}.mp4`; } },
  };
}
const pedido = { emergencia_id: "sismo", evento_id: "ev-1", generada_por: "coord1" };

test("generar: con locutor, el MP4 lleva la voz y el modelo lo registra", async () => {
  const f = falsos({ modelo: "eleven-falso", voz: "v", narrar: async () => ({ mp3: new Uint8Array([1, 2, 3]), duracion_s: 12 }) });
  const r = await generar(pedido, f.deps);
  assert.ok(r.ok && r.voz && !r.aviso);
  assert.match(f.guiones[0], /treinta millones de pesos/i);
  assert.deepEqual(f.renders[0].adjuntos?.map((a) => a.nombre), ["voz.mp3"]);
  assert.match(f.renders[0].html, /<audio id="voz"/);
  assert.equal(f.filas[0].modelo, "claude-falso + eleven-falso");
});

test("generar: si ElevenLabs falla, la píldora sale muda con aviso (la voz nunca bloquea)", async () => {
  const f = falsos({ modelo: "eleven-falso", voz: "v", narrar: async () => { throw new Error("ElevenLabs respondió 401"); } });
  const r = await generar(pedido, f.deps);
  assert.ok(r.ok && !r.voz);
  assert.match(r.ok ? r.aviso ?? "" : "", /Sin voz en off: ElevenLabs respondió 401/);
  assert.ok(!f.renders[0].html.includes("<audio"));
  assert.equal(f.filas[0].modelo, "claude-falso");
  assert.equal(f.filas[0].estado, "BORRADOR");
});

test("generar: sin locutor (sin ELEVENLABS_API_KEY) es exactamente la píldora muda de ADR 0004", async () => {
  const f = falsos();
  const r = await generar(pedido, f.deps);
  assert.ok(r.ok && !r.voz && !r.aviso);
  assert.deepEqual(f.renders[0].adjuntos ?? [], []);
});
