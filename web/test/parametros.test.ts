// Validación de cambios de parámetros en vivo (PARAMETROS §16). Funciones puras. Correr: pnpm test.
// Los vigentes de prueba son los valores por defecto de PARAMETROS.md (§2, §4, §5) tal como los siembra db/schema.sql.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AFLOJA, AFLOJA_TEXTO, SIN_DIRECCION, aflojamientoTexto, aflojamientos, explicarP1, grupo, noEditable, reglaAfloja, unidadVisible, validarCambios, type Vigente } from "../lib/parametros.ts";

const v = (clave: string, valor_num: number, unidad: string, version_max = 1, valor_txt = ""): Vigente =>
  ({ clave, valor_num, valor_txt, unidad, version_max });
const VIGENTES: Vigente[] = [
  v("umbral_alerta", 0.8, "ratio", 3), v("umbral_critico", 0.95, "ratio"), v("umbral_bloqueo", 1, "ratio"),
  v("sobreprecio_alerta", 1.2, "ratio"), v("sobreprecio_bloqueo", 1.5, "ratio"), v("prima_emergencia", 1.1, "ratio"),
  v("z_alerta", 2, "z"), v("z_bloqueo", 3.5, "z"), v("score_alerta_min", 30, "puntos"), v("score_no_validado_min", 60, "puntos"),
  v("aprobaciones_critico", 2, "firmas"), v("fracc_umbral_cop", 20000000, "COP"), v("dup_ventana_dias", 7, "dias"),
  v("reserva_absorbe_reducciones_primero", 1, "bool"), v("s4_multiplo", 5, "veces"),
  v("peso_inicial_AGUA", 0.2, "ratio"), v("rubro_reserva", 0, "", 1, "RES"),
];
const ok = (r: ReturnType<typeof validarCambios>) => { assert.ok(r.ok, r.ok ? "" : explicarP1(r.errores)); return r.filas; };
const mal = (r: ReturnType<typeof validarCambios>) => { assert.ok(!r.ok, "debía rechazarse"); return r.errores; };

