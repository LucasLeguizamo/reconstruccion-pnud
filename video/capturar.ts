// Captura REAL de la demo: ejecuta el guion de docs/SPEC.md §6 / docs/PLAN.md §4 contra la app (next dev) y una escena
// nueva de ClickHouse, con los usuarios demo (PIN 1234). Deja en captura/: PNG de cada momento y hechos.json con cada
// cifra y cada motivo tal como los dijo el sistema (el video los lee de ahí; nada se escribe a mano).
// Uso: BASE=http://localhost:3107 E=<emergencia> node capturar.ts   (lo orquesta grabar.sh)
import { chromium, type Page, type Locator } from "playwright-core";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";

const BASE = process.env.BASE ?? "http://localhost:3107";
const E = process.env.E ?? "";
if (!E) throw new Error("falta E (id de la escena)");
const OUT = resolve(import.meta.dirname, "captura");
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const PIN = "1234";

const hechos: Record<string, unknown> = { escena: E, base: BASE, grabado: new Date().toISOString() };
const guardar = () => writeFileSync(resolve(OUT, "hechos.json"), JSON.stringify(hechos, null, 2));

// Consulta directa a ClickHouse (HTTP) para fijar cifras y marcas de tiempo; nunca escribe.
async function ch(sql: string, params: Record<string, string> = {}): Promise<Record<string, unknown>[]> {
  const u = new URL(process.env.CLICKHOUSE_URL! + "/");
  u.searchParams.set("database", process.env.PNUD_DB ?? "pnud");
  u.searchParams.set("default_format", "JSONEachRow");
  for (const [k, v] of Object.entries(params)) u.searchParams.set(`param_${k}`, v);
  const auth = Buffer.from(`${process.env.CLICKHOUSE_USER}:${process.env.CLICKHOUSE_PASSWORD}`).toString("base64");
  const r = await fetch(u, { method: "POST", body: sql, headers: { Authorization: `Basic ${auth}` } });
  const t = await r.text();
  if (!r.ok) throw new Error(`ClickHouse: ${t}`);
  return t.trim() ? t.trim().split("\n").map((l) => JSON.parse(l)) : [];
}
const cuadre = (fecha?: string) => ch(`SELECT rubro, tope, comprometido, causado, pagado, disponible, sobregiro, uso_pct, estado FROM (${
  require_sql(fecha ? "02_cuadre_a_fecha" : "01_cuadre_actual")}) ORDER BY rubro`, fecha ? { emergencia_id: E, as_of: fecha } : { emergencia_id: E });
import { readFileSync } from "node:fs";
function require_sql(n: string) { return readFileSync(resolve(import.meta.dirname, `../db/queries/${n}.sql`), "utf8").replace(/;\s*$/, ""); }

const browser = await chromium.launch({ channel: "chrome" });
// 1280x720 a escala 1.5 = 1920x1080 reales, con la tipografía de la app agrandada 1,5x para que se lea proyectada.
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: "es-CO" });
await ctx.addInitScript(() => {
  const css = "nextjs-portal,[data-nextjs-dev-tools-button]{display:none!important}";
  const poner = () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); };
  if (document.head) poner(); else addEventListener("DOMContentLoaded", poner);
});
const p = await ctx.newPage();
p.setDefaultTimeout(30_000);
const cuad = `${BASE}/cuadre?e=${E}`;
const fact = `${BASE}/factura?e=${E}`;
let n = 0;
const foto = async (nombre: string, loc?: Page | Locator) => {
  const f = `${String(++n).padStart(2, "0")}-${nombre}.png`;
  await (loc ?? p).screenshot({ path: resolve(OUT, f) });
  console.log("  foto", f);
  return f;
};
const asentar = (ms = 900) => p.waitForTimeout(ms);

