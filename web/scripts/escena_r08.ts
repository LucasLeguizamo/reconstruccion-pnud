// Escena de la spec v2 (ADR 0029, PARAMETROS §25): emergencia con rubros R01–R08, sin reserva, lista para la demo
// de 2 minutos. Como db/escena.sh: cada ADICION, ASIGNACION, FACTURA y RECIBIDO pasa por la compuerta (registrar);
// solo las fichas (emergencia, rubros, actores, proveedores, catálogo faltante, convocatorias, solicitudes,
// donaciones y contratos observados sintéticos) se insertan directo. Datos sintéticos, ningún NIT real.
//
// Uso (desde web/):  node scripts/escena_r08.ts [id]     (por defecto r08-AAAAMMDD-HHMMSS)
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
const { cliente } = await import("../lib/ch.ts");
const { registrar, simular, leerEstado } = await import("../lib/libro.ts");
const { pideFirma, semaforo, tope } = await import("../lib/compuerta.ts");

const pad = (n: number) => String(n).padStart(2, "0");
const d = new Date();
const id = process.argv[2] ?? `r08-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(id)) throw new Error(`id de emergencia inválido: ${id}`);
const COORD = "coord1", APROB = "aprob1", CONTRATISTA = "contratista1", COMPRAS = "compras1", RECEPTOR = "receptor1";
const DIA = 86_400_000;
const ts = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "");
const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const c = cliente();
const ins = (table: string, values: Record<string, unknown>[]) => c.insert({ table, values, format: "JSONEachRow", clickhouse_settings: { async_insert: 0 } });
const sel = async <T>(query: string, query_params: Record<string, unknown> = {}) =>
  (await c.query({ query, query_params, format: "JSONEachRow" })).json<T>();

if (Number((await sel<{ n: string }>("SELECT count() AS n FROM emergencias WHERE id = {id:String}", { id }))[0].n))
  throw new Error(`la emergencia ${id} ya existe: usá otro id`);
const P = Object.fromEntries((await sel<{ clave: string; v: number }>(
  "SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = '*', a_fecha = now64(3))")).map((r) => [r.clave, r.v]));

// Pesos de PARAMETROS §25 «Plantilla de rubros R01–R08» (ppm). La tabla del md es la fuente; esta es su copia.
const RUBROS: [string, string, number][] = [
  ["R01", "Proteccion", 310_000], ["R02", "Alimentacion", 180_000], ["R03", "Salud", 170_000], ["R04", "Agua y saneamiento (WASH)", 130_000],
  ["R05", "Educacion", 90_000], ["R06", "Albergues", 60_000], ["R07", "Coordinacion", 40_000], ["R08", "Asistencia monetaria", 20_000],
];
const pesos = Object.fromEntries(RUBROS.map(([k, , p]) => [k, p]));
if (Object.values(pesos).reduce((a, b) => a + b, 0) !== 1_000_000) throw new Error("los pesos R01–R08 no suman 100 %");

const declaratoria = Date.now() - (P.dias_inscripcion_temprana - 8) * DIA; // inscripción temprana todavía abierta
const temprana = dia(declaratoria + 1 * DIA);
await ins("emergencias", [{ id, nombre: `Lluvias La Mojana 2026 · demo PNUD/UNGRD (${id}, sintetica)`, declaratoria_ts: ts(declaratoria), origen: "SIMULACION", version: 1 }]);
await ins("rubros", RUBROS.map(([codigo, nombre], i) => ({ emergencia_id: id, codigo, nombre, asignable: 1, orden: i + 1, version: 1 })));
// Sin reserva en esta emergencia (§25): override de rubro_reserva vacío, versión mayor que la global.
const v = await sel<{ v: number }>("SELECT max(version) AS v FROM parametros WHERE clave = 'rubro_reserva'");
await ins("parametros", [{ emergencia_id: id, clave: "rubro_reserva", valor_num: 0, valor_txt: "", unidad: "", version: Number(v[0]?.v ?? 1) + 1,
  vigente_desde: ts(declaratoria - DIA), usuario: "sistema", motivo: "Emergencia R01-R08 sin rubro de reserva (PARAMETROS §25)", fuente: "PARAMETROS.md §25" }]);

// Actores: 10.000 M verificados. El NIT del público identifica a la entidad para la sincronización con SECOP.
const ACTORES = [
  { id: "act-ungrd", nombre: "UNGRD (sintetica)", tipo: "PUBLICO", nit: "899999001", compromiso_monto: 6_000_000_000, soporte_url: "cdp-r08-001.pdf", soporte_tipo: "CDP" },
  { id: "act-pnud", nombre: "PNUD (sintetico)", tipo: "COOPERANTE", nit: "", compromiso_monto: 3_000_000_000, soporte_url: "convenio-r08-002.pdf", soporte_tipo: "CONVENIO" },
  { id: "act-gob", nombre: "Gobernacion de Sucre (sintetica)", tipo: "PUBLICO", nit: "899999002", compromiso_monto: 1_000_000_000, soporte_url: "cdp-r08-003.pdf", soporte_tipo: "CDP" },
];
await ins("actores", ACTORES.map((a) => ({ ...a, emergencia_id: id, rol: "financiador", estado: "VERIFICADO", version: 1 })));

const PROV: [string, string, string, string, string, number][] = [ // nit, razón, matrícula, ciiu, estado, score
  ["900123456", "Agua Vital SAS (sintetica)", "2012-03-15", "3600", "VALIDADO", 0],
  ["901234567", "Suministros Express SAS (sintetica)", "2024-05-20", "4690", "VALIDADO_CON_ALERTA", 35],
  ["800987654", "Salud Total SA (sintetica)", "2010-11-02", "8610", "VALIDADO", 0],
  ["900543210", "Educando Futuro SAS (sintetica)", "2018-09-10", "8559", "VALIDADO", 0],
  ["900111222", "Carpas y Refugios del Caribe SAS (sintetica)", "2014-02-01", "1392", "VALIDADO", 0],
  ["901999888", "Distribuciones Rapidas del Sur SAS (sintetica)", "2026-10-01", "4690", "NO_VALIDADO", 100],
  ["902555444", "Logistica Express Ya SAS (sintetica)", "2019-06-01", "4923", "PENDIENTE", 0],
];
await ins("proveedores", PROV.map(([nit, razon_social, m, ciiu, estado, score]) => ({
  emergencia_id: id, nit, razon_social, fecha_matricula: m, ciiu, municipio_dane: "70215", estado_rues: nit === "902555444" ? "SUSPENDIDA" : "ACTIVA", ultimo_anio_renovado: new Date().getFullYear(),
  fecha_inscripcion: temprana, inscripcion_tardia: 0, estado, score, vinculos: [], version: 1, usuario: COMPRAS })));

// Catálogo: los ítems que falten (el de semilla_demo.sql es global; acá se suman los de R01–R08).
const CATALOGO: [string, string, string, string, string, number][] = [
  ["BOLSA_AGUA", "Bolsa de agua potable 6 L", "R04", "unidad", "50202301", 6500], ["FILTRO_AGUA", "Filtro de agua familiar", "R04", "unidad", "40161500", 260000],
  ["MERCADO", "Mercado familiar 15 dias", "R02", "kit", "50192100", 180000], ["KIT_PAUX", "Kit de primeros auxilios", "R03", "kit", "42172000", 95000],
  ["CARPA_4P", "Carpa familiar 4 personas", "R06", "unidad", "56101500", 980000], ["KIT_ESCOLAR", "Kit escolar basico", "R05", "kit", "44121600", 85000],
];
const hay = new Set((await sel<{ codigo: string }>("SELECT codigo FROM catalogo_items FINAL")).map((x) => x.codigo));
const faltan = CATALOGO.filter(([k]) => !hay.has(k));
if (faltan.length) await ins("catalogo_items", faltan.map(([codigo, nombre, rubro, unidad, unspsc_code, precio_techo]) => ({ codigo, nombre, rubro, unidad, unspsc_code,
  precio_techo, techo_responsable: "compras1 (REVISOR_COMPRAS, demo)", techo_soporte: "DEMO: techo sintetico", techo_vigente_desde: "2026-01-01",
  techo_vigente_hasta: "2027-12-31", alias: [], embedding: [], version: 1 })));

await ins("eventos_libro", [{ id: `${id}:rep`, emergencia_id: id, rubro: "GLOBAL", tipo: "REPROGRAMACION", monto: 0, ts: ts(declaratoria + DIA), usuario: COORD,
  motivo: "Distribucion inicial R01-R08 (PARAMETROS §25)", pesos, aprobaciones: [], detalle: JSON.stringify({ pesos_base: pesos }) }]);

async function porCompuerta(pedido: Parameters<typeof registrar>[0], firmante = APROB) {
  const s = await simular(pedido, c);
  const r = await registrar(!s.aceptado && pideFirma(s.regla) ? { ...pedido, aprobaciones: [firmante] } as typeof pedido : pedido, c);
  if (!r.aceptado) throw new Error(`${pedido.tipo} ${pedido.id} rechazado: ${r.regla} ${r.motivo}`);
  return r;
}
for (const a of ACTORES)
  await porCompuerta({ emergencia_id: id, tipo: "ADICION", id: `${id}:${a.id}`, monto: a.compromiso_monto, usuario: COORD, actor_id: a.id, motivo: `Compromiso ${a.soporte_tipo} ${a.soporte_url}` });

// Asignaciones (las de §9.3 de la spec): R04 aprobada a Agua Vital; R06 Albergues lleno hasta el bloqueo; R03 al crítico.
await porCompuerta({ emergencia_id: id, tipo: "ASIGNACION", id: `${id}:R04:agua`, rubro: "R04", monto: 18_500_000, proveedor_nit: "900123456",
  usuario: CONTRATISTA, motivo: "Bolsas de agua potable para 3 veredas", id_secop: "SINT-CO1.PCCNTR.0001" });
async function llenar(rubro: string, nit: string, objetivo: number, motivo: string) {
  for (let i = 0; i < 100; i++) {
    const e = await leerEstado(c, id);
    const t = tope(e, rubro), comp = e.comprometido[rubro] ?? 0;
    const falta = Math.min(t, Math.ceil(objetivo * t)) - comp;
    if (falta <= 0) return;
    await porCompuerta({ emergencia_id: id, tipo: "ASIGNACION", id: `${id}:${rubro}:${i}`, rubro, monto: Math.min(falta, Math.floor(t * e.prm.monto_max_temprano)),
      proveedor_nit: nit, usuario: COORD, motivo });
  }
}
const e0 = await leerEstado(c, id);
await llenar("R06", "900111222", e0.prm.umbral_bloqueo, "Carpas y kits de albergue");
await llenar("R03", "800987654", e0.prm.umbral_critico, "Medicamentos y brigadas");
await porCompuerta({ emergencia_id: id, tipo: "ASIGNACION", id: `${id}:R02:express`, rubro: "R02", monto: 12_700_000, proveedor_nit: "901234567",
  usuario: COORD, motivo: "Mercados familiares (proveedor validado con alerta)" });

// Factura sana con recibido (R04) por la compuerta: carga compras1, recibe receptor1.
const cufe = `CUFE${id.replace(/-/g, "").toUpperCase()}AGUA0001VALIDO000000`;
await porCompuerta({ emergencia_id: id, tipo: "FACTURA", id: `${id}:fac1`, factura_id: `${id}:FE-2001`, asignacion_id: `${id}:R04:agua`, nit: "900123456",
  numero: "FE-2001", cufe, sha256: "", fecha_emision: dia(Date.now()), lineas: [{ linea: 1, item: "BOLSA_AGUA", cantidad: 2000, precio_unitario: 6500 }],
  usuario: COMPRAS, motivo: "Factura FE-2001" });
await porCompuerta({ emergencia_id: id, tipo: "RECIBIDO", id: `${id}:rec1`, factura_id: `${id}:FE-2001`, lugar: "Vereda El Torno, Majagual",
  municipio_dane: "70429", evidencia: "acta-entrega-0001.pdf", cantidades: { 1: 2000 }, usuario: RECEPTOR, motivo: "Constancia de recibido" });

// Convocatorias abiertas, postulaciones y solicitudes (una similar a una compra previa, para el Caso 2).
const hoy = dia(Date.now());
await ins("convocatorias", [
  { id: `${id}:conv-agua`, emergencia_id: id, version: 1, estado: "ABIERTA", rubro: "R04", objeto: "Suministro de agua potable en bolsa de 6 litros para familias damnificadas",
    unspsc: "50202301", items: ["BOLSA_AGUA"], municipio_dane: "70429", presupuesto_ref: 40_000_000, cierra: dia(Date.now() + 10 * DIA), usuario: COORD },
  { id: `${id}:conv-mercados`, emergencia_id: id, version: 1, estado: "ABIERTA", rubro: "R02", objeto: "Mercados familiares para 15 días",
    unspsc: "50192100", items: ["MERCADO"], municipio_dane: "70429", presupuesto_ref: 60_000_000, cierra: dia(Date.now() + 5 * DIA), usuario: COORD },
  { id: `${id}:conv-escolar`, emergencia_id: id, version: 1, estado: "ABIERTA", rubro: "R05", objeto: "Kits escolares para niños y niñas en albergues",
    unspsc: "44121600", items: ["KIT_ESCOLAR"], municipio_dane: "70429", presupuesto_ref: 25_000_000, cierra: dia(Date.now() + 7 * DIA), usuario: COORD },
]);
await ins("postulaciones", [
  { id: `${id}:post-1`, emergencia_id: id, convocatoria_id: `${id}:conv-agua`, proveedor_nit: "900123456", objeto: "6.000 bolsas de agua de 6 L entregadas en 3 veredas", monto: 36_000_000, usuario: "proveedor1" },
  { id: `${id}:post-2`, emergencia_id: id, convocatoria_id: `${id}:conv-agua`, proveedor_nit: "901234567", objeto: "6.000 bolsas de agua de 6 L", monto: 58_000_000, usuario: "proveedor2" },
  { id: `${id}:post-3`, emergencia_id: id, convocatoria_id: `${id}:conv-agua`, proveedor_nit: "901999888", objeto: "6.000 bolsas de agua", monto: 30_000_000, usuario: "sistema" },
]);
await ins("solicitudes_gasto", [
  { id: `${id}:sol-1`, emergencia_id: id, version: 1, estado: "PENDIENTE", rubro: "R04", objeto: "Suministro de agua potable en bolsas de 6 litros para familias damnificadas",
    unspsc: "50202301", items: ["BOLSA_AGUA"], municipio_dane: "70429", monto: 19_000_000, proveedor_nit: "900123456", convocatoria_id: `${id}:conv-agua`,
    postulacion_id: `${id}:post-1`, solicitante: CONTRATISTA, entidad: "OPERADOR_MOJANA", motivo: "Segunda entrega de agua", usuario: CONTRATISTA },
  { id: `${id}:sol-2`, emergencia_id: id, version: 1, estado: "PENDIENTE", rubro: "R06", objeto: "Carpas familiares adicionales para albergue temporal",
    unspsc: "56101500", items: ["CARPA_4P"], municipio_dane: "70429", monto: 30_000_000, proveedor_nit: "900111222", solicitante: CONTRATISTA,
    entidad: "OPERADOR_MOJANA", motivo: "Ampliación del albergue (el rubro está bloqueado: la compuerta lo rechazará)", usuario: CONTRATISTA },
]);
// La compra previa de agua (para comparar): la asignación de R04 de arriba como solicitud ya ASIGNADA.
await ins("solicitudes_gasto", [{ id: `${id}:sol-0`, emergencia_id: id, version: 1, estado: "ASIGNADA", rubro: "R04",
  objeto: "Suministro de agua potable en bolsa de 6 litros para familias damnificadas", unspsc: "50202301", items: ["BOLSA_AGUA"], municipio_dane: "70429",
  monto: 18_500_000, proveedor_nit: "900123456", solicitante: CONTRATISTA, entidad: "OPERADOR_MOJANA", decisor: COORD, justificacion: "Necesidad verificada",
  evidencia: "acta-necesidad-0001.pdf", asignacion_id: `${id}:R04:agua`, id_secop: "SINT-CO1.PCCNTR.0001", motivo: "Primera entrega de agua", usuario: CONTRATISTA, ts: ts(Date.now() - 5 * DIA) }]);

await ins("donaciones", [
  { id: `${id}:don-1`, emergencia_id: id, version: 1, estado: "ANUNCIADA", actor_id: `${id}:don-esperanza`, donante: "Fundacion Esperanza (sintetica)", donante_nit: "900777111",
    monto: 50_000, moneda: "USD", tasa_cop: 4000, monto_cop: 200_000_000, destino_rubro: "R04", usuario: COORD, motivo: "Anuncio por correo del donante" },
  { id: `${id}:don-2`, emergencia_id: id, version: 1, estado: "ANUNCIADA", actor_id: `${id}:don-offshore`, donante: "Inversiones Offshore Ltd (sintetica)", donante_nit: "999000111",
    monto: 300_000_000, moneda: "COP", tasa_cop: 1, monto_cop: 300_000_000, destino_rubro: "R06", usuario: COORD, motivo: "Anuncio en prensa" },
]);
await ins("actores", [
  { id: `${id}:don-esperanza`, emergencia_id: id, nombre: "Fundacion Esperanza (sintetica)", tipo: "ONG", nit: "900777111", rol: "donante", compromiso_monto: 200_000_000, estado: "ANUNCIADO", version: 1 },
  { id: `${id}:don-offshore`, emergencia_id: id, nombre: "Inversiones Offshore Ltd (sintetica)", tipo: "PRIVADO", nit: "999000111", rol: "donante", compromiso_monto: 300_000_000, estado: "ANUNCIADO", version: 1 },
]);

// Contratos observados sintéticos de la entidad UNGRD (para «sincronizar ahora»): uno conciliado, uno no registrado y uno con otro valor.
await ins("contratos_observados", [
  ["SINT-CO1.PCCNTR.0001", "900123456", "Agua Vital SAS (sintetica)", 18_500_000, "50202301", "Suministro de agua potable en bolsa"],
  ["SINT-CO1.PCCNTR.0002", "901999888", "Distribuciones Rapidas del Sur SAS (sintetica)", 45_000_000, "50192100", "Mercados familiares"],
  ["SINT-CO1.PCCNTR.0003", "900543210", "Educando Futuro SAS (sintetica)", 9_000_000, "44121600", "Kits escolares"],
].map(([id_contrato, nit, razon, valor, unspsc, objeto]) => ({ id_contrato, nit_entidad: "899999001", entidad: "UNGRD (sintetica)", departamento: "Sucre",
  ciudad: "Majagual", estado_contrato: "En ejecución", tipo_de_contrato: "Suministro", justificacion: "Urgencia manifiesta", unspsc, objeto,
  fecha_firma: ts(Date.now() - 2 * DIA), persona_natural: 0, proveedor_id: nit, proveedor: razon, valor, fuente: "SINTETICO_DEMO" })));

const e = await leerEstado(c, id);
const est = Object.fromEntries(Object.keys(e.pesos).map((r) => [r, semaforo(e, r)]));
if (est.R06 !== "BLOQUEADO" || est.R03 !== "CRITICO") throw new Error(`estado inesperado: ${JSON.stringify(est)}`);
console.log(`Escena ${id} lista. Total vigente $${e.total.toLocaleString("es-CO")}. Semáforo: ${JSON.stringify(est)}`);
console.log(`Hoy ${hoy}. Abrí: /transparencia?e=${id} · /tenant/panel?e=${id} · /contractors?e=${id} · /providers?e=${id}`);
console.log(`Ingresos (PIN 1234): coord1 / aprob1 (PNUD), aprob2 (UNGRD), compras1, contratista1, proveedor1, control1. CUFE de FE-2001: ${cufe}`);
