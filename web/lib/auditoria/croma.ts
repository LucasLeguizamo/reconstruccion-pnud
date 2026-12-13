// Auditoría histórica de la crisis con Croma (docs/AUDITORIA_CRISIS.md, PARAMETROS §21, ADR 0010, 0022, 0023): lee de Croma lo
// que la base no tiene y lo deja en ClickHouse. Toda llamada pasa por consultar() (lib/croma/proveedor.ts): caché en
// croma_cache, intento en croma_llamadas y tope de cuenta croma_creditos_tope_demo. Además cada corrida lleva su propio
// presupuesto duro: se verifica ANTES de cada llamada y al llegar se para (skill croma, regla 8). Reanudable: lo ya
// consultado sale de caché a 0 créditos.
//
// La llaman web/scripts/auditoria.ts (consola, db/ciclo.sh y db/reputacion.sh) y el cron de Vercel (lib/ciclo, ADR 0032):
//   modificaciones (A1), proveedores (top N), nuevos (contratistas de la crisis que nunca se auditaron ni tienen perfil en
//   croma_cache, de mayor a menor valor; antes de cada NIT verifica que el embudo completo cabe en el presupuesto y, si no
//   cabe, para: el resto queda NO_AUDITADO) y reputacion (ADR 0023).
// Escribe con emergencia_id 'auditoria' (pseudo-emergencia, como 'observacion'). Sin CROMA_API_KEY no hay red: solo caché.
//
// Ley 1581: el embudo de empresa es solo para proveedores con NIT (persona_natural = 0). Los vínculos S5 se comparan por hash
// del documento del representante legal; ningún nombre ni documento de persona sale por el log ni a proveedor_senales. La
// persona natural de A32 (reputacion con pn, ADR 0034) se consulta por su documento, que solo vive en memoria y en croma_cache
// (interna, como la cédula del representante); el log y pn_antecedentes la identifican por contrato y seudónimo PN-<hash>.
import { createHash } from "node:crypto";
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente } from "../ch.ts";
import { consultar, creditosGastados } from "../croma/proveedor.ts";
import { cost, keyOf } from "../croma/cliente.ts";
import { evaluarSenales, decidir, ruta, PERFIL, RUES, type Perfil, type Rues, type Senal } from "../croma/senales.ts";
import * as rep from "../croma/reputacion.ts";
import type * as RepT from "../croma/reputacion.ts";

// Histórico (ADR 0035): motivo del ledger por defecto y reintentos ante errores de red (operativos, no de dominio).
export const MOTIVO_HISTORICO = "reputacion-historico-2026-12";
const REINTENTOS_RED = 8;

export type ModoCroma = "modificaciones" | "proveedores" | "nuevos" | "reputacion" | "historico";
export type OpcCroma = {
  /** Créditos que esta corrida puede gastar; > 0 (con 0 no se llama: el que llama omite el paso). */
  presupuesto: number;
  top?: number; procuraduria?: number; porContrato?: number;
  /** reputacion (ADR 0034): corrida nombrada «reputacion-<nombre>» con presupuesto propio (aud_reputacion_corrida_presupuesto). */
  motivo?: string;
  /** reputacion: antes que nada, antecedentes de la persona natural de A32 por su documento (tabla interna pn_antecedentes). */
  pn?: boolean;
  /** reputacion: «procuraduria» limita la fase 2 a la Procuraduría del representante legal. */
  antecedentes?: "completo" | "procuraduria";
  /** reputacion: último estado financiero y ficha de Supersociedades (datasets) de los contratistas con base completa. */
  supersociedades?: boolean;
  /** reputacion: solo calcula el costo contra la caché; no llama a Croma ni escribe. */
  estimar?: boolean;
  /** historico: después de enriquecer, evaluar desde la caché y escribir proveedores (0 créditos). Sin esto solo enriquece. */
  evaluar?: boolean;
  /** historico: contratistas que se consultan a la vez (las fuentes live tardan). */
  hilos?: number;
  /** Cliente de ClickHouse; si falta se crea uno y se cierra al final. */
  cliente?: ClickHouseClient;
  log?: (linea: string) => void;
};