async function entrar(usuario: string, volver: string) {
  await p.goto(`${BASE}/login?volver=${encodeURIComponent(volver)}`);
  const tarjeta = p.locator("form", { has: p.locator(`input[name=usuario][value="${usuario}"]`) });
  await tarjeta.locator("input[type=password]").fill(PIN);
  await tarjeta.getByRole("button", { name: "Entrar" }).click();
  await p.waitForURL((u) => !u.pathname.startsWith("/login"));
  await asentar(1200);
}
async function elegir(caja: Locator, texto: RegExp | string) {
  await caja.click();
  await p.getByRole("option", { name: texto }).first().click();
  await asentar(200);
}
// Lee el aviso (toast) de la compuerta tal como se ve: título «Rechazado por X» / «Registrado en el libro» y su motivo.
async function aviso(): Promise<{ titulo: string; motivo: string; caja: { x: number; y: number; w: number; h: number } }> {
  const t = p.getByText(/^(Rechazado por|Registrado en el libro)/).first();
  await t.waitFor({ timeout: 15_000 }).catch(async (e) => { await p.screenshot({ path: resolve(OUT, "error.png") }); throw e; });
  await asentar(1500);
  const raiz = await t.evaluateHandle((el) => (el.closest("li,[role=status],[role=alert],[data-sonner-toast],[data-toast]") ?? el.parentElement!.parentElement!) as HTMLElement);
  const el = raiz.asElement()!;
  const bb = (await el.boundingBox())!;
  const lineas = (await el.innerText()).split("\n").map((x) => x.trim()).filter(Boolean);
  // caja en píxeles de la captura (CSS x escala); la usa componer.ts para recortar el aviso tal como se vio.
  const k = 1.5;
  return { titulo: lineas[0], motivo: lineas.slice(1).join(" "), caja: { x: bb.x * k, y: bb.y * k, w: bb.width * k, h: bb.height * k } };
}
async function llenar(loc: Locator, v: string) { await loc.fill(v); }
const seccionRubros = p.locator("section[aria-label=Rubros]");
const rubros = seccionRubros.locator("> div");
const tarjeta = (r: string) => rubros.filter({ hasText: new RegExp(`^${r} ·|${r} · `) }).first();
async function irTarjetas() { await rubros.first().scrollIntoViewIfNeeded(); await p.evaluate(() => scrollBy(0, -40)); await asentar(300); }
async function volverCuadre() { await p.goto(cuad); await asentar(1200); }
const asignarForm = () => p.locator("form", { has: p.getByRole("button", { name: /^Asignar$|Evaluando/ }) }).first();
async function asignar(rubro: string, monto: string, proveedor: RegExp = /Carpas del Pacifico/) {
  const f = asignarForm();
  await elegir(f.getByRole("combobox").nth(0), new RegExp(`^${rubro} ·`));
  await llenar(f.getByRole("textbox").first(), monto);
  await elegir(f.getByRole("combobox").nth(1), proveedor);
  await f.getByRole("button", { name: /^Asignar$/ }).click();
}
async function deslizar() {
  const pista = p.getByRole("slider", { name: /Desliza para/ });
  const pb = (await pista.boundingBox())!;
  const x0 = pb.x + 24, y0 = pb.y + pb.height / 2;
  await p.mouse.move(x0, y0); await p.mouse.down();
  await p.mouse.move(pb.x + pb.width - 8, y0, { steps: 30 });
  await p.mouse.up();
}

// ── 0. Antes: el cuadre de la escena y el reloj de ClickHouse ─────────────────────────────────────────────
hechos.cuadre_inicial = await cuadre();
await entrar("coord1", `/cuadre?e=${E}`);
await foto("cuadre-arriba");
await irTarjetas();
await foto("cuadre-tarjetas");
await foto("rubros-inicial", seccionRubros);
hechos.alb_antes = (await cuadre()).find((r) => r.rubro === "ALB");

// ── 1. Asignación sana: 10 M a Albergue ───────────────────────────────────────────────────────────────────
await volverCuadre();
await asignar("ALB", "10000000", /Albergues Andinos/);
hechos.asignacion_ok = await aviso();
await foto("asignacion-ok-aviso");
await volverCuadre();
await irTarjetas();
await foto("asignacion-ok-barra");
await foto("rubros-tras-asignacion", seccionRubros);
hechos.alb_despues = (await cuadre()).find((r) => r.rubro === "ALB");

