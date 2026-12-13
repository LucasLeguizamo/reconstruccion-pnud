// Escena de demo reproducible: crea una emergencia NUEVA por ensayo (no toca sismo-demo) y la deja lista para el guion
// de docs/PLAN.md §4. Cada ASIGNACION y ADICION pasa por la compuerta (registrar), así que cumple las invariantes y
// queda en el libro append-only con usuarios sembrados (coord1, aprob1). Solo la REPROGRAMACION inicial y las fichas
// (emergencia, rubros, actores, proveedores) se insertan directo, igual que db/semilla_demo.sql.
//
// Uso (desde web/):  node scripts/escena.ts [id]        (por defecto escena-AAAAMMDD-HHMMSS)
// Lee ../.env o $ENV_FILE. Imprime la URL del cuadre y el recorte que deja a SAL en SOBREGIRADO.
//
// Estado que deja, derivado de los parámetros vigentes (PARAMETROS §1, §2, §5), ningún umbral va aquí:
//   AGUA al umbral_bloqueo (BLOQUEADO) · SAL al umbral_critico (CRITICO) · ALB apenas por encima de umbral_alerta (un décimo del camino hasta
//   umbral_critico, ALERTA) · ALI con algo de uso (ABIERTO) · LOG y RES sin tocar (RES con saldo para absorber el recorte).
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
const { cliente } = await import("../lib/ch.ts");
const { registrar, simular, leerEstado } = await import("../lib/libro.ts");
const { pideFirma, semaforo, tope } = await import("../lib/compuerta.ts");