export async function auditarConCroma(cmd: ModoCroma, o: OpcCroma): Promise<{ gastado: number; limite: number }> {
  const presupuesto = o.presupuesto;
  if (!(presupuesto > 0)) throw new Error("auditarConCroma: el presupuesto tiene que ser > 0 (con 0 no se consulta Croma)");
  const log = o.log ?? ((s: string) => console.log(s));
  const E = "auditoria";
  const c = o.cliente ?? cliente();
  const q = async <T>(query: string, query_params: Record<string, unknown> = {}) =>
    (await c.query({ query, query_params, format: "JSONEachRow" })).json<T>();
  const prm = Object.fromEntries((await q<{ clave: string; n: number; t: string }>(
    `SELECT clave, toFloat64(valor_num) AS n, valor_txt AS t FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3))`, { e: E },
  )).map((r) => [r.clave, r.t !== "" ? r.t : Number(r.n)])) as Record<string, number | string>;
  const num = (k: string) => { const v = prm[k]; if (typeof v !== "number") throw new Error(`falta el parámetro ${k}`); return v; };
  const txt = (k: string) => { const v = prm[k]; if (typeof v !== "string") throw new Error(`falta el parámetro ${k}`); return v; };

  let gastado = 0;
  const motivoRep = o.motivo ?? "reputacion";
  if (motivoRep !== "reputacion" && !/^reputacion-[a-z0-9-]+$/.test(motivoRep)) throw new Error(`motivo inválido: ${motivoRep} (reputacion-<nombre>)`);
  const soloProcuraduria = o.antecedentes === "procuraduria";
  const estimar = !!o.estimar; // reputacion --estimar: dice cuánto costaría la corrida, sin llamar a Croma ni escribir
  let estimado = 0;
  // Reputación (ADR 0023): presupuesto propio, aud_reputacion_croma_presupuesto, contado sobre el ledger (motivo «reputacion: …»)
  // de todas las corridas; este proceso gasta lo menor entre --presupuesto y lo que queda. No cuenta contra
  // croma_creditos_tope_demo (tope de la demo en vivo, §11): el tope de cuenta que ve consultar() es lo gastado hoy en la
  // cuenta más ese presupuesto. Caché con aud_reputacion_cache_ttl_horas: una corrida del ciclo no repaga lo de la semana.
  const esReputacion = cmd === "reputacion";
  const esHistorico = cmd === "historico";
  let topeCuenta = num("croma_creditos_tope_demo");
  let limite = presupuesto;
  if (esReputacion) {
    // Corrida por defecto: motivo «reputacion: …». Corrida nombrada (ADR 0034): su propio motivo y su propio tope.
    const clave = motivoRep === "reputacion" ? "aud_reputacion_croma_presupuesto" : "aud_reputacion_corrida_presupuesto";
    const [g] = await q<{ s: number }>(`SELECT toFloat64(sum(creditos)) AS s FROM croma_llamadas WHERE startsWith(motivo, {m:String})`, { m: `${motivoRep}:` });
    const queda = Math.max(0, num(clave) - g.s);
    limite = Math.min(presupuesto, queda);
    topeCuenta = (await creditosGastados(c)) + limite;
    log(`reputación (${motivoRep}): --presupuesto ${presupuesto}; ${clave} ${num(clave)}, gastado antes ${g.s}; este proceso puede gastar ${limite}`);
  }
  // Tope duro aud_reputacion_historico_croma_presupuesto, contado sobre el ledger con el motivo de la corrida (todas las
  // corridas, también las interrumpidas): este proceso gasta lo menor entre --presupuesto y lo que queda.
  if (esHistorico) {
    const m = o.motivo ?? MOTIVO_HISTORICO;
    const [g] = await q<{ s: number }>(`SELECT toFloat64(sum(creditos)) AS s FROM croma_llamadas WHERE motivo LIKE {m:String}`, { m: `${m}%` });
    limite = Math.min(presupuesto, Math.max(0, num("aud_reputacion_historico_croma_presupuesto") - g.s));
    topeCuenta = (await creditosGastados(c)) + limite;
    log(`histórico: --presupuesto ${presupuesto}; aud_reputacion_historico_croma_presupuesto ${num("aud_reputacion_historico_croma_presupuesto")}, gastado antes con motivo ${m} ${g.s}; este proceso puede gastar ${limite}`);
  }
  const ttl = esReputacion || esHistorico ? num("aud_reputacion_cache_ttl_horas") : num("croma_cache_ttl_horas");
  const ctx = (motivo: string) => ({ emergencia_id: E, motivo, ttl_horas: ttl, tope: topeCuenta });
  let soloCache = false; // fase de evaluación de la reputación: todo sale de croma_cache, no se llama a la red
  // 402 (sin créditos): terminal para todo el proceso (skill croma, regla 9). Las fases lo miran y paran donde van.
  let agotado = false;
  // Errores de red (ENOTFOUND, la red se cae): reintento con espera creciente; los fallidos no cobran y todo es idempotente.
  const deRed = (m: string) => /no respondió|ENOTFOUND|EAI_AGAIN|ECONNRESET|ECONNREFUSED|ETIMEDOUT|fetch failed|socket|timeout/i.test(m);
  const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
  async function consultarConReintento<T>(endpoint: string, body: Record<string, unknown>, cx: ReturnType<typeof ctx>) {
    for (let intento = 0; ; intento++) {
      try {
        const r = await consultar<T>(c, endpoint, body, cx);
        if (r.ok || !deRed(r.motivo) || intento >= REINTENTOS_RED || !esHistorico) return r;
        log(`  · ${r.motivo}; reintento ${intento + 1} de ${REINTENTOS_RED}`);
      } catch (err) { // ClickHouse sin red: también se reintenta
        if (!deRed(String((err as Error).message)) || intento >= REINTENTOS_RED || !esHistorico) throw err;
        log(`  · ClickHouse: ${(err as Error).message}; reintento ${intento + 1} de ${REINTENTOS_RED}`);
      }
      await espera(Math.min(120_000, 5_000 * 2 ** intento));
    }
  }
  // Una llamada con presupuesto duro de este proceso. null = no se llamó (tope) o falló; el motivo va a consola y ledger.
  // soloCacheAqui: esta llamada solo lee la caché (histórico, que corre en varios hilos y no puede usar el soloCache global).
  // acc: suma aquí los créditos de esta llamada (el embudo de un contratista lleva su cuenta para la reserva del histórico).
  async function llamar<T>(endpoint: string, body: Record<string, unknown>, motivo: string, soloCacheAqui = false, acc?: { n: number }): Promise<T | null> {
    const costo = cost(ruta(endpoint), body);
    // Sin presupuesto para la red igual se lee la caché: con tope 0, consultar() solo responde desde croma_cache.
    const sinRed = soloCache || soloCacheAqui || estimar || agotado || gastado + costo > limite;
    const r = await consultarConReintento<T>(endpoint, body, sinRed ? { ...ctx(motivo), tope: 0 } : ctx(motivo));
    if (!r.ok && sinRed) { if (!soloCache && !soloCacheAqui) log(`  · tope del proceso: van ${gastado} de ${limite} cr.; ${endpoint} cuesta ${costo} y no está en caché; no se llama`); return null; }
    if (!r.ok) { if (/\(402\)/.test(r.motivo)) agotado = true; log(`  · ${r.motivo}`); return null; }
    gastado += r.creditos;
    if (acc) acc.n += r.creditos;
    // Las respuestas que cargó db/auditoria/cargar_croma.sh (análisis R1-R5) están guardadas con el sobre {data: …} de la API.
    const d = r.data as unknown as Record<string, unknown> | null;
    return (d && typeof d === "object" && "data" in d && typeof d.data === "object" && !("found" in d) && !("total" in d) ? d.data : r.data) as T;
  }
  const sinPrefijo = (id: string) => id.replace(/^secop_i+:/, "");
  const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");

  try {
    if (cmd === "modificaciones") await modificaciones();
    else if (cmd === "reputacion") await reputacion();
    else if (cmd === "historico") await historico();
    else if (cmd === "nuevos") await proveedores(await topProveedores(1_000_000, true), { procuraduria: o.procuraduria ?? 0, extras: false, motivo: "auditoria proveedor", soloNuevos: true });
    else await proveedores(await topProveedores(o.top ?? 20), { procuraduria: o.procuraduria ?? 5, extras: false, motivo: "auditoria proveedor", soloNuevos: false });
    log(`créditos gastados por este proceso: ${gastado} de ${limite}`);
  } finally {
    if (!o.cliente) await c.close();
  }
  return { gastado, limite };

  // ---------------------------------------------------------------------------------------------------------------
  // A1 (adiciones > aud_adicion_max; added_value de Croma = valor del contrato tras la modificación). Barato primero: búsquedas por texto desde el inicio de la crisis (1 cr. por página
  // de 100, cubren todos los contratos cuyo objeto menciona el término), y después contrato por contrato solo para los
  // de la crisis en estado «Modificado» que quedaron sin cubrir, de mayor a menor valor.
  type Mod = { id: string; contract_id: string; kind?: string | null; description?: string | null; added_value?: number | null; added_days?: number | null; registered_date?: string | null };
  type Pagina = { total: number; total_pages: number; results: Mod[] };

  async function guardar(mods: Mod[], consulta: string) {
    if (!mods.length) return;
    await c.insert({ table: "contratos_modificaciones", format: "JSONEachRow", values: mods.map((m) => ({
      id_contrato: sinPrefijo(m.contract_id), id_modificacion: sinPrefijo(m.id), tipo: (m.kind ?? "").slice(0, 2000), descripcion: (m.description ?? "").slice(0, 2000),
      valor_reportado: Math.round(Number(m.added_value ?? 0)), dias_agregados: Math.round(Number(m.added_days ?? 0)),
      fecha_registro: m.registered_date?.slice(0, 10) ?? null, consulta, ingestado_ts: ahora(),
    })) });
  }

  async function modificaciones() {
    const desde = txt("aud_inicio_crisis");
    for (const query of ["sismo", "urgencia manifiesta"]) {
      for (let page = 1; ; page++) {
        const body = { query, from_date: desde, platform: "secop_ii", per_page: num("croma_per_page"), sort: "value_desc", page };
        const r = await llamar<Pagina>("secop/modifications-search", body, `auditoria A1: busqueda "${query}" p${page}`);
        if (!r) break;
        await guardar(r.results, `busqueda:${query}:p${page}`);
        log(`"${query}" p${page}/${r.total_pages}: ${r.results.length} modificaciones (total ${r.total})`);
        if (page >= r.total_pages) break;
      }
    }
    const pendientes = await q<{ id_contrato: string; valor_txt: string }>(
      `SELECT id_contrato, toString(valor) AS valor_txt FROM contratos_observados FINAL
       WHERE fecha_firma >= toDateTime64({d:String}, 3, 'UTC') AND estado_contrato = 'Modificado'
         AND id_contrato NOT IN (SELECT id_contrato FROM contratos_modificaciones)
       ORDER BY contratos_observados.valor DESC LIMIT {n:UInt32}`, { d: desde, n: o.porContrato ?? 40 });
    log(`contratos de la crisis «Modificado» sin cubrir, por valor: ${pendientes.length}`);
    for (const p of pendientes) {
      const body = { contract_id: `secop_ii:${p.id_contrato}`, platform: "secop_ii", per_page: num("croma_per_page") };
      const r = await llamar<Pagina>("secop/modifications-search", body, `auditoria A1: contrato ${p.id_contrato}`);
      if (!r) break;
      if (r.results.length) await guardar(r.results, `contrato:${p.id_contrato}`);
      else await c.insert({ table: "contratos_modificaciones", format: "JSONEachRow", values: [{ id_contrato: p.id_contrato, id_modificacion: "", tipo: "SIN_MODIFICACIONES", consulta: `contrato:${p.id_contrato}`, ingestado_ts: ahora() }] });
      log(`${p.id_contrato} ($${Number(p.valor_txt).toLocaleString("es-CO")}): ${r.results.length} modificaciones`);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Proveedores: top N por valor firmado en la crisis (v_contratos_std.es_crisis, solo NIT). Embudo barato → caro (skill croma):
  //   secop/profile (1) a todos → S3, S4 (mayor contrato previo a la crisis), S8 (sanciones SECOP)
  //   rues/entity-by-nit (10) a los que se matriculan → S1, S2 (CIIU vs rubro), S7. Uniones temporales y consorcios no
  //     tienen matrícula mercantil propia (Ley 80 art. 7): no se paga RUES y S1/S7 quedan «no aplica».
  //   procuraduria/disciplinary-records (10, document_type NIT) a los K primeros → S8.
  // S5 = mismo representante legal (hash del documento de RUES) entre los auditados. S6 = participación en el valor de su
  // rubro sugerido en la crisis > s6_concentracion.
  // doc: el NIT normalizado para Croma cuando SECOP lo publica con guion o puntos (histórico, ADR 0035); nit queda como en
  // contratos_observados, que es con lo que las reglas cruzan proveedores.
  type Fila = { nit: string; doc?: string; razon_social: string; n: string; valor: string; rubros: string[]; max_contrato: string; part_rubro: number; rubro_top: string };

  // Contratistas de la crisis (persona jurídica, contrato apto) por valor firmado en la crisis, de mayor a menor. Solo NIT
  // con forma de NIT de persona jurídica (9 dígitos que empiezan por 8 o 9, con o sin DV): SECOP marca como jurídicas a
  // algunas personas naturales con su cédula, y esas no se consultan (Ley 1581; ADR 0023).
  // soloNuevos: fuera los NIT ya auditados (proveedores 'auditoria') y los que tienen perfil SECOP en croma_cache, de cualquier fecha.
  async function topProveedores(n: number, soloNuevos = false) {
    return q<Fila>(
      `WITH todos AS (SELECT * FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND apto_linea_base),
            c AS (SELECT * FROM todos WHERE NOT {nuevos:Bool} OR (proveedor_id NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')
                  AND replaceRegexpAll(proveedor_id, '[.\\- ]', '') NOT IN (SELECT JSONExtractString(request_json, 'document') FROM croma_cache WHERE endpoint = {perfil:String}))),
            r AS (SELECT rubro_sugerido, sum(valor) AS vr FROM todos GROUP BY rubro_sugerido),
            pr AS (SELECT proveedor_id, rubro_sugerido, sum(valor) AS vp FROM todos GROUP BY proveedor_id, rubro_sugerido)
       SELECT c.proveedor_id AS nit, any(c.proveedor) AS razon_social, toString(count()) AS n, toString(sum(c.valor)) AS valor,
              groupUniqArray(c.rubro_sugerido) AS rubros, toString(max(c.valor)) AS max_contrato,
              (SELECT max(vp / vr) FROM pr INNER JOIN r USING rubro_sugerido WHERE pr.proveedor_id = nit AND rubro_sugerido != 'OTRO') AS part_rubro,
              (SELECT argMax(rubro_sugerido, vp) FROM pr WHERE pr.proveedor_id = nit) AS rubro_top
       FROM c WHERE match(replaceRegexpAll(c.proveedor_id, '[.\\- ]', ''), '^[89][0-9]{8,9}$') GROUP BY c.proveedor_id ORDER BY sum(c.valor) DESC LIMIT {n:UInt32}`,
      { n, nuevos: soloNuevos, perfil: PERFIL });
  }

  // historico: contratistas que solo firmaron antes del sismo (ADR 0035). S4, S5 y S6 miden la crisis: no aplican.
  type Opc = { procuraduria: number; extras: boolean; motivo: string; soloNuevos: boolean; historico?: boolean };
  async function proveedores(top: Fila[], o: Opc) {
    const ciiu = await q<{ division: string; rubro: string }>("SELECT division, rubro FROM ciiu_rubro FINAL");
    const nProc = o.procuraduria;
    const socioMin = o.extras ? num("aud_socio_participacion_min") : 1;
    const declaratoria = txt("aud_fecha_decreto_desastre");
    let cortado = false;
    const evals: { f: Fila; senales: Senal[]; repHash: string[]; claves: RepT.Claves; ruesEnt: Rues["entity"] | null; sinMatricula: boolean }[] = [];

    for (const [i, f] of top.entries()) {
      const sinMatricula = rep.esAsociativa(f.razon_social);
      if (o.soloNuevos) {
        // Presupuesto duro por NIT: no se empieza un embudo que no se puede terminar (un perfil sin RUES no audita).
        const doc0 = rep.sinDv(f.nit);
        const embudo = cost(ruta(PERFIL), { document: rep.nitConsulta(f.nit), per_section: 25 })
          + (sinMatricula ? 0 : cost(ruta(RUES), { document_number: doc0 }))
          + (i < nProc ? cost(ruta("procuraduria/disciplinary-records"), { document_number: doc0, document_type: "NIT" }) : 0);
        if (gastado + embudo > limite) {
          const resto = top.slice(i);
          cortado = true;
          log(`nuevos: auditados ${evals.length}, sin auditar ${resto.length} (NO_AUDITADO) por $${resto.reduce((s, x) => s + Number(x.valor), 0).toLocaleString("es-CO")}: el siguiente cuesta ${embudo} y quedan ${limite - gastado} cr.`);
          break;
        }
      }
      log(`${i + 1}. ${f.nit} ${f.razon_social}: ${f.n} contratos, $${Number(f.valor).toLocaleString("es-CO")}`);
      const id = f.doc ?? rep.nitConsulta(f.nit);
      const perfil = await llamar<Perfil & { as_contractor?: { largest_contracts?: { value_with_additions?: number; sign_date?: string; id?: string }[] } }>(
        PERFIL, { document: id, per_section: 25 }, `${o.motivo} ${f.nit}`);
      if (!perfil) { log("  sin perfil SECOP: se detiene el embudo para este NIT"); continue; }
      // NIT de 10 dígitos que termina en el dígito de verificación (SECOP lo publica pegado): RUES y Procuraduría van sin él.
      const doc = rep.sinDv(id);
      const rues = sinMatricula ? null : await llamar<Rues & { entity?: { primary_activity?: { code?: string | null } | null; secondary_activity?: { code?: string | null } | null } }>(
        RUES, { document_number: doc }, `${o.motivo} ${f.nit}`);
      const proc = i < nProc ? await llamar<{ found?: boolean; has_records?: boolean; verdict?: string; summary?: string }>(
        "procuraduria/disciplinary-records", { document_number: doc, document_type: "NIT" }, `${o.motivo} ${f.nit}`) : null;

      // Reputación (ADR 0023): sanciones SECOP del NIT, insolvencia (A28 la lee de croma_cache), socios y representante de
      // Supersociedades, y antecedentes de la cédula del representante legal. Todo desde croma_cache (fase 3 de reputacion()).
      const prop = o.extras ? await llamar<RepT.Propiedad>(rep.PROPIEDAD, { document_number: doc }, `${o.motivo} ${f.nit}`) : null;
      const sanNit = o.extras ? await llamar<RepT.Sanciones>(rep.SANCIONES, { provider_document: doc, per_page: 100 }, `${o.motivo} ${f.nit}`) : null;
      if (o.extras) await llamar(rep.INSOLVENCIA, { document_number: doc, per_page: 20 }, `${o.motivo} ${f.nit}`);
      const cedula = o.extras ? rep.cedulaRepresentante(id, rues, prop, perfil) : null;
      const sanRep = cedula ? await llamar<RepT.Sanciones>(rep.SANCIONES, { provider_document: cedula, per_page: 100 }, `${o.motivo} ${f.nit} (representante)`) : null;
      const fiscal = cedula ? await llamar<RepT.Fiscal>(rep.CONTRALORIA, { document_number: cedula, document_type: "CC" }, `${o.motivo} ${f.nit} (representante)`) : null;
      const disc = cedula ? await llamar<RepT.Disciplinario>(rep.PROCURADURIA, { document_number: cedula, document_type: "CC" }, `${o.motivo} ${f.nit} (representante)`) : null;

      const base = evaluarSenales({
        rues: rues ?? { found: false }, perfil, declaratoria, hoy: new Date(), rues_as_of: ahora(),
        prm: { s1_dias: num("s1_dias"), s1_puntos: num("s1_puntos"), s3_puntos: num("s3_puntos"), s7_puntos: num("s7_puntos"), s8_puntos: num("s8_puntos"),
          score_alerta_min: num("score_alerta_min"), score_no_validado_min: num("score_no_validado_min") },
      });
      const s = Object.fromEntries(base.map((x) => [x.codigo, x])) as Record<string, Senal>;
      const noAplica = (codigo: Senal["codigo"], motivo: string): Senal => ({ ...s[codigo], evaluada: false, disparada: false, puntos: 0, fuente: "NO_EVALUADA", croma_endpoint: "", detalle: `No aplica: ${motivo}` });
      if (sinMatricula) {
        const m = "unión temporal o consorcio: no tiene matrícula mercantil propia (Ley 80 art. 7); se auditan sus integrantes";
        s.S1 = noAplica("S1", m); s.S7 = noAplica("S7", m);
      } else if (!rues) { s.S1 = noAplica("S1", "RUES no consultado (tope de créditos)"); s.S7 = noAplica("S7", "RUES no consultado (tope de créditos)"); }

      // S2: alguna división CIIU (principal o secundaria) compatible con los rubros de respuesta de sus contratos.
      const divs = [rues?.entity?.primary_activity?.code, rues?.entity?.secondary_activity?.code].filter(Boolean).map((x) => String(x).slice(0, 2));
      const rubrosResp = f.rubros.filter((r) => r !== "OTRO");
      if (!rues?.found || !divs.length) s.S2 = noAplica("S2", "sin CIIU de RUES");
      else if (!rubrosResp.length) s.S2 = noAplica("S2", o.historico ? "sus contratos no caen en un rubro de respuesta (todos OTRO; ver H5)" : "sus contratos de la crisis no caen en un rubro de respuesta (todos OTRO; ver H5)");
      else {
        const ok = ciiu.some((x) => divs.includes(x.division) && rubrosResp.includes(x.rubro));
        s.S2 = { ...s.S2, evaluada: true, disparada: !ok, puntos: ok ? 0 : num("s2_puntos"), valor: `CIIU ${divs.join(", ")}`, umbral: `compatible con ${rubrosResp.join(", ")} (ciiu_rubro)`,
          valor_num: 0, umbral_num: 0, unidad: "", fuente: "RUES", croma_endpoint: RUES, as_of: ahora(),
          detalle: `${ok ? "No dispara" : "Dispara"}: actividad CIIU ${divs.join(" / ")} ${ok ? "compatible" : "no relacionada"} con ${rubrosResp.join(", ")} (mapa ciiu_rubro)` };
      }
      // S3 en la auditoría: sin contratos ANTES de la crisis (el contrato auditado ya cuenta en SECOP, así que «0 contratos» no basta).
      const primero = (perfil.as_contractor as { first_contract_date?: string | null } | null | undefined)?.first_contract_date ?? null;
      // R1: menos de aud_experiencia_min_anios en SECOP (del primer contrato a la declaratoria) también cuenta como sin historial.
      const anios = primero ? (Date.parse(txt("aud_fecha_decreto_desastre")) - Date.parse(primero)) / (365.25 * 864e5) : null;
      if (primero && anios !== null && anios < num("aud_experiencia_min_anios") && !s.S3.disparada) {
        const ya = primero >= txt("aud_inicio_crisis");
        s.S3 = { ...s.S3, disparada: true, puntos: num("s3_puntos"), valor: `primer contrato ${primero}`,
          umbral: `${num("aud_experiencia_min_anios")} año(s) en SECOP antes de ${txt("aud_fecha_decreto_desastre")}`,
          detalle: ya ? `Dispara: su primer contrato público en SECOP es del ${primero}, ya en la crisis; ${s.S3.valor} en total (SECOP vía Croma)`
            : `Dispara: ${anios.toFixed(1)} años en SECOP al decreto (primer contrato ${primero}); umbral ${num("aud_experiencia_min_anios")} (SECOP vía Croma)` };
      }
      // S4 en la auditoría: mayor contrato de la crisis > aud_experiencia_multiplo × mayor contrato previo (calibrado en §21; la compuerta sigue con s4_multiplo).
      const previos = (perfil.as_contractor?.largest_contracts ?? []).filter((x) => x.sign_date && x.sign_date < txt("aud_inicio_crisis"));
      const maxPrevio = Math.max(0, ...previos.map((x) => Number(x.value_with_additions ?? 0)));
      const maxCrisis = Number(f.max_contrato);
      if (o.historico) s.S4 = noAplica("S4", "contratista sin contratos en la crisis: no hay contrato de la crisis que comparar con su historial");
      else if (!previos.length) s.S4 = noAplica("S4", "sin contratos previos a la crisis entre los 25 mayores de SECOP (ver S3)");
      else {
        const d = maxCrisis > num("aud_experiencia_multiplo") * maxPrevio;
        s.S4 = { ...s.S4, evaluada: true, disparada: d, puntos: d ? num("s4_puntos") : 0, valor: `$${maxCrisis.toLocaleString("es-CO")}`,
          umbral: `> ${num("aud_experiencia_multiplo")} × $${maxPrevio.toLocaleString("es-CO")}`, valor_num: maxPrevio ? maxCrisis / maxPrevio : 0, umbral_num: num("aud_experiencia_multiplo"),
          unidad: "veces", fuente: "SECOP", croma_endpoint: PERFIL, as_of: perfil.as_of ?? null,
          detalle: `${d ? "Dispara" : "No dispara"}: mayor contrato de la crisis $${maxCrisis.toLocaleString("es-CO")} = ${maxPrevio ? (maxCrisis / maxPrevio).toFixed(1) : "∞"} × su mayor contrato previo ($${maxPrevio.toLocaleString("es-CO")})` };
      }
      // S6: participación en el valor del rubro sugerido en la crisis.
      const part = Number(f.part_rubro || 0);
      if (o.historico) s.S6 = noAplica("S6", "contratista sin contratos en la crisis: no tiene participación en un rubro de la crisis");
      else if (!rubrosResp.length) s.S6 = noAplica("S6", "sin rubro de respuesta (todos OTRO)");
      else {
        const d = part > num("s6_concentracion");
        s.S6 = { ...s.S6, evaluada: true, disparada: d, puntos: d ? num("s6_puntos") : 0, valor: `${(100 * part).toFixed(1)} %`, umbral: `> ${100 * num("s6_concentracion")} %`,
          valor_num: part, umbral_num: num("s6_concentracion"), unidad: "ratio", fuente: "LIBRO", croma_endpoint: "", as_of: null,
          detalle: `${d ? "Dispara" : "No dispara"}: ${(100 * part).toFixed(1)} % del valor de urgencia de su rubro en la crisis (contratos_observados)` };
      }
      // S8 ampliada: Procuraduría (SIRI) por NIT.
      if (proc) {
        const tiene = proc.has_records === true || /registra/i.test(String(proc.verdict ?? "")) && !/no registra/i.test(String(proc.verdict ?? ""));
        s.S8 = { ...s.S8, detalle: `${s.S8.detalle.replace(/\. Contraloría y Procuraduría no se consultaron en esta validación$/, "")}. Procuraduría (NIT): ${proc.verdict ?? (tiene ? "con antecedentes" : "sin antecedentes")}` };
        if (tiene) s.S8 = { ...s.S8, disparada: true, puntos: num("s8_puntos"), fuente: "PROCURADURIA", croma_endpoint: "procuraduria/disciplinary-records" };
      }
      if (o.extras) {
        const ant = rep.antecedentes({ sanNit, sanRep, fiscal, disc });
        const alc = rep.alcance({ sanNit, sanRep, fiscal, disc, cedula: !!cedula });
        const previo = s.S8.disparada ? `${s.S8.detalle.replace(/^Dispara: /, "").replace(/\. Contraloría y Procuraduría no se consultaron en esta validación$/, "")}; ` : "";
        s.S8 = ant.length
          ? { ...s.S8, evaluada: true, disparada: true, puntos: num("s8_puntos"), valor: `${ant.length + (s.S8.disparada ? 1 : 0)} antecedentes`, umbral: "0 antecedentes en firme",
              valor_num: ant.length + (s.S8.disparada ? 1 : 0), fuente: ant[0].fuente, croma_endpoint: ant[0].endpoint,
              detalle: `Dispara: ${previo}${ant.map((x) => x.texto).join("; ")} (${alc})` }
          : { ...s.S8, detalle: `${s.S8.detalle.replace(/\. Contraloría y Procuraduría no se consultaron en esta validación$/, "")}. Reputación: ${s.S8.disparada ? "" : "sin antecedentes en firme; "}${alc}` };
      }
      // Representantes legales (cualquier rol «Representante» de RUES; el revisor fiscal no cuenta), por hash.
      const repHash = (rues?.related_parties ?? []).filter((r) => r.document_number && /representante/i.test(r.role ?? "")).map((r) => createHash("sha256").update(String(r.document_number).replace(/\D/g, "")).digest("hex"));
      const claves = rep.clavesVinculo(id, rues, prop, perfil, socioMin);
      evals.push({ f, senales: ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"].map((k) => s[k]), repHash, claves, ruesEnt: rues?.found ? rues.entity ?? null : null, sinMatricula });
    }

    if (o.soloNuevos && !cortado) log(`nuevos: auditados ${evals.length} de ${top.length}, sin auditar 0`);
    // S5 entre los auditados. Reputación: representante legal, socio, teléfono o domicilio compartidos (reputacion.vinculos).
    const vin = o.extras ? rep.vinculos(evals.map((e) => ({ nit: e.f.nit, claves: e.claves, asociativa: e.sinMatricula }))) : null;
    for (const ev of evals) {
      if (o.historico) {
        const i = ev.senales.findIndex((x) => x.codigo === "S5");
        ev.senales[i] = { ...ev.senales[i], evaluada: false, disparada: false, puntos: 0, fuente: "NO_EVALUADA", croma_endpoint: "",
          detalle: "No aplica: los vínculos de A16 se comparan entre contratistas de la crisis (ADR 0023); este contratista solo firmó antes del sismo. Sus representantes y socios quedan en croma_cache" };
        continue;
      }
      if (vin) {
        const vs = vin.get(ev.f.nit) ?? [];
        const i = ev.senales.findIndex((x) => x.codigo === "S5");
        const conClaves = ev.claves.rep.length + ev.claves.socio.length + ev.claves.tel.length + ev.claves.dir.length > 0;
        ev.senales[i] = ev.sinMatricula
          ? { ...ev.senales[i], evaluada: false, disparada: false, puntos: 0, detalle: "No aplica: unión temporal o consorcio; comparte por definición representante y socios con sus integrantes (Ley 80 art. 7)" }
          : !conClaves ? { ...ev.senales[i], detalle: "No evaluada: sin representante, socios, teléfono ni domicilio en RUES, Supersociedades o SECOP" }
          : { ...ev.senales[i], evaluada: true, disparada: vs.length > 0, puntos: vs.length ? num("s5_puntos") : 0, valor: vs.length ? vs.map((v) => v.nit).join(", ") : "ninguno",
              umbral: `comparte representante legal, socio (≥ ${100 * socioMin} %), teléfono o domicilio con otro contratista de la crisis`, valor_num: vs.length, umbral_num: 0, unidad: "proveedores",
              fuente: "RUES", croma_endpoint: RUES, as_of: ahora(),
              detalle: vs.length ? `Dispara: comparte con otros contratistas de la crisis: ${rep.detalleVinculos(vs)} (RUES, Supersociedades y SECOP vía Croma; el dato compartido no se publica, Ley 1581)`
                : `No dispara: no comparte representante legal, socio, teléfono ni domicilio con los otros ${evals.length - 1} contratistas auditados` };
        continue;
      }
      const con = evals.filter((o) => o !== ev && o.repHash.some((h) => ev.repHash.includes(h))).map((o) => o.f.nit);
      const i = ev.senales.findIndex((x) => x.codigo === "S5");
      ev.senales[i] = ev.repHash.length
        ? { ...ev.senales[i], evaluada: true, disparada: con.length > 0, puntos: con.length ? num("s5_puntos") : 0, valor: con.length ? con.join(", ") : "ninguno",
            umbral: "comparte representante legal con otro proveedor auditado", valor_num: con.length, umbral_num: 0, unidad: "proveedores", fuente: "RUES", croma_endpoint: RUES, as_of: ahora(),
            detalle: con.length ? `Dispara: comparte representante legal (RUES) con ${con.join(", ")}` : "No dispara: no comparte representante legal con los otros proveedores auditados" }
        : { ...ev.senales[i], detalle: "No evaluada: sin representantes legales de RUES" };
    }

    const ts = ahora();
    const version = Date.now();
    for (const ev of evals) {
      const { f, senales } = ev;
      const { score, estado } = decidir(senales, { s1_dias: 0, s1_puntos: 0, s3_puntos: 0, s7_puntos: 0, s8_puntos: 0, score_alerta_min: num("score_alerta_min"), score_no_validado_min: num("score_no_validado_min") });
      const evaluacion_id = `auditoria:${f.nit}:${version}`;
      await c.insert({ table: "proveedor_senales", format: "JSONEachRow", values: senales.map((x) => ({
        emergencia_id: E, nit: f.nit, evaluacion_id, codigo: x.codigo, disparada: x.disparada ? 1 : 0, puntos: x.puntos, valor: x.valor, umbral: x.umbral,
        fuente: x.fuente, croma_endpoint: x.croma_endpoint, as_of: x.as_of, fuente_simulada: 0, detalle: x.detalle, ts })) });
      await c.insert({ table: "proveedores", format: "JSONEachRow", values: [{
        emergencia_id: E, nit: f.nit, razon_social: f.razon_social, fecha_inscripcion: txt("aud_inicio_crisis"), estado, score, evaluacion_id, vinculos: [], version, usuario: "auditoria", ts,
        fecha_matricula: ev.ruesEnt?.registration_date?.slice(0, 10) ?? null, ciiu: ev.ruesEnt?.primary_activity?.code ?? "",
        estado_rues: ev.ruesEnt?.registration_status ?? (ev.sinMatricula ? "NO_APLICA" : ""), ultimo_anio_renovado: Number(ev.ruesEnt?.last_renewed_year ?? 0) || 0 }] });
      const disparadas = senales.filter((x) => x.disparada);
      if (disparadas.length) await c.insert({ table: "alertas", format: "JSONEachRow", values: disparadas.map((x) => ({
        id: `auditoria:${x.codigo}:${f.nit}`, emergencia_id: E, regla: x.codigo, nivel: "ALERTA", entidad_tipo: "PROVEEDOR", entidad_id: f.nit,
        valor: x.valor_num, umbral: x.umbral_num, unidad: x.unidad, detalle: `NIT ${f.nit} (${f.razon_social}): ${x.detalle}. +${x.puntos} puntos; score ${score} → ${estado}`,
        evidencia: JSON.stringify({ evaluacion_id, croma_endpoint: x.croma_endpoint, as_of: x.as_of }), version, ts })) });
      log(`  ${f.nit}: score ${score} ${estado} [${senales.filter((x) => x.disparada).map((x) => x.codigo).join(" ") || "sin señales"}]`);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Reputación de TODOS los contratistas de la crisis con NIT (ADR 0023, PARAMETROS §21). Idempotente y reanudable: lo
  // consultado dentro de aud_reputacion_cache_ttl_horas sale de croma_cache a 0 créditos. Orden de gasto, siempre de mayor a
  // menor valor contratado en la crisis:
  //   1. base (14 cr. por contratista; 4 si es unión temporal o consorcio, sin RUES): secop/profile, secop/sanctions-search,
  //      supersociedades/insolvency-processes-search, supersociedades/filing-ownership (1 c/u) y rues/entity-by-nit (10).
  //   2. antecedentes de la cédula del representante legal (21 cr.): secop/sanctions-search (1), Contraloría (10) y
  //      Procuraduría (10), con lo que sobre del presupuesto.
  //   3. evaluación (0 cr., solo caché): proveedores() con S5 y S8 ampliadas, para los que completaron la base. Los que no
  //      alcanzaron no se escriben: quedan NO_AUDITADO en v_score_contrato, visibles (no significa limpio).
  async function reputacion() {
    const todos = await topProveedores(100_000);
    const M = (nit: string) => `${motivoRep}: proveedor ${nit}`;
    if (o.pn) await personasA32();
    const base = (f: Fila): [string, Record<string, unknown>][] => {
      const doc = rep.sinDv(f.nit);
      return [[PERFIL, { document: rep.nitConsulta(f.nit), per_section: 25 }], [rep.SANCIONES, { provider_document: doc, per_page: 100 }],
        [rep.INSOLVENCIA, { document_number: doc, per_page: 20 }], [rep.PROPIEDAD, { document_number: doc }],
        ...(rep.esAsociativa(f.razon_social) ? [] : [[RUES, { document_number: doc }] as [string, Record<string, unknown>]])];
    };

    log(`fase 1 (base): ${todos.length} contratistas de la crisis con NIT, de mayor a menor valor`);
    const completos: Fila[] = [];
    let cortado1 = false;
    for (const [i, f] of todos.entries()) {
      const pasos = base(f);
      const falta = await costoDe(pasos);
      if (estimar) { estimado += falta; if (falta === 0) completos.push(f); else log(`  ${i + 1}. ${f.nit} ($${Number(f.valor).toLocaleString("es-CO")}): ${falta} cr.`); continue; }
      // Al primer contratista que no cabe se corta el gasto, pero los que siguen y ya están en caché (0 cr.) se siguen evaluando.
      if (falta > 0 && (cortado1 || gastado + falta > limite)) {
        if (!cortado1) log(`  corte en el puesto ${i + 1} (${f.nit}, $${Number(f.valor).toLocaleString("es-CO")}): faltan ${falta} cr. y quedan ${limite - gastado}`);
        cortado1 = true; continue;
      }
      let ok = true;
      for (const [e, b] of pasos) if ((await llamar(e, b, M(f.nit))) === null && (e === PERFIL || e === RUES)) ok = false;
      if (ok) completos.push(f);
      if ((i + 1) % 25 === 0) log(`  ${i + 1}/${todos.length}: ${gastado} cr.`);
    }
    log(`fase 1: ${completos.length} contratistas con base completa; ${gastado} cr.`);

    log(`fase 2 (antecedentes del representante legal${soloProcuraduria ? ": solo Procuraduría" : ""})`);
    let conCedula = 0, revisados = 0;
    for (const f of completos) {
      const doc = rep.sinDv(f.nit);
      const leer = async <T>(e: string, b: Record<string, unknown>) => { soloCache = true; try { return await llamar<T>(e, b, M(f.nit)); } finally { soloCache = false; } };
      const rues = rep.esAsociativa(f.razon_social) ? null : await leer<Rues>(RUES, { document_number: doc });
      const cedula = rep.cedulaRepresentante(f.nit, rues, await leer<RepT.Propiedad>(rep.PROPIEDAD, { document_number: doc }), await leer<Perfil>(PERFIL, { document: rep.nitConsulta(f.nit), per_section: 25 }));
      if (!cedula) continue;
      conCedula++;
      const pasos: [string, Record<string, unknown>][] = soloProcuraduria ? [[rep.PROCURADURIA, { document_number: cedula, document_type: "CC" }]]
        : [[rep.SANCIONES, { provider_document: cedula, per_page: 100 }],
        [rep.CONTRALORIA, { document_number: cedula, document_type: "CC" }], [rep.PROCURADURIA, { document_number: cedula, document_type: "CC" }]];
      const falta = await costoDe(pasos);
      if (estimar) { estimado += falta; continue; }
      if (gastado + falta > limite) { log(`  corte de antecedentes en ${f.nit}: faltan ${falta} cr. y quedan ${limite - gastado}`); break; }
      for (const [e, b] of pasos) await llamar(e, b, `${M(f.nit)} (representante)`);
      revisados++;
    }
    log(`fase 2: antecedentes de ${revisados} representantes (de ${conCedula} con cédula hasta el corte); ${gastado} cr.`);
    // --supersociedades (ADR 0034): último estado financiero reportado y ficha de la sociedad (datasets, 1 cr. c/u) de todos los
    // contratistas con base completa, para que quede en croma_cache. Uniones temporales y consorcios no reportan: no se consultan.
    if (o.supersociedades) {
      let n = 0;
      for (const f of completos) {
        if (rep.esAsociativa(f.razon_social)) continue;
        const pasos: [string, Record<string, unknown>][] = [[rep.ESTADOS, { document_number: rep.sinDv(f.nit) }], [rep.EMPRESA, { document_number: rep.sinDv(f.nit) }]];
        const falta = await costoDe(pasos);
        if (estimar) { estimado += falta; continue; }
        if (gastado + falta > limite) { log(`  corte de Supersociedades en ${f.nit}: faltan ${falta} cr. y quedan ${limite - gastado}`); break; }
        for (const [e, b] of pasos) await llamar(e, b, M(f.nit));
        n++;
      }
      log(`fase 2b (Supersociedades): ${n} sociedades; ${gastado} cr.`);
    }
    if (estimar) {
      const nuevos = todos.length - completos.length;
      const porNuevo = soloProcuraduria ? cost(ruta(rep.PROCURADURIA), {}) : cost(ruta(rep.SANCIONES), {}) + cost(ruta(rep.CONTRALORIA), {}) + cost(ruta(rep.PROCURADURIA), {});
      log(`estimado (sin llamar): ${estimado} cr. con caché, más hasta ${nuevos * porNuevo} cr. de antecedentes de los ${nuevos} contratistas sin base (cédula aún desconocida)`);
      return;
    }

    log("fase 3 (evaluación desde caché, 0 cr.)");
    soloCache = true;
    await proveedores(completos, { procuraduria: 0, extras: true, motivo: `${motivoRep}: evaluacion`, soloNuevos: false });
    soloCache = false;
    const sin = todos.filter((f) => !completos.includes(f));
    log(`cubiertos ${completos.length} de ${todos.length}; NO_AUDITADO ${sin.length} ($${sin.reduce((a, f) => a + Number(f.valor), 0).toLocaleString("es-CO")})`);
  }

  // Costo de red de un lote de consultas: 0 por cada una que ya está en croma_cache dentro del TTL (sin llamar ni escribir el ledger).
  // Una sola consulta por lote (no una por endpoint): con 282 contratistas × 5 consultas la fase 1 tardaba ~25 min solo en mirar la caché.
  async function costoDe(xs: [string, Record<string, unknown>][]) {
    const hs = xs.map(([e, b]) => keyOf(ruta(e), b));
    const ya = new Set((await q<{ h: string }>(`SELECT DISTINCT request_hash AS h FROM croma_cache WHERE request_hash IN {hs:Array(String)}
      AND status_code = 200 AND ts >= now64(3) - toIntervalSecond({ttl:UInt32})`, { hs, ttl: Math.round(ttl * 3600) })).map((r) => r.h));
    return xs.reduce((t, [e, b], i) => t + (ya.has(hs[i]) ? 0 : cost(ruta(e), b)), 0);
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Antecedentes de la persona natural con contrato de A32 (ADR 0034): contratos de la crisis de persona natural efectiva con
  // valor ≥ aud_pn_cuantia_min_cop, de mayor a menor. El documento no está en la base (la ingesta guarda PN-<hash>): se lee en el
  // momento de SECOP datos abiertos (jbjy-vk9h, gratis) y se comprueba que su hash es el proveedor_id antes de usarlo. Solo vive
  // en memoria y en croma_cache (interna). Antes de cada persona se mira que las tres consultas quepan; si no, se corta ahí.
  async function personasA32() {
    const pn = await q<{ id_contrato: string; proveedor_id: string; persona_natural: number; valor_txt: string }>(
      `SELECT id_contrato, proveedor_id, persona_natural, toString(valor) AS valor_txt FROM v_contratos_std
       WHERE es_crisis AND persona_natural_efectiva = 1 AND valor >= {min:Int64} ORDER BY v_contratos_std.valor DESC`, { min: num("aud_pn_cuantia_min_cop") });
    log(`fase 0 (persona natural de A32): ${pn.length} contratos`);
    if (!pn.length) return;
    const ids = pn.map((p) => `'${p.id_contrato.replace(/[^A-Za-z0-9.]/g, "")}'`).join(",");
    const url = `https://www.datos.gov.co/resource/jbjy-vk9h.json?$select=id_contrato,documento_proveedor&$where=${encodeURIComponent(`id_contrato in (${ids})`)}`;
    const filas = await (await fetch(url)).json() as { id_contrato: string; documento_proveedor: string }[];
    const docDe = new Map(filas.map((f) => [f.id_contrato, String(f.documento_proveedor ?? "")]));
    const seudonimo = (d: string) => `PN-${createHash("sha256").update(d).digest("hex").toUpperCase().slice(0, 16)}`;
    const ts = ahora();
    const vistos = new Set<string>();
    for (const p of pn) {
      if (vistos.has(p.proveedor_id)) continue;
      vistos.add(p.proveedor_id);
      const crudo = docDe.get(p.id_contrato) ?? "";
      // El documento tiene que ser el mismo que la ingesta convirtió en proveedor_id; si no, no se consulta.
      if (!crudo || (p.persona_natural === 1 ? seudonimo(crudo) : crudo) !== p.proveedor_id) { log(`  ${p.id_contrato}: el documento de SECOP no coincide con el seudónimo; no se consulta`); continue; }
      const ced = crudo.replace(/\D/g, "");
      const pasos: [string, Record<string, unknown>][] = [[rep.SANCIONES, { provider_document: ced, per_page: 100 }],
        [rep.CONTRALORIA, { document_number: ced, document_type: "CC" }], [rep.PROCURADURIA, { document_number: ced, document_type: "CC" }]];
      const falta = await costoDe(pasos);
      if (estimar) { estimado += falta; log(`  ${p.id_contrato}: ${falta} cr.`); continue; }
      if (gastado + falta > limite) { log(`  corte en ${p.id_contrato}: faltan ${falta} cr. y quedan ${limite - gastado}`); break; }
      const mot = `${motivoRep}: persona natural ${p.id_contrato}`;
      const san = await llamar<RepT.Sanciones>(pasos[0][0], pasos[0][1], mot);
      const fiscal = await llamar<RepT.Fiscal>(pasos[1][0], pasos[1][1], mot);
      const disc = await llamar<RepT.Disciplinario>(pasos[2][0], pasos[2][1], mot);
      if (!san && !fiscal && !disc) { log(`  ${p.id_contrato}: ninguna consulta respondió; no se escribe`); continue; }
      const ant = rep.antecedentesContratista({ san, fiscal, disc });
      await c.insert({ table: "pn_antecedentes", format: "JSONEachRow", values: [{
        proveedor_id: p.proveedor_id, evaluacion_id: `${motivoRep}:${p.id_contrato}:${Date.now()}`,
        con_sanciones: san ? 1 : 0, con_fiscal: fiscal ? 1 : 0, con_disciplinario: disc ? 1 : 0, antecedentes: ant.length,
        fuente: ant[0]?.fuente ?? "", croma_endpoint: ant[0]?.endpoint ?? "", detalle: rep.detalleContratista(ant, { san, fiscal, disc }), motivo: mot, ts }] });
      log(`  ${p.id_contrato} ($${Number(p.valor_txt).toLocaleString("es-CO")}): ${ant.length ? `${ant.length} antecedentes (${ant.map((x) => x.fuente).join(", ")})` : "sin antecedentes en firme"}; ${gastado} cr.`);
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Contratistas históricos (ADR 0035): los que solo firmaron antes del sismo o sin fecha (crisis_estado PRE_CRISIS y
  // SIN_FECHA) y nunca firmaron en la crisis (esos los cubre reputacion()). Solo empresas (NIT de sociedad, normalizado sin
  // guion ni puntos): las aud_reputacion_historico_top_empresas mayores por valor histórico, de mayor a menor. Las ya
  // auditadas o con perfil en croma_cache por otra corrida cuentan como cubiertas; lo que trajo esta corrida (su motivo)
  // sigue: reanudar es gratis. Personas naturales no (Ley 1581, decisión del usuario).
  //   1. por empresa, el embudo completo de reputacion(): base (14 cr.) y antecedentes de la cédula del representante legal
  //      (21 cr.), antes de pasar a la siguiente. Varios hilos; antes de cada empresa se reserva su embudo contra el tope.
  //   2. con evaluar: proveedores() desde la caché (0 cr.) para las empresas con base completa; S4, S5 y S6 no aplican.
  // Para en el primer 402 o al tope del proceso, y lo dice.
  async function historico() {
    const M = o.motivo ?? MOTIVO_HISTORICO;
    const enCache = async (endpoint: string, body: Record<string, unknown>) => {
      const r = await q<{ n: string }>(`SELECT toString(count()) AS n FROM croma_cache WHERE endpoint = {e:String} AND request_hash = {h:String}
        AND status_code = 200 AND ts >= now64(3) - toIntervalSecond({ttl:UInt32})`, { e: endpoint, h: keyOf(ruta(endpoint), body), ttl: Math.round(ttl * 3600) });
      return Number(r[0].n) > 0;
    };
    const costoDe = async (xs: [string, Record<string, unknown>][]) => {
      let t = 0;
      for (const [e, b] of xs) if (!(await enCache(e, b))) t += cost(ruta(e), b);
      return t;
    };
    const leer = <T>(e: string, b: Record<string, unknown>, motivo: string) => llamar<T>(e, b, motivo, true);
    const antecedentesCedula = (cedula: string): [string, Record<string, unknown>][] => [[rep.SANCIONES, { provider_document: cedula, per_page: 100 }],
      [rep.CONTRALORIA, { document_number: cedula, document_type: "CC" }], [rep.PROCURADURIA, { document_number: cedula, document_type: "CC" }]];
    const ANT = 21; // estimado de antecedentes por cédula (1 + 10 + 10) para no empezar un embudo que no cabe
    const cop = (x: string | number) => `$${Number(x).toLocaleString("es-CO")}`;

    // Empresas. doc: sin puntos; con guion, lo de antes del guion (el DV); 10 dígitos que empiezan por 8 o 9 se dejan como
    // los publica SECOP (el perfil los acepta así y reputacion() los consulta igual). Universo: las
    // aud_reputacion_historico_top_empresas mayores por valor histórico; las que ya estaban auditadas o en croma_cache por otra
    // corrida cuentan como cubiertas y no se consultan.
    const top = num("aud_reputacion_historico_top_empresas");
    const universo = await q<Fila & { cubierta: number }>(
      `WITH replaceRegexpAll(if(position(proveedor_id, '-') > 0, splitByChar('-', proveedor_id)[1], proveedor_id), '[^0-9]', '') AS d,
            crisis AS (SELECT DISTINCT proveedor_id FROM v_contratos_std WHERE es_crisis),
            mios AS (SELECT DISTINCT request_hash FROM croma_llamadas WHERE motivo LIKE {m:String} AND cache_hit = 0 AND status_code = 200),
            otros AS (SELECT DISTINCT JSONExtractString(request_json, 'document') AS doc FROM croma_cache
                      WHERE endpoint = {perfil:String} AND request_hash NOT IN (SELECT request_hash FROM mios))
       SELECT proveedor_id AS nit, any(d) AS doc, any(proveedor) AS razon_social, toString(count()) AS n, toString(sum(v.valor)) AS valor,
              groupUniqArray(rubro_sugerido) AS rubros, '0' AS max_contrato, toFloat64(0) AS part_rubro, '' AS rubro_top,
              toUInt8(proveedor_id IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')
                      OR any(d) IN (SELECT doc FROM otros) OR substring(any(d), 1, 9) IN (SELECT doc FROM otros)) AS cubierta
       FROM v_contratos_std AS v
       WHERE crisis_estado IN ('PRE_CRISIS', 'SIN_FECHA') AND persona_natural_efectiva = 0 AND match(d, '^[89][0-9]{8,9}$')
         AND proveedor_id NOT IN (SELECT proveedor_id FROM crisis)
       GROUP BY proveedor_id ORDER BY sum(v.valor) DESC LIMIT {top:UInt32}`, { m: `${M}%`, perfil: PERFIL, top });
    const empresas: Fila[] = universo.filter((f) => !f.cubierta);
    log(`las ${top} mayores empresas históricas: ${universo.length - empresas.length} ya cubiertas por otra corrida; ${empresas.length} por consultar (${cop(empresas.reduce((a, f) => a + Number(f.valor), 0))})`);

    const completos: Fila[] = [];
    let conAntecedentes = 0;
    let corte = "";
    // Hilos: las fuentes live (RUES, Contraloría, Procuraduría) tardan decenas de segundos; varios contratistas a la vez, cada
    // uno con su embudo completo, tomados en orden de valor. El presupuesto y el 402 son compartidos.
    let siguiente = 0;
    const enCurso = new Set<{ falta: number; acc: { n: number } }>();
    async function empresa(i: number, f: Fila) {
      const id = f.doc ?? f.nit;
      const doc = rep.sinDv(id);
      const asociativa = rep.esAsociativa(f.razon_social);
      const base: [string, Record<string, unknown>][] = [[PERFIL, { document: id, per_section: 25 }], [rep.SANCIONES, { provider_document: doc, per_page: 100 }],
        [rep.INSOLVENCIA, { document_number: doc, per_page: 20 }], [rep.PROPIEDAD, { document_number: doc }],
        ...(asociativa ? [] : [[RUES, { document_number: doc }] as [string, Record<string, unknown>]])];
      const falta = (await costoDe(base)) + (asociativa ? 0 : ANT);
      // Reserva: lo que pueden gastar los embudos en curso de los otros hilos cuenta antes de empezar este.
      const reservado = [...enCurso].reduce((a, x) => a + Math.max(0, x.falta - x.acc.n), 0);
      if (corte || agotado || gastado + reservado + falta > limite) {
        corte ||= `empresas: corte en el puesto ${i + 1} de ${empresas.length} (${f.nit}, ${cop(f.valor)}): ${agotado ? "Croma sin créditos (402)" : `faltan ~${falta} cr. y quedan ${limite - gastado - reservado} sin reservar`}`;
        return;
      }
      const yo = { falta, acc: { n: 0 } };
      enCurso.add(yo);
      try { await embudo(yo.acc); } finally { enCurso.delete(yo); }
     async function embudo(acc: { n: number }) {
      const mot = `${M}: proveedor ${f.nit}`;
      let ok = true;
      for (const [e, b] of base) if ((await llamar(e, b, mot, false, acc)) === null && (e === PERFIL || e === RUES)) ok = false;
      if (ok) completos.push(f);
      if (agotado) { corte ||= `empresas: Croma sin créditos (402) en el puesto ${i + 1} de ${empresas.length} (${f.nit}, ${cop(f.valor)})`; return; }
      if (!ok) { log(`  ${i + 1}. ${f.nit}: base incompleta (perfil o RUES falló); se sigue con el siguiente`); return; }
      const rues = asociativa ? null : await leer<Rues>(RUES, { document_number: doc }, mot);
      const cedula = rep.cedulaRepresentante(id, rues, await leer<RepT.Propiedad>(rep.PROPIEDAD, { document_number: doc }, mot), await leer<Perfil>(PERFIL, { document: id, per_section: 25 }, mot));
      if (cedula) {
        for (const [e, b] of antecedentesCedula(cedula)) await llamar(e, b, `${mot} (representante)`, false, acc);
        if (agotado) { corte ||= `empresas: Croma sin créditos (402) en los antecedentes del representante de ${f.nit} (puesto ${i + 1} de ${empresas.length})`; return; }
        conAntecedentes++;
      }
      log(`  ${i + 1}. ${f.nit} ${cop(f.valor)}: base${cedula ? " y antecedentes del representante" : ", sin cédula del representante"}; van ${gastado} cr.`);
     }
    }
    const hilos = Math.max(1, o.hilos ?? 1);
    await Promise.all(Array.from({ length: hilos }, async () => {
      while (!corte && !agotado && siguiente < empresas.length) { const i = siguiente++; await empresa(i, empresas[i]); }
    }));
    log(`empresas: ${completos.length} de ${empresas.length} con base completa, ${conAntecedentes} con antecedentes del representante; ${gastado} cr.`);

    log(corte ? `se detuvo: ${corte}` : `empresas: las ${top} mayores cubiertas (${completos.length} consultadas en esta corrida)`);

    if (o.evaluar) {
      // Todas las empresas históricas con base en croma_cache (de esta y de corridas anteriores de este motivo), no solo las de hoy.
      log("evaluación desde caché (0 cr.)");
      const conBase: Fila[] = [];
      for (const f of empresas) if (await enCache(PERFIL, { document: f.doc ?? f.nit, per_section: 25 })
        && (rep.esAsociativa(f.razon_social) || await enCache(RUES, { document_number: rep.sinDv(f.doc ?? f.nit) }))) conBase.push(f);
      soloCache = true;
      await proveedores(conBase, { procuraduria: 0, extras: true, motivo: `${M}: evaluacion`, soloNuevos: false, historico: true });
      soloCache = false;
      log(`evaluadas ${conBase.length} empresas históricas`);
    }
  }
}