// ── 2. Bloqueo por CUPO: 30 M a Agua (100 %) ─────────────────────────────────────────────────────────────
await volverCuadre();
await asignar("AGUA", "30000000");
hechos.bloqueo_cupo = await aviso();
await foto("bloqueo-cupo");

// ── 3. Más que el máximo por asignación: 60 M a Albergue ─────────────────────────────────────────────────
await volverCuadre();
await asignar("ALB", "60000000");
hechos.bloqueo_monto_max = await aviso();
await foto("bloqueo-monto-max");

// ── 4. Segunda firma: 10 M a Salud (pasaría a 98 %) ──────────────────────────────────────────────────────
await volverCuadre();
await asignar("SAL", "10000000");
const dialogo = p.getByRole("dialog");
await dialogo.waitFor();
await asentar(1200);
hechos.segunda_firma_pide = (await dialogo.innerText()).replace(/\s+/g, " ").trim();
await foto("segunda-firma-pide");
await elegir(dialogo.getByRole("combobox"), /Aprobador|aprob/i);
await dialogo.locator("input[type=password]").fill(PIN);
await asentar(300);
await foto("segunda-firma-firmando");
await dialogo.getByRole("button", { name: /Firmar y asignar/ }).click();
hechos.segunda_firma_ok = await aviso();
await foto("segunda-firma-aprobada");

// ── 4b. Del histórico a la compuerta (S10, ADR 0026): ARQHOSP SAS, contratista real de SECOP con un contrato CRITICO ──
await volverCuadre();
await asignar("ALB", "10000000", /ARQHOSP/);
const dlgS10 = p.getByRole("dialog");
await dlgS10.waitFor({ timeout: 15_000 }).catch(async (e) => { await p.screenshot({ path: resolve(OUT, "error.png") }); throw e; });
await asentar(1200);
hechos.s10_pide = (await dlgS10.innerText()).replace(/\s+/g, " ").trim();
await foto("s10-pide");
await elegir(dlgS10.getByRole("combobox"), /Aprobador|aprob/i);
await dlgS10.locator("input[type=password]").fill(PIN);
await asentar(300);
await foto("s10-firmando");
await dlgS10.getByRole("button", { name: /Firmar y asignar/ }).click();
hechos.s10_ok = await aviso();
await foto("s10-aprobada");
// Regla 5: el intento sin firma quedó como RECHAZO S10 antes de abrir el modal, y la asignación firmada lo referencia
// en su detalle (reenvio_de). Se lee el par: el rechazo y la asignación que lo resolvió con la segunda firma.
hechos.s10_rechazo = (await ch(`SELECT r.id AS id, r.regla AS regla, r.motivo AS motivo, a.id AS asignacion_id, a.aprobaciones AS aprobaciones
  FROM eventos_libro AS r
  INNER JOIN (SELECT id, aprobaciones, JSONExtractString(detalle, 'reenvio_de') AS de FROM eventos_libro
              WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND JSONHas(detalle, 'reenvio_de')) AS a ON a.de = r.id
  WHERE r.emergencia_id = {e:String} AND r.tipo = 'RECHAZO' AND r.regla = 'S10' ORDER BY r.ts DESC LIMIT 1`, { e: E }))[0];
if (!hechos.s10_rechazo) throw new Error("S10: no quedó el RECHAZO sin firma referenciado por la asignación firmada (regla 5)");
hechos.s10_gate = (await ch(readFileSync(resolve(import.meta.dirname, "../db/queries/45_gate_historial.sql"), "utf8").replace(/;\s*$/, ""), { emergencia_id: E }))[0];
await p.goto(`${BASE}/auditoria`); await asentar(1800);
{
  const t = p.getByText("Del histórico a la compuerta (S10)").first();
  await t.waitFor();
  await t.evaluate((el) => el.scrollIntoView({ block: "start" }));
  await p.evaluate(() => scrollBy(0, -24));
  await asentar(500);
  await foto("s10-auditoria");
}

