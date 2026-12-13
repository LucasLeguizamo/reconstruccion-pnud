// Hooks (ADR 0009): la cifra la pone el código, las reglas de ADR 0004 aplican a cada hook, se elige el primero que
// pasa y la voz dice la cifra en palabras. También: Claude los pide en el esquema y generar() los guarda en `datos`.
import { test } from "node:test";
import assert from "node:assert/strict";
import type Anthropic from "@anthropic-ai/sdk";
import { cifraCorta, elegirHook, hookHablado, problemasHook } from "../lib/pildoras/hooks.ts";
import { partesGuion } from "../lib/pildoras/guion.ts";
import { htmlPapel } from "../lib/pildoras/plantilla-papel.ts";
import { datosDeEvento, datosDeResumen, numerosDe, type EventoPublico } from "../lib/pildoras/hechos.ts";
import { leerTexto, type TextoClaude } from "../lib/pildoras/verificar.ts";
import { redactorClaude } from "../lib/pildoras/claude.ts";
import { generar, type Fuente } from "../lib/pildoras/generar.ts";
import type { Fila } from "../lib/pildoras/almacen.ts";

const ev = (o: Partial<EventoPublico> = {}): EventoPublico =>
  ({ id: "ev-1", ts: "2026-08-12 15:30:00.000", tipo: "RECHAZO", rubro: "AGUA", monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION", ...o });
const PROV = [{ nit: "900100003", razon_social: "Importadora Rapida SAS (sintetica)" }];
const permitidoDe = (d: ReturnType<typeof datosDeEvento>["datos"]) => ({ numeros: numerosDe(d), proveedores: PROV });
const texto: TextoClaude = {
  titular: "Intentaron gastar plata que el agua ya no tenía",
  frase: "El dinero no salió: el sistema lo frenó antes del pago.",
  regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
};

test("cifra corta: exacta y legible", () => {
  const corta = (monto: number) => cifraCorta(datosDeEvento("e", ev({ monto })).datos);
  assert.equal(corta(30_000_000), "$30 millones");
  assert.equal(corta(18_500_000), "$18,5 millones");
  assert.equal(corta(1_000_000), "$1 millón");
  assert.equal(corta(2_000_000_000), "$2.000 millones");
  assert.equal(corta(18_550_000), "$18.550.000", "si redondear cambiaría la cifra, va completa");
  assert.equal(corta(750_000), "$750.000");
});

test("hook: la marca se acepta una vez y solo con montos; el resto de reglas aplica igual", () => {
  const { datos } = datosDeEvento("e", ev());
  const p = (h: string) => problemasHook(h, datos, permitidoDe(datos));
  assert.deepEqual(p("{CIFRA} iban a salir de una plata que ya no existía"), []);
  assert.deepEqual(p("¿Quién frena una compra cuando ya no hay con qué pagarla?"), []);
  assert.ok(p("{CIFRA} y otra vez {CIFRA}").some((x) => /más de una vez/.test(x)));
  assert.ok(p("Se frenaron 45 millones").length > 0, "cifra escrita por Claude");
  assert.ok(p("{CIFRA} de pesos detenidos").some((x) => /monto en palabras/.test(x)), "la marca ya trae «pesos»");
  assert.ok(p("Se frenaron dos compras").some((x) => /número con letras/.test(x)));
  assert.ok(p("Importadora Rápida intentó cobrar").some((x) => /proveedor/.test(x)));
  assert.ok(p("Esto es un hook larguísimo que no cabe en los primeros segundos de ningún video vertical").some((x) => /máximo/.test(x)));
  const conteo = datosDeEvento("e", ev({ monto: 0, regla: "R1" }), { rechazos_misma_regla: 3 }).datos;
  assert.ok(problemasHook("{CIFRA} intentos frenados", conteo, permitidoDe(conteo)).some((x) => /no es un monto/.test(x)));
});

test("elegir: el primero que pasa; si ninguno, el titular (hook_elegido -1)", () => {
  const { datos } = datosDeEvento("e", ev());
  const r = elegirHook(["Se frenaron dos compras", "{CIFRA} que casi salen sin control", "¿Quién revisa?"], datos, permitidoDe(datos));
  assert.equal(r.hook_elegido, 1);
  assert.equal(r.hook, "$30 millones que casi salen sin control");
  assert.equal(r.hooks?.length, 3);
  const ninguno = elegirHook(["Treinta millones", "Importadora Rápida"], datos, permitidoDe(datos));
  assert.equal(ninguno.hook_elegido, -1);
  assert.equal(ninguno.hook, undefined);
});

test("voz: el hook abre el guion con la cifra en palabras; sin hook, el titular", () => {
  const { datos } = datosDeEvento("e", ev());
  const con = { ...datos, ...elegirHook(["{CIFRA} que casi salen sin control"], datos, permitidoDe(datos)) };
  assert.equal(hookHablado(con), "Treinta millones de pesos que casi salen sin control");
  assert.equal(partesGuion(con, texto)[0], "Treinta millones de pesos que casi salen sin control.");
  assert.doesNotMatch(partesGuion(con, texto)[1], /treinta|que no salieron/i, "el hook ya dijo la cifra: la escena 2 da la fuente y no la repite");
  assert.match(partesGuion(con, texto)[1], /^Quedó registrado en el libro público/);
  assert.match(partesGuion(datos, texto)[1], /Treinta millones de pesos que no salieron\.$/);
  assert.equal(partesGuion(datos, texto)[0], `${texto.titular}.`);
});

test("plantilla: con hook, el hook es el titular grande y el titular de Claude va como bajada", () => {
  const { datos } = datosDeEvento("e", ev());
  const con = { ...datos, ...elegirHook(["{CIFRA} que casi salen sin control"], datos, permitidoDe(datos)) };
  const html = htmlPapel(con, texto);
  assert.match(html, /<span class="marcador">\$30 millones que casi salen sin control<\/span>/);
  assert.match(html, /<p class="bajada">Intentaron gastar plata que el agua ya no tenía<\/p>/);
  assert.ok(!htmlPapel(datos, texto).includes('class="bajada"'));
});

test("Claude: el esquema pide tres hooks y leerTexto los recoge; la entrada dice si la cifra es monto o conteo", async () => {
  let pedido: Record<string, unknown> | undefined;
  const cliente = { beta: { messages: { create: async (p: Record<string, unknown>) => {
    pedido = p;
    return { stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ ...texto, hook_1: "a", hook_2: "", hook_3: "c" }) }] };
  } } } } as unknown as Anthropic;
  const { entrada } = datosDeEvento("e", ev());
  const t = await redactorClaude(cliente).redactar(entrada);
  assert.deepEqual(t.hooks, ["a", "c"]);
  const esquema = (pedido!.output_config as { format: { schema: { required: string[] } } }).format.schema;
  assert.ok(["hook_1", "hook_2", "hook_3"].every((k) => esquema.required.includes(k)));
  assert.equal(entrada.cifra_es, "monto");
  assert.equal(datosDeResumen("e", "2026-08-12", { asignado: 0, asignaciones: 0, detenidos: [] }).entrada.cifra_es, "conteo");
  assert.ok(!JSON.stringify(entrada).match(/\d{4,}/), "la entrada a Claude sigue sin montos");
  assert.deepEqual(leerTexto({ ...texto }).hooks, undefined);
});