test("cambio válido: version = mayor existente + 1, unidad de la semilla", () => {
  assert.deepEqual(ok(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.70" }], "ajuste")),
    [{ clave: "umbral_alerta", valor_num: 0.7, unidad: "ratio", version: 4 }]);
  assert.equal(ok(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0,75" }], "coma decimal"))[0].valor_num, 0.75);
});

test("orden: umbral_alerta ≥ umbral_critico se rechaza con los números", () => {
  const e = mal(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.97" }], "subir"));
  assert.equal(e.length, 1);
  assert.equal(e[0].mensaje, "umbral_alerta 0.97 debe ser < umbral_critico 0.95 (umbral_alerta pedido, umbral_critico vigente)");
  assert.equal(e[0].valor, 0.97);
  assert.equal(e[0].umbral, 0.95);
});

test("orden con varias claves juntas: se valida contra los nuevos, todo o nada", () => {
  ok(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.97" }, { clave: "umbral_critico", valor: "0.98" }], "juntos"));
  // critico = bloqueo vale (≤); critico > bloqueo no
  ok(validarCambios(VIGENTES, [{ clave: "umbral_critico", valor: "1" }], "igual"));
  const e = mal(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.5" }, { clave: "umbral_bloqueo", valor: "0.9" }], "mal"));
  assert.match(explicarP1(e), /umbral_critico 0.95 debe ser ≤ umbral_bloqueo 0.9/);
  mal(validarCambios(VIGENTES, [{ clave: "z_bloqueo", valor: "1.5" }], "z"));
  mal(validarCambios(VIGENTES, [{ clave: "score_no_validado_min", valor: "30" }], "score"));
});

test("motivo obligatorio", () => {
  const e = mal(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.7" }], "   "));
  assert.equal(e[0].regla, "motivo obligatorio");
});

test("rango por unidad (§16)", () => {
  const cases: [string, string, boolean][] = [
    ["umbral_alerta", "1.2", false], ["umbral_alerta", "-0.1", false], ["umbral_alerta", "abc", false], ["umbral_alerta", "0.1234567", false],
    ["aprobaciones_critico", "1", false], ["aprobaciones_critico", "3", true], ["aprobaciones_critico", "2.5", false],
    ["fracc_umbral_cop", "0", true], ["fracc_umbral_cop", "10.5", false],
    ["dup_ventana_dias", "0", false], ["dup_ventana_dias", "5", true],
    ["reserva_absorbe_reducciones_primero", "0", true], ["reserva_absorbe_reducciones_primero", "2", false],
    ["score_alerta_min", "101", false], ["s4_multiplo", "1", false], ["s4_multiplo", "1.5", true],
    ["z_alerta", "0", false],
  ];
  for (const [clave, valor, valido] of cases) {
    const r = validarCambios(VIGENTES, [{ clave, valor }], "rango");
    assert.equal(r.ok, valido, `${clave}=${valor} ${valido ? "debía aceptarse" : "debía rechazarse"}`);
  }
});

test("factores (§16): sobreprecio_* y prima_emergencia son ≥ 1 aunque la semilla diga ratio", () => {
  ok(validarCambios(VIGENTES, [{ clave: "prima_emergencia", valor: "1.25" }], "f"));
  ok(validarCambios(VIGENTES, [{ clave: "sobreprecio_bloqueo", valor: "2" }], "f"));
  assert.equal(mal(validarCambios(VIGENTES, [{ clave: "prima_emergencia", valor: "0.9" }], "f"))[0].umbral, 1);
  mal(validarCambios(VIGENTES, [{ clave: "sobreprecio_alerta", valor: "1.6" }], "orden"));
  assert.equal(unidadVisible("prima_emergencia", "ratio"), "factor");
  assert.equal(unidadVisible("umbral_alerta", "ratio"), "ratio");
});

test("excluidas: pesos de rubro, rubro_reserva y claves inexistentes", () => {
  assert.match(noEditable("peso_inicial_AGUA", "ratio") ?? "", /REPROGRAMACION/);
  assert.ok(noEditable("rubro_reserva", "", "RES"));
  assert.equal(noEditable("umbral_alerta", "ratio"), null);
  assert.equal(mal(validarCambios(VIGENTES, [{ clave: "peso_inicial_AGUA", valor: "0.3" }], "x"))[0].regla, "clave no editable");
  assert.equal(mal(validarCambios(VIGENTES, [{ clave: "precio_nuevo", valor: "1" }], "x"))[0].regla, "clave inexistente");
  // un error en una clave tumba todo el lote
  mal(validarCambios(VIGENTES, [{ clave: "umbral_alerta", valor: "0.7" }, { clave: "dup_ventana_dias", valor: "0" }], "lote"));
});

test("grupo: las claves con orden entre sí se editan juntas", () => {
  assert.deepEqual(grupo("umbral_bloqueo"), ["umbral_alerta", "umbral_critico", "umbral_bloqueo"]);
  assert.deepEqual(grupo("z_alerta"), ["z_alerta", "z_bloqueo"]);
  assert.deepEqual(grupo("dup_ventana_dias"), ["dup_ventana_dias"]);
});

// ── §16 «Qué afloja un control»: segunda firma ──────────────────────────────────────────────────────────────
const actuales = new Map([...VIGENTES.map((x) => [x.clave, x.valor_num] as const), ["monto_max_temprano", 0.1] as const]);
const af = (cambios: Record<string, number>) => aflojamientos(actuales, new Map(Object.entries(cambios)));

test("afloja: subir umbrales, montos, sobreprecio, z y score; bajar aprobaciones", () => {
  for (const c of [{ umbral_critico: 0.97 }, { umbral_bloqueo: 1.05 }, { monto_max_temprano: 0.2 }, { sobreprecio_alerta: 1.3 }, { sobreprecio_bloqueo: 1.6 },
    { z_alerta: 2.5 }, { z_bloqueo: 4 }, { score_alerta_min: 35 }, { score_no_validado_min: 70 }, { aprobaciones_critico: 1 }] as Record<string, number>[]) {
    assert.equal(af(c).length, 1, JSON.stringify(c));
  }
  assert.match(af({ umbral_critico: 0.97 })[0], /^umbral_critico sube de 0.95 a 0.97/);
  assert.match(af({ aprobaciones_critico: 1 })[0], /^aprobaciones_critico baja de 2 a 1/);
  assert.equal(reglaAfloja("monto_max_tardio")?.afloja, "sube");
});

test("endurecer no pide firma: bajar umbrales y score, subir aprobaciones; claves sin dirección tampoco", () => {
  for (const c of [{ umbral_critico: 0.9 }, { sobreprecio_alerta: 1.1 }, { z_bloqueo: 3 }, { score_no_validado_min: 50 },
    { aprobaciones_critico: 3 }, { umbral_alerta: 0.75 }, { dup_ventana_dias: 10 }, { umbral_critico: 0.95 }, { reserva_absorbe_reducciones_primero: 0 }] as Record<string, number>[])
    assert.deepEqual(af(c), [], JSON.stringify(c));
});

test("afloja: dejar umbral_critico = umbral_bloqueo, aunque sea bajando el bloqueo", () => {
  const r = af({ umbral_bloqueo: 0.95 });
  assert.equal(r.length, 1);
  assert.match(r[0], /umbral_critico = umbral_bloqueo = 0.95: desaparece el tramo CRITICO/);
  assert.equal(af({ umbral_critico: 1 }).length, 2); // sube y además iguala
  assert.deepEqual(af({ umbral_alerta: 0.7 }), []); // no toca critico ni bloqueo
});

test("la tabla AFLOJA es la de PARAMETROS §16 (md y código dicen lo mismo)", () => {
  const md = readFileSync(new URL("../../docs/PARAMETROS.md", import.meta.url), "utf8");
  const seccion = md.split("### Qué afloja un control")[1]?.split(/\n#{2,3} /)[0] ?? "";
  const filas = [...seccion.matchAll(/^\| `([a-z0-9_*]+)` \| (sube|baja) \| (.+?) \|$/gm)].map((m) => ({ patron: m[1], afloja: m[2], porque: m[3] }));
  assert.ok(filas.length > 0, "no se encontró la tabla en §16");
  assert.deepEqual(filas, AFLOJA);
  const sin = [...seccion.matchAll(/^\| `([a-z0-9_]+)` \| ([^|]+?) \|$/gm)].map((m) => ({ clave: m[1], porque: m[2] }));
  assert.deepEqual(sin, SIN_DIRECCION);
});

test("claves de texto (ADR 0033): la tabla AFLOJA_TEXTO es la de PARAMETROS §16 y quitar A32 o subir el nivel afloja", () => {
  const md = readFileSync(new URL("../../docs/PARAMETROS.md", import.meta.url), "utf8");
  const seccion = md.split("**Claves de texto.**")[1]?.split(/\n\n(?!\|)/)[0] ?? "";
  const filas = [...seccion.matchAll(/^\| `([a-z0-9_]+)` \| ([^|`]+?) \| ([^|]+?) \|$/gm)].map((m) => ({ clave: m[1], afloja: m[2], porque: m[3] }));
  assert.deepEqual(filas, AFLOJA_TEXTO);
  assert.ok(noEditable("gate_historial_reglas_firma", "", ""), "vacía sigue siendo de texto, no numérica");
  assert.match(aflojamientoTexto("gate_historial_reglas_firma", "A32", "")[0], /quita A32/);
  assert.equal(aflojamientoTexto("gate_historial_reglas_firma", "A32", "A32, A17").length, 0, "sumar una regla endurece");
  assert.equal(aflojamientoTexto("gate_historial_reglas_firma", "A32, A17", "a32").length, 1, "quitar A17 afloja");
  assert.match(aflojamientoTexto("gate_historial_nivel_min", "ALTO", "CRITICO")[0], /sube de ALTO a CRITICO/);
  assert.equal(aflojamientoTexto("gate_historial_nivel_min", "ALTO", "MEDIO").length, 0);
  assert.equal(aflojamientoTexto("rubro_reserva", "RES", "AGUA").length, 0);
});

// Auditoría (ADR 0008): ninguna clave sembrada y editable queda sin dirección decidida. Una clave nueva en la semilla
// sin fila en AFLOJA o SIN_DIRECCION hace fallar este test: así no vuelve a pasar que subir dias_inscripcion_temprana,
// tolerancia_cantidad o fracc_umbral_cop aflojara un control sin pedir firma.
test("toda clave sembrada editable tiene dirección (AFLOJA) o está declarada sin dirección", () => {
  const sql = readFileSync(new URL("../../db/schema.sql", import.meta.url), "utf8");
  // todas las semillas: la de §1–§19 y las agregadas al final (p. ej. §20, histórico)
  const semilla = sql.split("INSERT INTO parametros (").slice(1).map((b) => b.split(/WHERE clave NOT IN|WHERE \(/)[0]).join("\n");
  const claves = [...semilla.matchAll(/^\s*\('([a-z0-9_A-Z]+)', [^,]+, '([^']*)', '([^']*)'/gm)].map((m) => ({ clave: m[1], txt: m[2], unidad: m[3] }));
  assert.ok(claves.length > 60, `semilla leída: ${claves.length} claves`);
  const sinDecidir = claves.filter((k) => !noEditable(k.clave, k.unidad, k.txt) && !reglaAfloja(k.clave) && !SIN_DIRECCION.some((x) => x.clave === k.clave));
  assert.deepEqual(sinDecidir.map((k) => k.clave), []);
  const ambas = SIN_DIRECCION.filter((x) => reglaAfloja(x.clave));
  assert.deepEqual(ambas, [], "una clave no puede estar en las dos tablas");
  for (const x of SIN_DIRECCION) assert.ok(claves.some((k) => k.clave === x.clave), `${x.clave} de SIN_DIRECCION no está sembrada`);
});

test("las claves que el jurado encontró sin dirección ahora piden firma al aflojarse", () => {
  const act = new Map([["dias_inscripcion_temprana", 30], ["tolerancia_cantidad", 0], ["fracc_umbral_cop", 20_000_000], ["s1_puntos", 30],
    ["dup_tolerancia_precio", 0.01], ["dup_tolerancia_cantidad", 0.01]]);
  const pide = (c: Record<string, number>) => aflojamientos(act, new Map(Object.entries(c)));
  for (const c of [{ dias_inscripcion_temprana: 60 }, { tolerancia_cantidad: 0.1 }, { fracc_umbral_cop: 50_000_000 }, { s1_puntos: 10 },
    { dup_tolerancia_precio: 0 }, { dup_tolerancia_cantidad: 0.005 }] as Record<string, number>[])
    assert.equal(pide(c).length, 1, JSON.stringify(c));
  assert.match(pide({ dias_inscripcion_temprana: 60 })[0], /^dias_inscripcion_temprana sube de 30 a 60/);
  for (const c of [{ dias_inscripcion_temprana: 15 }, { tolerancia_cantidad: 0 }, { fracc_umbral_cop: 10_000_000 }, { dup_tolerancia_precio: 0.02 }] as Record<string, number>[])
    assert.deepEqual(pide(c), [], JSON.stringify(c));
  assert.equal(reglaAfloja("s7_puntos")?.afloja, "baja", "el comodín del medio (s*_puntos)");
  assert.equal(reglaAfloja("score_alerta_min")?.afloja, "sube");
  assert.equal(reglaAfloja("oc_concentracion_min_contratos")?.patron, "oc_concentracion_min_contratos", "patrón exacto, no prefijo");
});
