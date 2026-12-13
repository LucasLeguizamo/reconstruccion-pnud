// API pública: la redacción de PII y los límites. Correr: pnpm test.
// La parte "en vivo" consulta ClickHouse con el .env de la raíz; sin credenciales se salta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOMBRE_PERMITIDO, PII_PROHIBIDA, SALIDA, ocultarPN, persona, proyectar, textoS5, type Recurso } from "../lib/publico/redaccion.ts";
import { s5Publico, pagina, fecha, LIMITE_PAGINA_MAX, completarReglasEntidad } from "../lib/publico/datos.ts";
import { permitir, RATE } from "../lib/publico/limites.ts";

const prohibida = (k: string, recurso: Recurso) =>
  (PII_PROHIBIDA as readonly string[]).includes(k) || (k === "nombre" && !NOMBRE_PERMITIDO.includes(recurso)) ||
  /telefono|email|correo|direccion|documento|pii|pin|representante/i.test(k);

test("ninguna allowlist publica una columna PII", () => {
  for (const [recurso, cols] of Object.entries(SALIDA) as [Recurso, readonly string[]][])
    for (const c of cols) assert.ok(!prohibida(c, recurso), `${recurso}.${c} es PII y no puede salir por la API`);
});

test("proyectar deja solo lo permitido aunque la consulta traiga PII", () => {
  const fila = { nit: "900", razon_social: "X SAS", telefono: "3001234567", email: "a@b.co", direccion: "Cra 1", rep_legal_pii_id: "p1", pin_hash: "scrypt$..." };
  assert.deepEqual(proyectar("proveedores", [fila]), [{ nit: "900", razon_social: "X SAS" }]);
  assert.deepEqual(proyectar("libro", [{ id: "e1", nombre: "Ana Pérez", soporte_url: "https://x" }]), [{ id: "e1" }]);
});

test("personas = rol + id, nunca nombre", () => {
  const roles = new Map([["coord1", ["COORDINADOR"]], ["aprob2", ["APROBADOR", "SUPERVISOR"]]]);
  assert.equal(persona("coord1", roles), "COORDINADOR coord1");
  assert.equal(persona("aprob2", roles), "APROBADOR SUPERVISOR aprob2");
  assert.equal(persona("sin-rol", roles), "sin-rol");
});

test("S5 dice el tipo de vínculo y el NIT, nunca el dato", () => {
  assert.equal(s5Publico("Comparte telefono con 900100002, 900100003; direccion con 900100004"),
    "comparte teléfono con proveedor NIT 900100002, NIT 900100003; comparte dirección con proveedor NIT 900100004");
  // Un detalle con forma inesperada (p. ej. el dato crudo) no se repite: se oculta.
  assert.equal(s5Publico("Comparte 3001234567 y calle 5 #4-3"), "comparte datos de contacto con otro proveedor (detalle oculto)");
  assert.match(textoS5([]), /Sin vínculos/);
});

test("paginación con tope y fechas validadas", () => {
  assert.deepEqual(pagina(new URLSearchParams("pagina=3&limite=50")), { pagina: 3, limite: 50, offset: 100 });
  assert.throws(() => pagina(new URLSearchParams(`limite=${LIMITE_PAGINA_MAX + 1}`)), /limite/);
  assert.throws(() => pagina(new URLSearchParams("pagina=0")), /pagina/);
  assert.throws(() => pagina(new URLSearchParams("limite=1;DROP")), /entero/);
  assert.equal(fecha("2026-08-12", "a_fecha"), "2026-08-12 23:59:59.999");
  assert.equal(fecha("2026-08-12T10:00:00Z", "a_fecha"), "2026-08-12 10:00:00.000");
  assert.throws(() => fecha("ayer", "a_fecha"), /ISO/);
});

test("rate limit por IP en ventana fija", () => {
  const t0 = 1_000_000;
  for (let i = 0; i < RATE.max; i++) assert.ok(permitir("10.0.0.1", t0).ok);
  const bloqueado = permitir("10.0.0.1", t0 + 1);
  assert.equal(bloqueado.ok, false);
  assert.ok(bloqueado.reintentar_s > 0);
  assert.ok(permitir("10.0.0.2", t0 + 1).ok, "otra IP no se ve afectada");
  assert.ok(permitir("10.0.0.1", t0 + RATE.ventana_ms).ok, "la ventana se renueva");
});

