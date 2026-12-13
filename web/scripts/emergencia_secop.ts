// Emergencia real del sismo armada con lo publicado en SECOP II, sin datos sintéticos.
//
// - Emergencia: id = hist_crisis_ambito, declaratoria = hist_crisis_desde (PARAMETROS §20), origen SECOP.
// - Contratos: v_contratos_std con es_crisis y en_ambito (marca de crisis de PARAMETROS §20), firmados por empresas
//   (sin personas naturales, Ley 1581) y con valor.
// - Financiadores: cada entidad contratante, con compromiso = lo que firmó en esos contratos; soporte = su contrato
//   más grande en SECOP. La ADICION pasa por la compuerta; la segunda firma es la del ordenador del gasto, que ya firmó
//   el contrato en SECOP (usuario secop-ii, APROBADOR solo en esta emergencia).
// - Pesos: la REPROGRAMACION inicial reparte el total según lo contratado por rubro (rubro_sugerido de la UNSPSC).
// - Proveedores: la validación de la auditoría con Croma/RUES (emergencia_id = 'auditoria'); sin ella, PENDIENTE.
// - Cada contrato entra como ASIGNACION por la compuerta, en orden de firma y SIN segunda firma: lo que la compuerta
//   detiene (CUPO, MONTO_MAX, PROVEEDOR, FIRMAS, D5, S9, S10) queda en el libro como RECHAZO con su regla.
//
// Uso (desde web/):  node scripts/emergencia_secop.ts       Lee ../.env o $ENV_FILE.
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
const { cliente } = await import("../lib/ch.ts");
const { registrar, simular } = await import("../lib/libro.ts");
const { pideFirma } = await import("../lib/compuerta.ts");

const c = cliente();
const sel = async <T>(query: string, query_params: Record<string, unknown> = {}) =>
  (await c.query({ query, query_params, format: "JSONEachRow" })).json<T>();
const ins = (table: string, values: Record<string, unknown>[]) =>
  c.insert({ table, values, format: "JSONEachRow", clickhouse_settings: { async_insert: 0 } });
const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");
const DIA = 86_400_000;

const prm = await sel<{ clave: string; t: string; v: number }>(
  `SELECT clave, valor_txt AS t, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3))
   WHERE clave IN ('hist_crisis_ambito', 'hist_crisis_desde', 'dias_inscripcion_temprana')`);
const P = Object.fromEntries(prm.map((r) => [r.clave, r]));
const id = P.hist_crisis_ambito?.t, desde = P.hist_crisis_desde?.t, temprana = P.dias_inscripcion_temprana?.v;
if (!id || !desde || temprana == null) throw new Error("faltan hist_crisis_ambito, hist_crisis_desde o dias_inscripcion_temprana");
if (Number((await sel<{ n: string }>("SELECT count() AS n FROM emergencias WHERE id = {id:String}", { id }))[0].n))
  throw new Error(`la emergencia ${id} ya existe`);

type Contrato = { id_contrato: string; nit_entidad: string; entidad: string; nit: string; proveedor: string; monto: string; rubro: string;
  fecha: string; url: string; objeto: string };
const contratos = (await sel<Contrato>(
  `SELECT id_contrato, nit_entidad_std AS nit_entidad, entidad_std AS entidad, proveedor_nit_std AS nit, proveedor, toString(valor) AS monto,
          rubro_sugerido AS rubro, toString(toDate(fecha_ref)) AS fecha, url, objeto
   FROM v_contratos_std
   WHERE es_crisis AND en_ambito AND persona_natural_efectiva = 0 AND valor > 0 AND proveedor_nit_std != '' AND nit_entidad_std != ''
   ORDER BY fecha_ref, id_contrato LIMIT 1 BY id_contrato`)).map((x) => ({ ...x, valor: Number(x.monto) }));
if (!contratos.length) throw new Error("no hay contratos del sismo en v_contratos_std");
const total = contratos.reduce((a, x) => a + Number(x.valor), 0);

const NOMBRES: Record<string, string> = {
  AGUA: "Agua y saneamiento", ALB: "Albergue y obras", SAL: "Salud", ALI: "Alimentacion", LOG: "Logistica y transporte",
  OTRO: "Otros bienes y servicios",
};
const porRubro = new Map<string, number>();
for (const x of contratos) porRubro.set(x.rubro, (porRubro.get(x.rubro) ?? 0) + Number(x.valor));
const rubros = [...porRubro.entries()].sort((a, b) => b[1] - a[1]);
const pesos = Object.fromEntries(rubros.map(([r, v]) => [r, Math.round((v / total) * 1_000_000)]));
pesos[rubros[0][0]] += 1_000_000 - Object.values(pesos).reduce((a, b) => a + b, 0);

await ins("emergencias", [{ id, nombre: "Sismo del 10 de agosto de 2026", declaratoria_ts: `${desde} 00:00:00.000`, origen: "SECOP", version: 1 }]);
await ins("rubros", rubros.map(([codigo], i) => ({ emergencia_id: id, codigo, nombre: NOMBRES[codigo] ?? codigo, asignable: 1, orden: i + 1, version: 1 })));
await ins("roles_asignados", [{ usuario_id: "secop-ii", nombre: "Ordenador del gasto (firma en SECOP II)", emergencia_id: id, rol: "APROBADOR",
  accion: "OTORGA", vigente_desde: ahora(), otorgado_por: "sistema", pin_hash: "",
  motivo: "Cada compromiso de esta emergencia ya lo firmó el ordenador del gasto de la entidad en un contrato publicado en SECOP II" }]);