const pad = (n: number) => String(n).padStart(2, "0");
const d = new Date();
const id = process.argv[2] ?? `escena-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
if (!/^[a-z0-9][a-z0-9-]{2,60}$/.test(id)) throw new Error(`id de emergencia inválido: ${id}`);
const COORD = "coord1", APROB = "aprob1";
const DIA = 86_400_000;
const ts = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace("Z", "");
const dia = (ms: number) => new Date(ms).toISOString().slice(0, 10);

const c = cliente();
const existe = await c.query({ query: "SELECT count() AS n FROM emergencias WHERE id = {id:String}", query_params: { id }, format: "JSONEachRow" });
if (Number((await existe.json<{ n: string }>())[0].n)) throw new Error(`la emergencia ${id} ya existe: usá otro id`);

// Parámetros vigentes globales (única fuente de números).
const rs = await c.query({ query: `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = '*', a_fecha = now64(3))`, format: "JSONEachRow" });
const P = Object.fromEntries((await rs.json<{ clave: string; v: number }>()).map((r) => [r.clave, r.v]));
const RUBROS: [string, string, number, number][] = [
  ["AGUA", "Agua y saneamiento", 1, 1], ["ALB", "Albergue", 1, 2], ["SAL", "Salud", 1, 3],
  ["ALI", "Alimentacion", 1, 4], ["LOG", "Logistica y transporte", 1, 5], ["RES", "Reserva de contingencia", 0, 6],
];
const pesos = Object.fromEntries(RUBROS.map(([k]) => [k, Math.round(P[`peso_inicial_${k}`] * 1_000_000)]));
if (Object.values(pesos).reduce((a, b) => a + b, 0) !== 1_000_000) throw new Error("los pesos_inicial_* de PARAMETROS §1 no suman 100 %");

// Declaratoria en el pasado para que las inscripciones tempranas (≤ dias_inscripcion_temprana) ya hayan ocurrido.
const declaratoria = Date.now() - (P.dias_inscripcion_temprana + 10) * DIA;
const temprana = dia(declaratoria + 2 * DIA);
const tardia = dia(declaratoria + (P.dias_inscripcion_temprana + 5) * DIA);
const ins = (table: string, values: Record<string, unknown>[]) => c.insert({ table, values, format: "JSONEachRow", clickhouse_settings: { async_insert: 0 } });

await ins("emergencias", [{ id, nombre: `Escena de demo ${id}`, declaratoria_ts: ts(declaratoria), origen: "SIMULACION", version: 1 }]);
await ins("rubros", RUBROS.map(([codigo, nombre, asignable, orden]) => ({ emergencia_id: id, codigo, nombre, asignable, orden, version: 1 })));
const ACTORES = [ // 2.000 M = «Presupuesto inicial» de PARAMETROS §6 (demo)
  { id: "act-gob", nombre: "Gobernacion (sintetica)", tipo: "PUBLICO", compromiso_monto: 1_000_000_000, soporte_url: "cdp-001.pdf", soporte_tipo: "CDP" },
  { id: "act-priv", nombre: "Fundacion Privada (sintetica)", tipo: "PRIVADO", compromiso_monto: 600_000_000, soporte_url: "carta-002.pdf", soporte_tipo: "CARTA_COMPROMISO" },
  { id: "act-coop", nombre: "Cooperante (sintetico)", tipo: "COOPERANTE", compromiso_monto: 400_000_000, soporte_url: "convenio-003.pdf", soporte_tipo: "CONVENIO" },
];
await ins("actores", ACTORES.map((a) => ({ ...a, emergencia_id: id, nit: "", rol: "financiador", estado: "VERIFICADO", version: 1 })));
// Para el guion (PLAN §4, adición en vivo): un compromiso VERIFICADO que todavía no entró al total y uno ANUNCIADO (sin
// soporte), que la compuerta rechaza con regla ACTOR. No suman al total inicial.
await ins("actores", [
  { id: "act-ong", nombre: "ONG Socorro (sintetica)", tipo: "ONG", compromiso_monto: 500_000_000, soporte_url: "convenio-004.pdf", soporte_tipo: "CONVENIO", estado: "VERIFICADO" },
  { id: "act-anun", nombre: "Donante anunciado (sintetico)", tipo: "PRIVADO", compromiso_monto: 50_000_000_000_000, soporte_url: "", soporte_tipo: "", estado: "ANUNCIADO" },
].map((a) => ({ ...a, emergencia_id: id, nit: "", rol: "financiador", version: 1 })));
const PROV = [ // (nit, razón, matrícula, ciiu, inscripción, estado, score)
  ["900100001", "Carpas del Pacifico SAS (sintetica)", "2015-03-01", "1392", temprana, "VALIDADO", 0],
  ["900100002", "Agua Segura del Choco SAS (sintetica)", "2012-05-01", "3600", temprana, "VALIDADO", 15],
  ["900100005", "Insumos Medicos del Pacifico SAS (sintetica)", "2016-09-01", "4645", temprana, "VALIDADO", 0],
  ["900100003", "Importadora Rapida SAS (sintetica)", dia(Date.now() - 12 * DIA), "6201", tardia, "NO_VALIDADO", 90],
  // Sin asignaciones previas: la asignación de 10 M a ALB del guion no suma con nada en la ventana de D5.
  ["900100006", "Albergues Andinos SAS (sintetica)", "2014-02-01", "1392", temprana, "VALIDADO", 0],
  // Contratista REAL de la crisis (SECOP, empresa, no persona natural): su peor contrato, CO1.PCCNTR.10044137, está en
  // CRITICO 85 (A15, A21, A27). Sin asignaciones previas: lo único que lo detiene es S10 (ADR 0026), el historial.
  ["901655627", "ARQHOSP SAS", "2014-02-01", "4645", temprana, "VALIDADO", 0],
] as const;
await ins("proveedores", PROV.map(([nit, razon_social, m, ciiu, insc, estado, score]) => ({
  emergencia_id: id, nit, razon_social, fecha_matricula: m, ciiu, municipio_dane: "27001", estado_rues: "ACTIVA", ultimo_anio_renovado: new Date().getFullYear(),
  fecha_inscripcion: insc, inscripcion_tardia: insc === tardia ? 1 : 0, estado, score, vinculos: [], version: 1, usuario: "compras1" })));

// Pesos iniciales (REPROGRAMACION): el único evento que no pasa por evaluar() porque la compuerta no lo modela.
await ins("eventos_libro", [{ id: `${id}:rep`, emergencia_id: id, rubro: "GLOBAL", tipo: "REPROGRAMACION", monto: 0, ts: ts(Date.now()), usuario: COORD,
  motivo: "Distribucion inicial de PARAMETROS §1", pesos, aprobaciones: [] }]);

const motivos: Record<string, string> = { "act-gob": "Compromiso con CDP 001", "act-priv": "Carta de compromiso 002", "act-coop": "Convenio 003" };
for (const a of ACTORES) {
  const pedido = { emergencia_id: id, tipo: "ADICION" as const, id: `${id}:${a.id}`, monto: a.compromiso_monto, usuario: COORD, actor_id: a.id, motivo: motivos[a.id] };
  // Sobre adicion_monto_segunda_firma la compuerta pide la firma de aprob1 (PARAMETROS §8).
  const s = await simular(pedido, c);
  const r = await registrar(!s.aceptado && pideFirma(s.regla) ? { ...pedido, aprobaciones: [APROB] } : pedido, c);
  if (!r.aceptado) throw new Error(`adición rechazada: ${r.regla} ${r.motivo}`);
}

// Llena un rubro hasta `objetivo` (razón comprometido/tope) en asignaciones del máximo permitido por la compuerta.
async function llenar(rubro: string, nit: string, objetivo: number, motivo: string, redondear: "floor" | "ceil") {
  for (let i = 0; i < 100; i++) {
    const e = await leerEstado(c, id);
    const t = tope(e, rubro), comp = e.comprometido[rubro] ?? 0;
    const faltan = Math.min(t, Math[redondear](objetivo * t)) - comp;
    if (faltan <= 0) return;
    const monto = Math.min(faltan, Math.floor(t * e.prm.monto_max_temprano));
    const pedido = { emergencia_id: id, tipo: "ASIGNACION" as const, id: `${id}:${rubro}:${i}`, rubro, monto, proveedor_nit: nit, usuario: COORD, motivo };
    // Si la compuerta exige otra firma (uso ≥ umbral_critico o fraccionamiento D5 al mismo NIT), la da aprob1 con su
    // firma registrada en el evento.
    const s = await simular(pedido, c);
    const r = await registrar(!s.aceptado && pideFirma(s.regla) ? { ...pedido, aprobaciones: [APROB] } : pedido, c);
    if (!r.aceptado) throw new Error(`${rubro}: la compuerta rechazó ${monto}: ${r.regla} ${r.motivo}`);
  }
  throw new Error(`${rubro}: no llegó al objetivo en 100 asignaciones`);
}
const prm = (await leerEstado(c, id)).prm;
const alb = prm.umbral_alerta + (prm.umbral_critico - prm.umbral_alerta) / 10;
await llenar("AGUA", "900100002", prm.umbral_bloqueo, "Carrotanques y filtros", "ceil");
await llenar("SAL", "900100005", prm.umbral_critico, "Medicamentos y brigadas", "ceil");
await llenar("ALB", "900100001", alb, "Carpas y colchonetas", "floor");
await llenar("ALI", "900100001", prm.umbral_alerta / 2, "Mercados", "floor");

// Verificación: el estado es el prometido y el recorte de demo produce el momento del guion.
const e = await leerEstado(c, id);
const est = Object.fromEntries(Object.keys(e.pesos).map((r) => [r, semaforo(e, r)]));
const esperado: Record<string, string> = { AGUA: "BLOQUEADO", SAL: "CRITICO", ALB: "ALERTA", ALI: "ABIERTO", LOG: "ABIERTO", RES: "ABIERTO" };
for (const [r, s] of Object.entries(esperado)) if (est[r] !== s) throw new Error(`${r} quedó ${est[r]}, se esperaba ${s}`);
const RECORTE = 400_000_000; // recorte del guion (PLAN §4)
// El recorte consume la reserva: desde ADR 0008 lleva la segunda firma de aprob1 (aprobaciones_reserva).
const sim = await simular({ emergencia_id: id, tipo: "REDUCCION", id: `${id}:simul`, monto: RECORTE, usuario: COORD, actor_id: "act-coop",
  aprobaciones: [APROB], motivo: "simulación" }, c);
const sobregiros = sim.eventos.filter((v) => v.tipo === "SOBREGIRO").map((v) => v.rubro);
if (!sobregiros.includes("SAL")) throw new Error(`el recorte de ${RECORTE} no deja a SAL SOBREGIRADO (sobregiros: ${sobregiros.join(",") || "ninguno"})`);

// ── Ciclo de pago precargado para los ataques en vivo (PLAN §4) ─────────────────────────────────────────────
// Facturas reales de la compuerta (FACTURA/RECIBIDO pasan por registrar como compras2, receptor1 y pagador1) contra las
// dos primeras asignaciones de ALB. El catálogo con precio techo es global y viene de db/semilla_demo.sql.
const cat = await (await c.query({ query: "SELECT codigo, precio_techo AS techo FROM catalogo_items FINAL WHERE codigo IN ('CARPA_4P', 'COLCHONETA', 'KIT_COCINA') AND precio_techo IS NOT NULL", format: "JSONEachRow" })).json<{ codigo: string; techo: string }>();
if (cat.length < 3) throw new Error("falta el catálogo con precio techo: cargá db/apply.sh pnud db/semilla_demo.sql");
const techo = Object.fromEntries(cat.map((r) => [r.codigo, Number(r.techo)]));
// pagador1 también es RECEPTOR, solo en esta escena: así el ataque «quien recibe no paga» llega a la regla de
// separación de funciones (R1 de la compuerta) y no se queda en el control de rol.
await ins("roles_asignados", [{ usuario_id: "pagador1", nombre: "Elena Pagadora", emergencia_id: id, rol: "RECEPTOR", accion: "OTORGA",
  vigente_desde: ts(Date.now() - 60_000), otorgado_por: "sistema", motivo: "Escena de demo: rol doble para mostrar la separación de funciones", pin_hash: "" },
// Las facturas precargadas las carga compras2 (segundo REVISOR_COMPRAS, semilla de db/schema.sql): quien carga una factura
// no pide la resolución de su alerta (ADR 0008), así compras1 puede resolver FE-1090 en vivo. El rol se otorga también en
// la escena por si la base es anterior a la semilla de compras2 (sin PIN aquí: no inicia sesión en el guion).
  { usuario_id: "compras2", nombre: "Jorge Compras", emergencia_id: id, rol: "REVISOR_COMPRAS", accion: "OTORGA",
  vigente_desde: ts(Date.now() - 60_000), otorgado_por: "sistema", motivo: "Escena de demo: segundo revisor que carga las facturas precargadas", pin_hash: "" }]);
// coord1 también es REVISOR_COMPRAS solo en esta escena: propone la resolución del pago retenido (ADR 0007) sin ser
// quien cargó la factura; la segunda firma la da aprob1.
await ins("roles_asignados", [{ usuario_id: "coord1", nombre: "Ana Coordinadora", emergencia_id: id, rol: "REVISOR_COMPRAS", accion: "OTORGA",
  vigente_desde: ts(Date.now() - 60_000), otorgado_por: "sistema", motivo: "Escena de demo: propone la resolución de un pago retenido", pin_hash: "" }]);
const PROVEEDOR = "900100001", A0 = `${id}:ALB:0`, A1 = `${id}:ALB:1`;
const cicloOk = async (p: Record<string, unknown>) => {
  const r = await registrar({ emergencia_id: id, motivo: "escena de demo", ...p } as unknown as Parameters<typeof registrar>[0], c);
  if (!r.aceptado) throw new Error(`${p.tipo} ${p.factura_id}: la compuerta rechazó: ${r.regla} ${r.motivo}`);
};
const factura = (sufijo: string, asignacion_id: string, numero: string, item: string, cantidad: number, precio: number) => cicloOk({
  tipo: "FACTURA", id: `${id}:fac:${sufijo}`, factura_id: `${id}-${sufijo}`, asignacion_id, nit: PROVEEDOR, numero, cufe: `cufe-${id}-${numero}`,
  fecha_emision: dia(Date.now()), lineas: [{ linea: 1, item, cantidad, precio_unitario: precio }], usuario: "compras2" });
const recibido = (sufijo: string, cantidad: number, usuario: string) => cicloOk({
  tipo: "RECIBIDO", id: `${id}:rec:${sufijo}`, factura_id: `${id}-${sufijo}`, lugar: "Bodega municipal de Quibdó", municipio_dane: "27001",
  evidencia: "Firma de quien entrega · foto de demo", cantidades: { 1: cantidad }, usuario });
await factura("fe1001", A0, "FE-1001", "CARPA_4P", 20, techo.CARPA_4P); // sana: se paga en vivo; recargarla dispara D1/D2
await recibido("fe1001", 20, "receptor1");
const caro = Math.round((techo.CARPA_4P * 1.888) / 10_000) * 10_000; // carpas a +89 % sobre el techo: entra con alerta BLOQUEA y retiene el pago
await factura("fe1090", A0, "FE-1090", "CARPA_4P", 10, caro);
await recibido("fe1090", 10, "receptor1");
await factura("fe1100", A1, "FE-1100", "COLCHONETA", 100, techo.COLCHONETA); // sin recibido: pagarla viola la invariante 3
await factura("fe1200", A1, "FE-1200", "KIT_COCINA", 20, techo.KIT_COCINA); // la recibe pagador1, que luego intenta pagarla
await recibido("fe1200", 20, "pagador1");
await c.close();

const mm = (n: number) => (n / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 });
console.log(`Escena creada: ${id}  (total vigente $${mm(e.total)} M)`);
for (const r of Object.keys(e.pesos)) console.log(`  ${r.padEnd(5)} ${est[r].padEnd(11)} comprometido $${mm(e.comprometido[r] ?? 0)} M de tope $${mm(tope(e, r))} M`);
console.log(`Máximo por asignación (temprana): ${prm.monto_max_temprano * 100} % del tope del rubro`);
console.log(`Recorte del guion: $${mm(RECORTE)} M (act-coop) -> sobregiro en ${sobregiros.join(", ")}`);
console.log(`Adición del guion: act-anun (ANUNCIADO) -> ACTOR · act-ong $500 M -> pide segunda firma (aprob1) y reabre`);
console.log(`Asignación de 10 M a ALB del guion: con Albergues Andinos (900100006), sin asignaciones previas en la ventana de D5`);
console.log(`Abrir: http://localhost:3000/cuadre?e=${id}`);
console.log(`Ciclo de pago: http://localhost:3000/factura?e=${id}`);
console.log(`  pagar FE-1001 (pagador1) → pasa · cargar (compras1, asignación ${A0}) el CUFE cufe-${id}-FE-1001 con otro número → D1 · número FE-1001 con otro CUFE → D2`);
console.log(`  pagar FE-1090 → SOBREPRECIO (carpa a $${caro.toLocaleString("es-CO")}; techo $${techo.CARPA_4P.toLocaleString("es-CO")}) · pagar FE-1100 → I3 sin recibido`);
console.log(`  pagar FE-1200 con pagador1 (registró su recibido) → R1 · registrar recibido o pagar con receptor1/compras1 sin el rol → R1 por rol`);