test("cobertura: A23, A29 y A30 se cuentan con las consultas 36 y 37; el resto no se toca", () => {
  const reglas = [
    { regla: "A23", grano: "PROCESO", hallazgos: null, universo: null, tasa_pct: null },
    { regla: "A29", grano: "ENTIDAD", hallazgos: null, universo: null, tasa_pct: null },
    { regla: "A30", grano: "ENTIDAD", hallazgos: null, universo: null, tasa_pct: null },
    { regla: "A26", grano: "CONTRATO", aplicacion: "PENDIENTE", hallazgos: null, universo: null, tasa_pct: null },
    { regla: "A15", grano: "CONTRATO", hallazgos: 23, universo: 17290, tasa_pct: 0.13 },
  ];
  const r = completarReglasEntidad(reglas, {
    q36: { entidades: 9, entidades_sin_publicar: 2, procesos: 1094, procesos_sin_contrato: 378 },
    q37: { entidades: 93, entidades_nomina: 2 },
  });
  assert.deepEqual(r.map((x) => [x.regla, x.hallazgos, x.universo, x.tasa_pct]),
    [["A23", 378, 1094, 34.55], ["A29", 2, 9, 22.22], ["A30", 2, 93, 2.15], ["A26", null, null, null], ["A15", 23, 17290, 0.13]]);
  // sin las consultas, la regla queda sin contar (null), nunca en 0
  assert.equal(completarReglasEntidad(reglas.slice(0, 1), { q36: undefined, q37: undefined })[0].hallazgos, null);
});

// --- En vivo: recorre cada respuesta y falla si aparece una clave PII en cualquier nivel.
try { process.loadEnvFile("../.env"); } catch {}
const vivo = Boolean(process.env.CLICKHOUSE_URL);

function clavesProhibidas(x: unknown, recurso: Recurso, ruta = ""): string[] {
  if (Array.isArray(x)) return x.flatMap((v, i) => clavesProhibidas(v, recurso, `${ruta}[${i}]`));
  if (x && typeof x === "object")
    return Object.entries(x).flatMap(([k, v]) =>
      [...(prohibida(k, recurso) ? [`${ruta}.${k}`] : []), ...(k === "pesos" ? [] : clavesProhibidas(v, recurso, `${ruta}.${k}`))]);
  if (typeof x === "string" && /[\w.+-]+@[\w-]+\.[\w.]+|scrypt\$/.test(x)) return [`${ruta} (valor con forma de email o hash de PIN)`];
  return [];
}

test("en vivo: ningún endpoint devuelve PII", { skip: !vivo && "sin credenciales de ClickHouse" }, async () => {
  const d = await import("../lib/publico/datos.ts");
  const em = await d.emergencias();
  assert.deepEqual(clavesProhibidas(em, "emergencias"), []);
  const sp = new URLSearchParams("limite=500");
  for (const { id } of em.slice(0, 3) as { id: string }[]) {
    const casos: [Recurso, unknown][] = [
      ["libro", await d.libro(id, sp)],
      ["alertas", await d.alertas(id, sp)],
      ["parametros", await d.parametros(id)],
      ["parametros_historial", await d.parametrosHistorial(id, sp)],
    ];
    if (id !== d.OBSERVACION)
      casos.push(["cuadre", await d.cuadre(id)], ["proveedores", await d.proveedores(id)],
        ["auditoria", await d.auditoria(id, sp)], ["integridad", await d.integridad(id)]);
    for (const [r, res] of casos) assert.deepEqual(clavesProhibidas(res, r), [], `${id} ${r}`);
  }
  // A19 priorizada: sin contratista ni PII, y siempre en modo observación.
  const a19 = await d.auditoriaA19(new URLSearchParams("limite=500"));
  assert.deepEqual(clavesProhibidas(a19, "a19_priorizada"), []);
  assert.equal(a19.efecto_operativo, "NINGUNO");
  for (const f of a19.datos) assert.ok(!("proveedor" in f) && !("nit_proveedor" in f), "A19 no expone al contratista");
});