// ── 5. Recorte de 400 M: los topes se recalculan, nada se cancela ─────────────────────────────────────────
await volverCuadre();
hechos.cuadre_antes_recorte = await cuadre();
hechos.ts_antes_recorte = ((await ch("SELECT toString(now64(3, 'UTC')) AS t"))[0] as { t: string }).t;
await asentar(1100);
await p.locator("form", { hasText: /Cambiar el total/ }).getByRole("textbox").nth(1).fill("El cooperante retira su compromiso");
await foto("recorte-antes");
await deslizar();
// Consumir la reserva exige segunda firma (PARAMETROS §2): aprob1 firma en el diálogo.
const dlgRe = p.getByRole("dialog");
await dlgRe.waitFor({ timeout: 8000 }).catch(async (e) => { await p.screenshot({ path: resolve(OUT, "error.png") }); throw e; });
await asentar(1200);
hechos.recorte_pide = (await dlgRe.innerText()).replace(/\s+/g, " ").trim();
await foto("recorte-pide-firma");
await elegir(dlgRe.getByRole("combobox"), /Aprobador|aprob/i);
await dlgRe.locator("input[type=password]").fill(PIN);
await asentar(300);
await dlgRe.getByRole("button", { name: /Firmar y registrar/ }).click();
hechos.recorte = await aviso();
await foto("recorte-aviso");
await volverCuadre();
hechos.cuadre_despues_recorte = await cuadre();
await irTarjetas();
await foto("recorte-tarjetas");
await foto("rubros-tras-recorte", seccionRubros);
await p.evaluate(() => scrollTo(0, 0));
await foto("recorte-total");
const cola = p.getByText(/sobregir/i).first();
await cola.scrollIntoViewIfNeeded().catch(() => {});

// ── 6. Adición inventada: un donante ANUNCIADO no reabre nada (ACTOR) ─────────────────────────────────────
await volverCuadre();
const formTotal = p.locator("form", { hasText: /Cambiar el total/ });
await formTotal.getByText("Adicionar", { exact: true }).click();
await asentar(500);
await elegir(formTotal.getByRole("combobox").first(), /Donante anunciado/);
await formTotal.getByRole("textbox").nth(0).fill("50000000");
await formTotal.getByRole("textbox").nth(1).fill("Aporte anunciado, sin soporte");
await deslizar();
hechos.adicion_actor = await aviso();
await foto("adicion-actor");

// ── 6b. Adición real de 500 M de un actor VERIFICADO: sobre 200 M pide segunda firma y reabre los rubros ──
await volverCuadre();
await formTotal.getByText("Adicionar", { exact: true }).click();
await asentar(500);
await elegir(formTotal.getByRole("combobox").first(), /ONG Socorro/);
await formTotal.getByRole("textbox").nth(0).fill("500000000");
await formTotal.getByRole("textbox").nth(1).fill("Nuevo aporte del cooperante");
await deslizar();
const dlgAd = p.getByRole("dialog");
await dlgAd.waitFor({ timeout: 8000 }).catch(async (e) => { await p.screenshot({ path: resolve(OUT, "error.png") }); throw e; });
await asentar(1200);
hechos.adicion_pide = (await dlgAd.innerText()).replace(/\s+/g, " ").trim();
await elegir(dlgAd.getByRole("combobox"), /aprob1|Aprobador/i);
await dlgAd.locator("input[type=password]").fill(PIN);
await asentar(300);
await foto("adicion-firmando");
await dlgAd.getByRole("button", { name: /Firmar y registrar/ }).click();
hechos.adicion = await aviso();
await foto("adicion-aviso");
await volverCuadre();
hechos.cuadre_despues_adicion = await cuadre();
await irTarjetas();
await foto("adicion-tarjetas");
await foto("rubros-tras-adicion", seccionRubros);

