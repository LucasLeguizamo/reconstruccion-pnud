// Muestra acotada de Croma para el histórico (docs/HISTORICO.md §5). Usa consultar() de lib/croma/proveedor.ts:
// caché en croma_cache, tope de créditos y cada intento en croma_llamadas (motivo = 'historico: ...').
// El presupuesto de ESTA corrida es hist_croma_presupuesto (PARAMETROS §20); además rige croma_creditos_tope_demo (§11).
// Si el motivo empieza por «procesos» (muestra de adjudicatarios de los procesos del SNGRD, HISTORICO §10, ADR 0016) el
// presupuesto es hist_procesos_croma_presupuesto y se cuentan solo las llamadas con ese motivo.
//
// Uso (desde web/):  node scripts/historico_croma.ts <endpoint> '<json body>' [motivo]
//   node scripts/historico_croma.ts funcion-publica/norm '{"norm_id":"280116"}' "historico: ambito del Decreto 1261"
// Imprime la respuesta (data) como JSON en stdout; créditos gastados en stderr.
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
const { cliente } = await import("../lib/ch.ts");
const { consultar } = await import("../lib/croma/proveedor.ts");
const { cost } = await import("../lib/croma/cliente.ts");
const { ruta } = await import("../lib/croma/senales.ts");

const [endpoint, cuerpo, motivoArg = "historico"] = process.argv.slice(2);
const esProcesos = motivoArg.startsWith("procesos");
const motivo = esProcesos || motivoArg.startsWith("historico") ? motivoArg : `historico: ${motivoArg}`;
const clavePresupuesto = esProcesos ? "hist_procesos_croma_presupuesto" : "hist_croma_presupuesto";
const prefijo = esProcesos ? "procesos" : "historico";
if (!endpoint || !cuerpo) throw new Error("uso: historico_croma.ts <endpoint> '<json>' [motivo]");
const body = JSON.parse(cuerpo) as Record<string, unknown>;
const c = cliente();

const prm = await (await c.query({
  query: `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3))
          WHERE clave IN ('${clavePresupuesto}', 'croma_creditos_tope_demo', 'croma_cache_ttl_horas')`,
  format: "JSONEachRow",
})).json<{ clave: string; v: number }>();
const p = Object.fromEntries(prm.map((r) => [r.clave, r.v]));
const presupuesto = p[clavePresupuesto];
if (presupuesto === undefined) throw new Error(`falta ${clavePresupuesto} en parametros (aplicar db/schema.sql)`);

// Gastado con este presupuesto hasta ahora (todas las corridas): no se pasa de él.
const [g] = await (await c.query({
  query: `SELECT toFloat64(sum(creditos)) AS s FROM croma_llamadas WHERE motivo LIKE '${prefijo}%'`, format: "JSONEachRow",
})).json<{ s: number }>();
const costo = cost(ruta(endpoint), body);
if (g.s + costo > presupuesto) {
  console.error(`no se llama: ${prefijo} ya gastó ${g.s} y esta consulta cuesta ${costo} (tope ${clavePresupuesto} = ${presupuesto})`);
  process.exit(2);
}
const r = await consultar(c, endpoint, body, {
  emergencia_id: "historico", motivo,
  ttl_horas: p.croma_cache_ttl_horas, tope: p.croma_creditos_tope_demo,
});
if (!r.ok) { console.error(r.motivo); process.exit(1); }
console.error(`${endpoint}: ${r.fuente}, ${r.creditos} créditos (${prefijo} acumulado ${g.s + r.creditos} de ${presupuesto})`);
console.log(JSON.stringify(r.data));
await c.close();