test("en vivo: destilado y cobertura salen sin PII, con todas las etapas y un estado por tipo", { skip: !vivo && "sin credenciales de ClickHouse" }, async () => {
  const d = await import("../lib/publico/datos.ts");
  const etapas = await d.auditoriaDestilado();
  assert.deepEqual(clavesProhibidas(etapas, "destilado_auditoria"), []);
  const claves = etapas.map((e) => e.clave);
  for (const k of ["INGESTADO", "EVALUADO", "CON_HALLAZGOS", "MEDIO_O_MAS", "ALTO_O_MAS", "CRITICO", "COMPUERTA_S10", "NO_AUDITADO", "EVIDENCIA_VENCIDA"])
    assert.ok(claves.includes(k), `falta la etapa ${k}`);
  const c = (k: string) => Number(etapas.find((e) => e.clave === k)?.contratos);
  assert.ok(c("EVALUADO") >= c("CON_HALLAZGOS") && c("CON_HALLAZGOS") >= c("MEDIO_O_MAS") && c("MEDIO_O_MAS") >= c("ALTO_O_MAS") && c("ALTO_O_MAS") >= c("CRITICO"),
    "el embudo no crece");
  const tipos = await d.auditoriaCobertura();
  assert.deepEqual(clavesProhibidas(tipos, "cobertura_tipo"), []);
  assert.ok(tipos.length > 0);
  for (const t of tipos) {
    assert.ok(["COBERTURA", "PARCIAL", "SIN_COBERTURA"].includes(String(t.estado)), `${t.codigo}: estado`);
    assert.ok(String(t.motivo).length > 0, `${t.codigo}: motivo vacío`);
    for (const r of t.detalle) assert.ok(!("proveedor" in r) && !("nit_proveedor" in r));
  }
  const a29 = tipos.flatMap((t) => t.detalle).find((r) => r.regla === "A29");
  if (a29) assert.notEqual(a29.hallazgos, null, "A29 se cuenta con la consulta 36");
});

// --- Ley 1581 (ADR 0024): SECOP marca como jurídica a quien firma con su cédula como NIT. Ninguna salida pública trae
// ese NIT ni el nombre. El criterio de este test es propio (no lee los patrones de PARAMETROS §18) para no validar la
// definición consigo misma: NIT con forma de cédula y nombre sin forma de sociedad = persona natural.
const SOCIEDAD = /s\.?a\.?s\b|ltda|\bs\.?a\b|consorcio|uni[oó]n temporal|fundaci|corporaci|asociaci|cooperativ|e\.s\.[ep]|\bcorp\b|\binc\b/i;
const pareceCedula = (nit: unknown, nombre: unknown) =>
  /^\d{6,10}$/.test(String(nit ?? "")) && !/^[89]\d{8,9}$/.test(String(nit)) && !SOCIEDAD.test(String(nombre ?? ""));

test("pareceCedula: cédula con nombre de persona sí; NIT de empresa, consorcio o vacío no", () => {
  assert.ok(pareceCedula("88229077", "PEDRO EJEMPLO PRUEBA"));
  assert.ok(pareceCedula("1126596164", "Ana Ejemplo"));
  assert.ok(!pareceCedula("900777444", "Prov SAS"));
  assert.ok(!pareceCedula("9007773337", "Prov 10"));
  assert.ok(!pareceCedula("000000000", "CONSORCIO EJEMPLO"));
  assert.ok(!pareceCedula("", "Persona natural"));
});

