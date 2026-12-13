// API pública: la redacción de PII y los límites. Correr: pnpm test.
// La parte "en vivo" consulta ClickHouse con el .env de la raíz; sin credenciales se salta.
import { test } from "node:test";
import assert from "node:assert/strict";
import { NOMBRE_PERMITIDO, PII_PROHIBIDA, SALIDA, persona, proyectar, textoS5, type Recurso } from "../lib/publico/redaccion.ts";
import { s5Publico, pagina, fecha, LIMITE_PAGINA_MAX } from "../lib/publico/datos.ts";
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