test("generar: guarda las tres propuestas y la elegida en datos; si ninguna pasa, avisa y abre con el titular", async () => {
  const correr = async (hooks: string[]) => {
    const filas: Fila[] = [], renders: string[] = [];
    const fuente: Fuente = {
      evento: async () => ev(), rechazosConRegla: async () => 1, disponibleDespues: async () => 0,
      dia: async () => ({ asignado: 0, asignaciones: 0, detenidos: [] }), proveedores: async () => PROV, existente: async () => undefined,
    };
    const r = await generar({ emergencia_id: "sismo", evento_id: "ev-1", generada_por: "coord1" }, {
      fuente, redactor: { modelo: "falso", redactar: async () => ({ ...texto, hooks }) }, nuevoId: () => "pid-1",
      insertar: async (f) => { filas.push(f); }, renderizar: async (html, id) => { renders.push(html); return `/pildoras/${id}.mp4`; },
    });
    return { r, datos: JSON.parse(filas[0].datos), html: renders[0] };
  };
  const bien = await correr(["Treinta millones", "{CIFRA} que casi salen sin control", "¿Quién revisa?"]);
  assert.ok(bien.r.ok && !bien.r.aviso);
  assert.equal(bien.datos.hook_elegido, 1);
  assert.equal(bien.datos.hook, "$30 millones que casi salen sin control");
  assert.deepEqual(bien.datos.hooks, ["Treinta millones", "{CIFRA} que casi salen sin control", "¿Quién revisa?"]);
  assert.ok(bien.html.includes("$30 millones que casi salen sin control"));
  const mal = await correr(["Treinta millones", "Importadora Rápida cobró"]);
  assert.ok(mal.r.ok);
  assert.match(mal.r.ok ? mal.r.aviso ?? "" : "", /Ningún hook pasó/);
  assert.equal(mal.datos.hook_elegido, -1);
});

test("cifras largas: «más de», redondeado hacia abajo, igual en pantalla y en voz; el recibo sigue exacto", () => {
  const { datos } = datosDeEvento("e", ev({ tipo: "ADICION", rubro: "GLOBAL", monto: 177_624_404_592, regla: "" }));
  const p = permitidoDe(datos);
  const con = { ...datos, ...elegirHook(["{CIFRA} contratados sin licitación en un mes"], datos, p) };
  assert.equal(cifraCorta(datos), "más de $177.000 millones");
  assert.equal(con.hook, "Más de $177.000 millones contratados sin licitación en un mes");
  assert.equal(hookHablado(con), "Más de ciento setenta y siete mil millones de pesos contratados sin licitación en un mes");
  assert.equal(con.cifra, "$177.624.404.592");
  const exacto = datosDeEvento("e", ev({ monto: 35_500_000_000 })).datos;
  assert.equal(cifraCorta(exacto), "$35.500 millones");
  const mil = datosDeEvento("e", ev({ monto: 1_234_567_890 })).datos;
  assert.equal(cifraCorta(mil), "más de $1.230 millones");
});