test("en vivo: ninguna fila pública trae la cédula ni el nombre de una persona natural (Ley 1581)", { skip: !vivo && "sin credenciales de ClickHouse" }, async () => {
  const d = await import("../lib/publico/datos.ts");
  const { leer } = await import("../lib/publico/ch.ts");
  const fuga = (f: Record<string, unknown>) =>
    pareceCedula(f.nit_proveedor, f.proveedor) || (f.proveedor === "Persona natural" &&
      (f.nit_proveedor !== "" || /proveedor \d{6,10}\b/i.test(JSON.stringify(f.condicion ?? f.desglose ?? ""))));
  // API: una página de cada vista pública, y los contratistas verificados con Croma (la fuga que dejaba v_auditoria_delta).
  const paginas = [
    (await d.auditoriaContratos(new URLSearchParams("limite=500"))).datos,
    (await d.auditoriaDelta(new URLSearchParams("limite=500"))).datos,
    (await d.auditoriaDelta(new URLSearchParams("limite=500&tipo=CONTRATISTA_AUDITADO"))).datos,
  ];
  for (const filas of paginas) assert.deepEqual(filas.filter(fuga), []);
  // Todo el universo, contado en ClickHouse con el mismo criterio (la API pagina y tiene tope de filas).
  const nit = `match(nit_proveedor, '^[0-9]{6,10}$') AND NOT match(nit_proveedor, '^[89][0-9]{8,9}$')
    AND NOT match(lower(proveedor), 's\\\\.?a\\\\.?s|ltda|consorcio|uni[oó]n temporal|fundaci|corporaci|asociaci|cooperativ|e\\\\.s\\\\.[ep]|\\\\bcorp\\\\b|\\\\binc\\\\b')`;
  const txt = `'proveedor [0-9]{6,10}\\\\b'`;
  const [r] = await leer<{ score: string; delta: string }>(`SELECT
    (SELECT countIf(${nit} OR (proveedor = 'Persona natural' AND nit_proveedor != '')
       OR (proveedor = 'Persona natural' AND arrayExists(x -> match(lower(x.condicion), ${txt}), desglose))) FROM v_score_contrato) AS score,
    (SELECT countIf(${nit} OR (proveedor = 'Persona natural' AND (nit_proveedor != '' OR match(lower(condicion), ${txt})))) FROM v_auditoria_delta) AS delta`);
  assert.equal(Number(r.score), 0, "v_score_contrato / /api/v1/contratos/auditoria");
  assert.equal(Number(r.delta), 0, "v_auditoria_delta / /api/v1/contratos/auditoria/delta");
  // El caso que encontró el jurado: SECOP lo marca persona jurídica y firma con su cédula.
  const [k] = await leer<{ id: string; doc: string }>(`SELECT id_contrato AS id, proveedor_id AS doc FROM v_score_contrato
    WHERE persona_natural = 0 AND persona_natural_efectiva = 1 AND n_hallazgos > 0 ORDER BY id_contrato LIMIT 1`);
  if (k) {
    const c = await d.auditoriaContrato(k.id);
    assert.equal(c.nit_proveedor, "");
    assert.equal(c.proveedor, "Persona natural");
    assert.ok(!JSON.stringify(c).includes(k.doc), "el documento no sale en ninguna columna ni en el desglose");
  }
});

test("ocultarPN: documento y nombre de una persona natural salen como «el contratista»; un NIT de empresa no se toca", () => {
  const pn = [{ documento: "88229077", nombre: "PEDRO EJEMPLO PRUEBA" }, { documento: "1116160348", nombre: "" }];
  assert.equal(ocultarPN("NIT 88229077 (PEDRO EJEMPLO PRUEBA): Dispara: matrícula CANCELADA", pn), "el contratista: Dispara: matrícula CANCELADA");
  assert.equal(ocultarPN("el proveedor 88229077 está NO_VALIDADO hoy", pn), "el contratista está NO_VALIDADO hoy");
  assert.equal(ocultarPN("la factura repite NIT 1116160348 + número FE-1", pn), "la factura repite el contratista + número FE-1");
  assert.equal(ocultarPN("comparte teléfono con proveedor NIT 88229077, NIT 900100002", pn),
    "comparte teléfono con el contratista, NIT 900100002");
  assert.equal(ocultarPN("Pedro Ejemplo Prueba firmó; total $882.290.770", pn), "el contratista firmó; total $882.290.770");
  assert.equal(ocultarPN("Factura FE-9 de 900100001 por $10", pn), "Factura FE-9 de 900100001 por $10");
});

