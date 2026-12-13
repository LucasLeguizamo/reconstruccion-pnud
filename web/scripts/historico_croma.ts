// Muestra acotada de Croma para el histórico (docs/HISTORICO.md §5). Usa consultar() de lib/croma/proveedor.ts:
// caché en croma_cache, tope de créditos y cada intento en croma_llamadas (motivo = 'historico: ...').
// El presupuesto de ESTA corrida es hist_croma_presupuesto (PARAMETROS §20); además rige croma_creditos_tope_demo (§11).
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

const [endpoint, cuerpo, motivo = "historico"] = process.argv.slice(2);
if (!endpoint || !cuerpo) throw new Error("uso: historico_croma.ts <endpoint> '<json>' [motivo]");
const body = JSON.parse(cuerpo) as Record<string, unknown>;
const c = cliente();

const prm = await (await c.query({
  query: `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3))
          WHERE clave IN ('hist_croma_presupuesto', 'croma_creditos_tope_demo', 'croma_cache_ttl_horas')`,
  format: "JSONEachRow",
})).json<{ clave: string; v: number }>();
const p = Object.fromEntries(prm.map((r) => [r.clave, r.v]));
if (p.hist_croma_presupuesto === undefined) throw new Error("falta hist_croma_presupuesto en parametros (aplicar db/schema.sql)");

// Gastado por el histórico hasta ahora (todas las corridas): no se pasa de hist_croma_presupuesto.
const [g] = await (await c.query({
  query: "SELECT toFloat64(sum(creditos)) AS s FROM croma_llamadas WHERE motivo LIKE 'historico%'", format: "JSONEachRow",
})).json<{ s: number }>();
const costo = cost(ruta(endpoint), body);
if (g.s + costo > p.hist_croma_presupuesto) {
  console.error(`no se llama: el histórico ya gastó ${g.s} y esta consulta cuesta ${costo} (tope hist_croma_presupuesto = ${p.hist_croma_presupuesto})`);
  process.exit(2);
}
const r = await consultar(c, endpoint, body, {
  emergencia_id: "historico", motivo: motivo.startsWith("historico") ? motivo : `historico: ${motivo}`,
  ttl_horas: p.croma_cache_ttl_horas, tope: p.croma_creditos_tope_demo,
});
if (!r.ok) { console.error(r.motivo); process.exit(1); }
console.error(`${endpoint}: ${r.fuente}, ${r.creditos} créditos (histórico acumulado ${g.s + r.creditos} de ${p.hist_croma_presupuesto})`);
console.log(JSON.stringify(r.data));
await c.close();