// ── 7. Factura y pago: sano, I3, D1, sobreprecio, R1 ─────────────────────────────────────────────────────
async function pagarFactura(num: RegExp) {
  await p.goto(fact); await asentar(1200);
  await p.getByText("3 · Pagar", { exact: true }).click();
  await asentar(400);
  const f = p.locator("form", { has: p.getByRole("button", { name: /^Girar$|Evaluando/ }) }).first();
  await elegir(f.getByRole("combobox"), num);
  await asentar(400);
  await foto("pago-formulario", f);
  await f.getByRole("button", { name: /^Girar$/ }).click();
  const a = await aviso();
  return a;
}
await entrar("pagador1", `/factura?e=${E}`);
await p.goto(fact); await asentar(1200);
await foto("factura-arriba");
await p.evaluate(() => scrollTo(0, document.body.scrollHeight / 2)); await asentar(300);
await foto("factura-tablas");
hechos.pago_sano = await pagarFactura(/FE-1001/);
await foto("pago-sano");
hechos.pago_sin_recibido = await pagarFactura(/FE-1100/);
await foto("pago-sin-recibido-I3");
hechos.pago_sobreprecio = await pagarFactura(/FE-1090/);
await foto("pago-sobreprecio");
hechos.pago_R1 = await pagarFactura(/FE-1200/);
await foto("pago-R1");
await p.goto(fact); await asentar(1500);
await p.getByRole("heading", { name: /Facturas de la emergencia/ }).evaluate((el) => el.scrollIntoView({ block: "start" }));
await asentar(500);
await foto("facturas-estado");

// D1: compras1 recarga el CUFE de FE-1001 con otro número
await entrar("compras1", `/factura?e=${E}`);
await p.goto(fact); await asentar(1200);
{
  const f = p.locator("form", { has: p.getByRole("button", { name: /Cargar factura/ }) }).first();
  const asignacionA0 = `${E}:ALB:0`;
  await elegir(f.getByRole("combobox").nth(0), new RegExp(asignacionA0.replace(/[:.]/g, "\\$&")));
  await f.locator("input[name=numero]").fill("FE-1001-B");
  await f.locator("input[name=cufe]").fill(`cufe-${E}-FE-1001`);
  await elegir(f.getByRole("combobox").nth(1), /Carpa/);
  await f.locator("input[name=cantidad_0]").fill("20");
  await f.locator("input[name=precio_0]").fill("980000");
  await asentar(300);
  await foto("duplicado-formulario", f);
  await f.getByRole("button", { name: /Cargar factura/ }).click();
  hechos.duplicado_D1 = await aviso();
  await foto("duplicado-D1");
}

// Recibido como acción: receptor1 registra la constancia de FE-1100 (la que no se podía pagar)
await entrar("receptor1", `/factura?e=${E}`);
await p.goto(fact); await asentar(1200);
await p.getByText("2 · Registrar recibido", { exact: true }).click();
await asentar(500);
{
  const f = p.locator("form", { has: p.getByRole("button", { name: /Registrar constancia/ }) }).first();
  await elegir(f.getByRole("combobox").first(), /FE-1100/);
  await f.getByLabel(/Dónde se recibió/).fill("Bodega municipal de Quibdó");
  await f.getByLabel(/Firma o referencia/).fill("Firma de quien entrega · acta 0045");
  await asentar(300);
  await foto("recibido-formulario", f);
  await f.getByRole("button", { name: /Registrar constancia/ }).click();
  // Al aceptarse, la factura sale de «pendientes de soporte» y el formulario se desmonta antes del aviso: la prueba es el libro y la tabla.
  await p.getByText(/No hay facturas aceptadas pendientes de soporte/).waitFor({ timeout: 20_000 });
  await asentar(800);
  hechos.recibido_ok = (await ch(`SELECT motivo, usuario FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECIBIDO' AND factura_id LIKE '%fe1100' ORDER BY ts DESC LIMIT 1`, { e: E }))[0];
  await foto("recibido-ok");
  await p.getByRole("heading", { name: /Facturas de la emergencia/ }).evaluate((el) => el.scrollIntoView({ block: "start" }));
  await asentar(500);
  await foto("recibido-tabla");
}