// La compuerta en vivo (la fuga que encontró el jurado): /proveedores y /api/v1/emergencias/{id}/proveedores traían NIT y
// nombre sin mirar si era persona natural, y el motivo de D5 en el libro llevaba el NIT. Criterio propio (pareceCedula):
// cada documento con forma de cédula y nombre sin forma de sociedad de la tabla proveedores no puede aparecer en ninguna
// salida pública de su emergencia: proveedores, libro, alertas, auditoría ni PQR.
test("en vivo: /proveedores, el libro y las alertas de la compuerta no traen la cédula ni el nombre de una persona natural (Ley 1581)", { skip: !vivo && "sin credenciales de ClickHouse" }, async () => {
  const d = await import("../lib/publico/datos.ts");
  const { pqrPublicas } = await import("../lib/publico/pqr.ts");
  const { leer } = await import("../lib/publico/ch.ts");
  const crudos = (await leer<{ emergencia_id: string; nit: string; razon_social: string }>(
    `SELECT emergencia_id, nit, razon_social FROM proveedores FINAL`)).filter((p) => pareceCedula(p.nit, p.razon_social));
  const libro = await leer<{ emergencia_id: string; nit: string }>(
    `SELECT DISTINCT emergencia_id, proveedor_nit AS nit FROM eventos_libro WHERE proveedor_nit != ''`);
  // Un NIT del libro sin nombre solo cuenta como cédula si proveedores no lo da como empresa (p. ej. una unión temporal
  // con NIT corto, 00012354): si no, el test confunde el NIT de una UT con una cédula.
  const empresas = new Set((await leer<{ nit: string }>(`SELECT DISTINCT nit FROM proveedores FINAL`)).map((p) => p.nit)
    .filter((n) => !crudos.some((c) => c.nit === n)));
  const pn = [...crudos, ...libro.filter((x) => pareceCedula(x.nit, "") && !empresas.has(x.nit)).map((x) => ({ ...x, razon_social: "" }))];
  const em = new Set((await d.emergencias()).map((x) => String(x.id)));
  const fugas = (json: string, docs: typeof pn) => docs.flatMap((p) => [
    ...(new RegExp(`(^|[^\\d])${p.nit}([^\\d]|$)`).test(json) ? [p.nit] : []),
    ...(p.razon_social.length > 3 && json.toLowerCase().includes(p.razon_social.toLowerCase()) ? [p.razon_social] : []),
  ]);
  const sp = new URLSearchParams("limite=500");
  // Emergencias públicas con un proveedor persona natural, y siempre 'auditoria' (los contratistas verificados con Croma: ahí
  // están las cédulas reales; no se publica por /api/v1/emergencias, pero es la misma lectura).
  const revisadas = [...new Set([...pn.map((p) => p.emergencia_id).filter((e) => em.has(e)), "auditoria"])];
  for (const e of revisadas) {
    const publica = em.has(e);
    const prov = publica ? await d.proveedores(e) : await d.leerProveedores(e);
    const salidas: [string, unknown][] = [["proveedores", prov], ["alertas", publica ? await d.alertas(e, sp) : await d.leerAlertas(e, sp)]];
    if (publica) salidas.push(["libro", await d.libro(e, sp)], ["auditoria", await d.auditoria(e, sp)]);
    for (const [r, res] of salidas) assert.deepEqual(fugas(JSON.stringify(res), pn), [], `${e} ${r}`);
    assert.ok(prov.proveedores.every((p) => !pareceCedula(p.nit, p.razon_social)), `${e}: /proveedores con cédula`);
    for (const p of crudos.filter((x) => x.emergencia_id === e).slice(0, 3))
      await assert.rejects(d.leerProveedores(e, p.nit), /no existe/, "buscar por la cédula de una persona natural da 404");
  }
  // Todas las emergencias públicas: el libro (motivo y proveedor_nit, p. ej. el de D5) y /proveedores.
  for (const e of em) {
    if (e === d.OBSERVACION) continue;
    assert.deepEqual(fugas(JSON.stringify(await d.libro(e, sp)), pn), [], `${e} libro`);
    assert.deepEqual(fugas(JSON.stringify(await d.proveedores(e)), pn), [], `${e} proveedores`);
  }
  assert.deepEqual(fugas(JSON.stringify(await pqrPublicas(sp)), pn), [], "PQR públicas");
  // El caso del jurado existe en la base: sin personas naturales en proveedores el test no probaría nada.
  assert.ok(crudos.some((p) => p.emergencia_id === "auditoria"), "hay personas naturales en proveedores de 'auditoria'");
});

