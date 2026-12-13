// Plantilla «periódico de papel»: tiempos de escenas y subtítulos (escenas.ts) y HTML (plantilla-papel.ts).
// Puros: sin red, sin base, sin render. Correr: npm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bloquesDe, duracionPapel, iniciosEscenas, palabrasDe } from "../lib/pildoras/escenas.ts";
import { fechaLarga, htmlPapel, rasgado } from "../lib/pildoras/plantilla-papel.ts";
import { partesGuion } from "../lib/pildoras/guion.ts";
import { datosDeEvento, datosDeResumen, type EventoPublico } from "../lib/pildoras/hechos.ts";
import { PAPEL, VOZ } from "../lib/pildoras/config.ts";
import type { Tiempos } from "../lib/pildoras/voz.ts";
import type { TextoClaude } from "../lib/pildoras/verificar.ts";

const RECHAZO: EventoPublico = { id: "ev-1", ts: "2026-08-12 15:30:00.000", tipo: "RECHAZO", rubro: "AGUA", monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION" };
const texto: TextoClaude = {
  titular: "Intentaron gastar plata que el agua ya no tenía",
  frase: "El dinero no salió: el sistema lo frenó antes del pago.",
  regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
};

// Alineación falsa: un carácter cada 0,05 s (como la que devuelve ElevenLabs para el guion enviado).
const alinear = (guion: string, paso = 0.05): Tiempos => {
  const caracteres = [...guion];
  return { caracteres, inicio: caracteres.map((_, i) => i * paso), fin: caracteres.map((_, i) => (i + 1) * paso) };
};

test("escenas: sin voz, tiempos fijos y duración fija", () => {
  assert.deepEqual(iniciosEscenas(["a", "b", "c", "d"]), [...PAPEL.inicios_mudos_s]);
  assert.equal(duracionPapel(), PAPEL.duracion_muda_s);
});

test("escenas: con voz, cada escena entra cuando la voz empieza su parte (menos el adelanto)", () => {
  const { datos } = datosDeEvento("e", RECHAZO);
  const partes = partesGuion(datos, texto);
  const guion = partes.join(" ");
  const t = alinear(guion);
  const inicios = iniciosEscenas(partes, t, t.fin.at(-1)!);
  assert.equal(inicios[0], 0);
  const esperado2 = (partes[0].length + 1) * 0.05 - PAPEL.adelanto_escena_s;
  assert.ok(Math.abs(inicios[1] - esperado2) < 0.011, `${inicios[1]} vs ${esperado2}`);
  assert.ok(inicios[1] < inicios[2] && inicios[2] < inicios[3]);
});

test("escenas: si la alineación no coincide con el guion, reparte proporcional", () => {
  const partes = ["Hola.", "Mundo.", "Uno más.", "Fin."];
  const raro: Tiempos = { caracteres: ["x"], inicio: [0], fin: [10] };
  const inicios = iniciosEscenas(partes, raro, 10);
  const total = partes.join(" ").length;
  assert.equal(inicios[1], Math.round(((10 * 6) / total - PAPEL.adelanto_escena_s) * 100) / 100);
});

test("escenas: duración con voz entre el mínimo y el tope", () => {
  assert.equal(duracionPapel(3), PAPEL.duracion_min_con_voz_s);
  assert.equal(duracionPapel(17.2), Math.ceil(17.2 + VOZ.margen_final_s));
  assert.equal(duracionPapel(200), VOZ.duracion_max_s);
});

test("subtítulos: palabras con tiempo y bloques que cortan en puntuación o a las N palabras", () => {
  const p = palabrasDe(alinear("Se detuvo una compra. Sin cupo no hay pago para nadie"));
  assert.deepEqual(p.slice(0, 2).map((x) => x.texto), ["Se", "detuvo"]);
  assert.equal(p[0].inicio, 0);
  assert.equal(p[1].inicio, 0.15);
  const b = bloquesDe(p, 4);
  assert.deepEqual(b.map((x) => x.palabras.map((w) => w.texto).join(" ")),
    ["Se detuvo una compra.", "Sin cupo no hay", "pago para nadie"]);
  assert.equal(b[0].fin, b[1].inicio, "un bloque dura hasta que empieza el siguiente");
});

test("html: sin voz no hay audio ni subtítulos; con voz hay pista, subtítulos y duración de la voz", () => {
  const { datos } = datosDeEvento("e", RECHAZO);
  const mudo = htmlPapel(datos, texto);
  assert.ok(!mudo.includes("<audio") && !mudo.includes('id="subs"'));
  assert.match(mudo, new RegExp(`data-composition-id="main" data-start="0" data-duration="${PAPEL.duracion_muda_s}"`));
  const guion = partesGuion(datos, texto).join(" ");
  const t = alinear(guion);
  const html = htmlPapel(datos, texto, { src: "./assets/voz.mp3", duracion_s: t.fin.at(-1)!, tiempos: t });
  assert.match(html, /<audio id="voz" src="\.\/assets\/voz\.mp3" data-start="0"/);
  assert.match(html, /id="subs"/);
  assert.match(html, /<span id="sb0w0">Intentaron<\/span>/);
});

test("html: cifra del libro, filas del código, texto de Claude escapado", () => {
  const { datos } = datosDeEvento("e", RECHAZO);
  const html = htmlPapel(datos, { ...texto, titular: "<img src=x onerror=alert(1)>" });
  assert.ok(!html.includes("<img src=x"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(html.includes("$30.000.000"));
  assert.ok(html.includes("Cupo del rubro") && html.includes("agua y saneamiento") && html.includes("12 de agosto de 2026"));
  assert.ok(html.includes(">Detenido<"));
});

test("html: el resumen no muestra una sola regla como si fuera la del día", () => {
  const { datos } = datosDeResumen("e", "2026-08-12", { asignado: 1e8, asignaciones: 2, detenidos: [{ regla: "CUPO", n: 2 }, { regla: "D1", n: 1 }] });
  const html = htmlPapel(datos, texto);
  assert.ok(!/<dt>Regla<\/dt>/.test(html));
  assert.ok(html.includes("Factura repetida"), "el desglose sí lista las reglas");
});

test("auxiliares: fecha larga y borde rasgado determinista", () => {
  assert.equal(fechaLarga("2026-08-12"), "12 de agosto de 2026");
  assert.equal(fechaLarga("2026-01-01"), "1 de enero de 2026");
  assert.equal(fechaLarga("otra cosa"), "otra cosa");
  assert.equal(rasgado(1), rasgado(1));
  assert.notEqual(rasgado(1), rasgado(2));
});

test("sonido: música todo el video, efectos en el instante de su animación; sin sonido, ninguna pista", async () => {
  const { SONIDO } = await import("../lib/pildoras/config.ts");
  const { adjuntosSonido, SONIDOS } = await import("../lib/pildoras/sonido.ts");
  const { datos } = datosDeEvento("e", RECHAZO);
  const sin = htmlPapel(datos, texto);
  assert.doesNotMatch(sin, /<audio/);
  const con = htmlPapel(datos, texto, undefined, true);
  const pistas = [...con.matchAll(/<audio id="(\w+)" src="\.\/assets\/(\w+)\.mp3" data-start="([\d.]+)" data-duration="([\d.]+)" data-volume="([\d.]+)"/g)]
    .map(([, id, archivo, inicio, dur, vol]) => ({ id, archivo, inicio: +inicio, dur: +dur, vol: +vol }));
  const D = duracionPapel();
  const [s1, s2] = PAPEL.inicios_mudos_s;
  assert.deepEqual(pistas.find((p) => p.id === "musica"), { id: "musica", archivo: "musica", inicio: 0, dur: D, vol: SONIDO.musica_sin_voz });
  assert.equal(pistas.filter((p) => p.archivo === "papel").length, 4, "un papel por escena");
  assert.equal(pistas.find((p) => p.id === "sello")!.inicio, s1 + 0.7);
  assert.equal(pistas.find((p) => p.id === "ding")!.inicio, s2 + 0.17);
  for (const p of pistas) assert.ok(p.inicio + p.dur <= D + 1e-9, `${p.id} no pasa del final`);
  // Con voz, la música baja.
  assert.match(htmlPapel(datos, texto, { src: "./assets/voz.mp3", duracion_s: 12 }, true), new RegExp(`id="musica"[^>]*data-volume="${SONIDO.musica_con_voz}"`));
  // Los MP3 del repo están todos (scripts/sonidos.ts los genera).
  assert.deepEqual(adjuntosSonido().map((a) => a.nombre), SONIDOS.map((s) => `${s}.mp3`));
});