type Entidad = { nit: string; nombre: string; monto: number; n: number; url: string; mayor: number };
const entidades = new Map<string, Entidad>();
for (const x of contratos) {
  const v = Number(x.valor), e = entidades.get(x.nit_entidad) ?? { nit: x.nit_entidad, nombre: x.entidad, monto: 0, n: 0, url: x.url, mayor: 0 };
  e.monto += v; e.n += 1;
  if (v > e.mayor) { e.mayor = v; e.url = x.url; }
  entidades.set(x.nit_entidad, e);
}
const actorDe = (nit: string) => `ent-${nit}`;
await ins("actores", [...entidades.values()].map((e) => ({ id: actorDe(e.nit), emergencia_id: id, nombre: e.nombre, tipo: "PUBLICO", nit: e.nit,
  rol: "financiador", compromiso_monto: e.monto, soporte_url: e.url, soporte_tipo: "CONTRATO_SECOP", estado: "VERIFICADO", version: 1 })));

await ins("eventos_libro", [{ id: `${id}:rep`, emergencia_id: id, rubro: "GLOBAL", tipo: "REPROGRAMACION", monto: 0, ts: ahora(), usuario: "sistema",
  motivo: "Distribucion segun lo contratado por rubro en SECOP II (UNSPSC)", pesos, aprobaciones: [] }]);

// Proveedores: la validación de la auditoría (Croma/RUES) con la fecha de su primer contrato del sismo como inscripción.
const primera = new Map<string, { fecha: string; nombre: string }>();
for (const x of contratos) if (!primera.has(x.nit)) primera.set(x.nit, { fecha: x.fecha, nombre: x.proveedor });
const auditados = await sel<Record<string, unknown> & { nit: string }>(
  `SELECT nit, argMax(razon_social, version) AS razon_social, argMax(fecha_matricula, version) AS fecha_matricula, argMax(ciiu, version) AS ciiu,
          argMax(direccion, version) AS direccion, argMax(municipio_dane, version) AS municipio_dane, argMax(estado_rues, version) AS estado_rues,
          argMax(ultimo_anio_renovado, version) AS ultimo_anio_renovado, toString(argMax(estado, version)) AS estado, argMax(score, version) AS score,
          argMax(evaluacion_id, version) AS evaluacion_id, argMax(rep_legal_pii_id, version) AS rep_legal_pii_id,
          argMax(contacto_pii_id, version) AS contacto_pii_id, argMax(vinculos, version) AS vinculos
   FROM proveedores WHERE emergencia_id = 'auditoria' AND nit IN {nits:Array(String)} GROUP BY nit`, { nits: [...primera.keys()] });
const porNit = new Map(auditados.map((a) => [a.nit, a]));
const declaratoria = Date.parse(`${desde}T00:00:00Z`);
await ins("proveedores", [...primera.entries()].map(([nit, { fecha, nombre }]) => {
  const tardia = (Date.parse(`${fecha}T00:00:00Z`) - declaratoria) / DIA > temprana ? 1 : 0;
  const base = porNit.get(nit) ?? { razon_social: nombre, estado: "PENDIENTE", score: 0, vinculos: [] };
  return { ...base, emergencia_id: id, nit, fecha_inscripcion: fecha, inscripcion_tardia: tardia, version: 1, usuario: "sistema" };
}));

const reglas = new Map<string, { n: number; monto: number }>();
const contar = (r: string, monto: number) => { const x = reglas.get(r) ?? { n: 0, monto: 0 }; x.n++; x.monto += monto; reglas.set(r, x); };

for (const e of entidades.values()) {
  const pedido = { emergencia_id: id, tipo: "ADICION" as const, id: `${id}:${actorDe(e.nit)}`, monto: e.monto, usuario: "sistema",
    actor_id: actorDe(e.nit), motivo: `${e.n} contrato(s) firmados por ${e.nombre} en SECOP II` };
  const s = await simular(pedido, c);
  const r = await registrar(!s.aceptado && pideFirma(s.regla) ? { ...pedido, aprobaciones: ["secop-ii"] } : pedido, c);
  if (!r.aceptado) throw new Error(`adición de ${e.nombre} rechazada: ${r.regla} ${r.motivo}`);
}

let i = 0;
for (const x of contratos) {
  const monto = Number(x.valor);
  const r = await registrar({ emergencia_id: id, tipo: "ASIGNACION", id: `${id}:${x.id_contrato}`, rubro: x.rubro, monto, proveedor_nit: x.nit,
    usuario: "secop-ii", actor_id: actorDe(x.nit_entidad), id_secop: x.id_contrato,
    motivo: `${x.id_contrato} · ${x.entidad} · firmado ${x.fecha} · ${x.objeto.replace(/\s+/g, " ").slice(0, 180)}` }, c);
  contar(r.aceptado ? "ACEPTADA" : r.regla, monto);
  if (++i % 25 === 0) console.log(`${i}/${contratos.length}`);
}
await c.close();

const mm = (n: number) => (n / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 0 });
console.log(`Emergencia ${id}: ${contratos.length} contratos, ${entidades.size} entidades, ${primera.size} contratistas (${porNit.size} validados), $${mm(total)} M`);
for (const [r, v] of [...reglas.entries()].sort((a, b) => b[1].n - a[1].n)) console.log(`  ${r.padEnd(10)} ${String(v.n).padStart(4)}  $${mm(v.monto)} M`);