// Pago retenido con salida: coord1 (REVISOR_COMPRAS en la escena, no cargó la factura) propone, aprob1 firma, se libera
await entrar("coord1", `/factura?e=${E}`);
await p.goto(fact); await asentar(1500);
await p.locator("#retenidas").evaluate((el) => el.scrollIntoView({ block: "start" }));
await asentar(400);
{
  const card = p.locator("section[aria-labelledby=retenidas] div.rounded-2xl", { hasText: /FE-1090/ }).first();
  hechos.retenido_texto = (await card.innerText()).replace(/\s+/g, " ").trim();
  await card.getByLabel(/Justificación/).fill("Cotización de emergencia adjunta; precio de flete incluido");
  await asentar(300);
  await foto("retenido-antes");
  await card.getByRole("button", { name: /Resolver con dos firmas/ }).click();
  const dlg = p.getByRole("dialog");
  await dlg.waitFor({ timeout: 10_000 }).catch(async (e) => { await p.screenshot({ path: resolve(OUT, "error.png") }); throw e; });
  await asentar(1000);
  hechos.retenido_pide = (await dlg.innerText()).replace(/\s+/g, " ").trim();
  await elegir(dlg.getByRole("combobox"), /Aprobador|aprob/i);
  await dlg.locator("input[type=password]").fill(PIN);
  await asentar(300);
  await foto("retenido-firma");
  await dlg.getByRole("button", { name: /^Firmar$/ }).click();
  // Al resolverse, la tarjeta sale de «Pagos retenidos» y el formulario se desmonta antes del aviso: la prueba es el libro.
  await p.locator("#retenidas").waitFor({ state: "detached", timeout: 20_000 });
  await asentar(800);
  hechos.retenido_resuelto = (await ch(`SELECT motivo, usuario FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RESOLUCION' ORDER BY ts DESC LIMIT 1`, { e: E }))[0];
  await p.evaluate(() => scrollTo(0, 0)); await asentar(300);
  await foto("retenido-resuelto");
}
await entrar("pagador1", `/factura?e=${E}`);
hechos.pago_liberado = await pagarFactura(/FE-1090/);
await foto("pago-liberado");

// ── 7b. Proveedores: validación con RUES y SECOP vía Croma ──────────────────────────────────────────────
await entrar("compras1", `/proveedores?e=${E}`);
await p.goto(`${BASE}/proveedores?e=${E}`); await asentar(1500);
await foto("proveedores");

// ── 8. Lo que el sistema detuvo ──────────────────────────────────────────────────────────────────────────
await entrar("coord1", `/cuadre?e=${E}`);
await p.goto(cuad); await asentar(1500);
await p.locator("#detenido").evaluate((el) => el.scrollIntoView({ block: "start" }));
await p.evaluate(() => scrollBy(0, -10));
await asentar(400);
await foto("detenido");
hechos.detenido = await ch(`SELECT regla, count() AS n, sum(monto) AS monto FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' GROUP BY regla ORDER BY n DESC, regla`, { e: E });
hechos.cuadre_final = await cuadre();
hechos.libro_integridad = (await ch(`SELECT count() AS eventos, countIf(tipo = 'RECHAZO') AS rechazos, countIf(tipo = 'SOBREGIRO') AS sobregiros FROM eventos_libro WHERE emergencia_id = {e:String}`, { e: E }))[0];

// ── 9. Consulta de ClickHouse en vivo: cuadre a la fecha anterior al recorte ──────────────────────────────
hechos.cuadre_a_fecha = await cuadre(hechos.ts_antes_recorte as string);
hechos.cuadre_a_fecha_sql = readFileSync(resolve(import.meta.dirname, "../db/queries/02_cuadre_a_fecha.sql"), "utf8");

// ── 10. Transparencia: /pildoras y la API pública ────────────────────────────────────────────────────────
await p.goto(`${BASE}/pildoras`); await asentar(1500);
await foto("pildoras");
const api = await (await fetch(`${BASE}/api/v1/emergencias/${E}/cuadre`)).json();
hechos.api_cuadre = { ruta: `/api/v1/emergencias/${E}/cuadre`, json: api };
await p.goto(`${BASE}/api/v1/emergencias/${E}/cuadre`); await asentar(600);
await foto("api-publica");

guardar();
await browser.close();
console.log("listo:", OUT);
