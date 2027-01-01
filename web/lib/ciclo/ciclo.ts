// Ciclo de auditoría en un cron de Vercel (ADR 0032, que reemplaza la parte de GitHub Actions de ADR 0022; PARAMETROS §21
// «Ciclo de auditoría»). Mismos pasos, mismo orden, mismas dependencias y misma bitácora que db/ciclo.sh, con el mismo SQL
// (db/ingesta, db/agentes, db/auditoria, db/queries): ClickHouse lee los datos abiertos con url(), la función solo orquesta.
//
// Dos fases, una por entrada del cron (una función de Vercel tiene tope de duración, PARAMETROS §21):
//   ingesta   — 1 schema (OMITIDO: el cron no corre DDL), 2 fngrd, 3 secop_contratos, 4 secop_procesos, 5 tvec, 6 amp,
//               7 historico, 8 historial_proveedor, 13 bogota (ADR 0038). Cuatro carriles en paralelo, que no se leen entre sí:
//               fngrd → secop_contratos → historial_proveedor · secop_procesos · tvec → amp → historico · bogota.
//   auditoria — 9 agentes, 10 croma_contratistas, 11 reputacion, 12 auditoria y el delta contra la corrida anterior.
//   todo      — las dos seguidas (a mano, o en un plan con más duración).
// Cada paso deja en ciclo_corridas una fila INICIADO y otra OK / ERROR / OMITIDO. El ciclo entero, una fila paso = 'ciclo'
// (orden 0): con ella se toma el turno (dos ciclos nunca se pisan) y se sabe si ya corrió.
import { randomBytes } from "node:crypto";
import type { ClickHouseClient } from "@clickhouse/client";
import { auditarConCroma } from "../auditoria/croma.ts";
import { correrSql, leer } from "./sql.ts";

export type Fase = "ingesta" | "auditoria" | "todo";
export const FASES: readonly Fase[] = ["ingesta", "auditoria", "todo"];
export type Estado = "INICIADO" | "OK" | "ERROR" | "OMITIDO";

export type FilaBitacora = {
  ciclo_id: string; orden: number; paso: string; estado: Estado; inicio: number; fin?: number | null;
  tabla?: string; filas_antes?: number; filas_despues?: number; detalle?: string; error?: string; corrida_id?: string; origen: string;
};
export type CicloActivo = { ciclo_id: string; desde: string };

/** Lo que el ciclo necesita de ClickHouse. Separado para probar el turno sin base (test/ciclo.test.ts). */
export interface Bitacora {
  registrar(f: FilaBitacora): Promise<void>;
  /** Ciclos con fila 'ciclo' INICIADO y sin cierre, empezados hace menos de ventanaSeg, del más antiguo al más nuevo. */
  activos(ventanaSeg: number): Promise<CicloActivo[]>;
  /** El último ciclo de esta fase que terminó OK hace menos de horas, o null. */
  ultimoOk(fase: Fase, horas: number): Promise<{ ciclo_id: string; fin: string } | null>;
}

export type ResultadoPaso = { orden: number; paso: string; estado: Exclude<Estado, "INICIADO">; segundos: number; filas_nuevas: number; detalle: string; error?: string };
export type ResultadoCiclo = {
  ciclo_id: string; fase: Fase; estado: "OK" | "ERROR" | "OCUPADO" | "YA_CORRIO"; segundos: number; motivo?: string;
  pasos: ResultadoPaso[]; delta?: Record<string, unknown>; criticos_nuevos?: Record<string, string>[]; resumen: string;
};

export type OpcCiclo = {
  fase: Fase;
  /** Duración máxima de la función en segundos (maxDuration de la ruta). */
  maxDuracion: number;
  /** Segundos antes del tope en que no se empieza un paso nuevo (PARAMETROS §21). */
  margen: number;
  /** Horas en que un ciclo OK de la misma fase vuelve a correr solo con forzar (PARAMETROS §21). */
  horasEntreCiclos: number;
  forzar?: boolean;
  /** Reemplaza ciclo_croma_presupuesto en este ciclo (0 = no consulta Croma). */
  presupuestoCroma?: number;
  origen: string;
  ahora?: () => number;
  log?: (s: string) => void;
};

const ms = (t: number) => new Date(t).toISOString().replace("T", " ").replace("Z", "");

/** El turno es del ciclo activo más antiguo (inicio, luego ciclo_id): dos que arrancan a la vez ven el mismo orden y uno solo sigue. */
export function quienTieneElTurno(activos: CicloActivo[], mio: string): CicloActivo | null {
  const primero = activos[0];
  return !primero || primero.ciclo_id === mio ? null : primero;
}

export function bitacoraClickHouse(c: ClickHouseClient): Bitacora {
  const fuerte = { select_sequential_consistency: "1" } as const; // el turno lee lo que otro ciclo acaba de escribir
  return {
    async registrar(f) {
      const fin = f.fin ?? null;
      await c.insert({ table: "ciclo_corridas", format: "JSONEachRow", values: [{
        ciclo_id: f.ciclo_id, orden: f.orden, paso: f.paso, estado: f.estado, inicio: ms(f.inicio), fin: fin === null ? null : ms(fin),
        duracion_ms: Math.max(0, (fin ?? f.inicio) - f.inicio), tabla: f.tabla ?? "", filas_antes: f.filas_antes ?? 0,
        filas_despues: f.filas_despues ?? f.filas_antes ?? 0, filas_nuevas: (f.filas_despues ?? f.filas_antes ?? 0) - (f.filas_antes ?? 0),
        detalle: (f.detalle ?? "").slice(0, 1000), error: (f.error ?? "").slice(0, 1000), corrida_id: f.corrida_id ?? "", origen: f.origen,
      }] });
    },
    async activos(ventanaSeg) {
      const rs = await c.query({ format: "JSONEachRow", clickhouse_settings: fuerte, query_params: { v: ventanaSeg },
        query: `SELECT ciclo_id, toString(min(inicio)) AS desde FROM ciclo_corridas
                WHERE paso = 'ciclo' AND inicio >= now64(3) - toIntervalSecond({v:UInt32})
                GROUP BY ciclo_id HAVING countIf(estado != 'INICIADO') = 0 ORDER BY min(inicio), ciclo_id` });
      return rs.json<CicloActivo>();
    },
    async ultimoOk(fase, horas) {
      const rs = await c.query({ format: "JSONEachRow", clickhouse_settings: fuerte, query_params: { f: `fase ${fase}`, h: horas },
        // el alias no puede llamarse fin: ClickHouse lo usaría en el WHERE en lugar de la columna
        query: `SELECT ciclo_id, toString(fin) AS termino FROM ciclo_corridas
                WHERE paso = 'ciclo' AND estado = 'OK' AND startsWith(detalle, {f:String}) AND fin >= now64(3) - toIntervalHour({h:UInt32})
                ORDER BY fin DESC LIMIT 1` });
      const [u] = await rs.json<{ ciclo_id: string; termino: string }>();
      return u ? { ciclo_id: u.ciclo_id, fin: u.termino } : null;
    },
  };
}

type Ctx = {
  c: ClickHouseClient; b: Bitacora; ciclo: string; o: OpcCiclo; limite: number; ahora: () => number; log: (s: string) => void;
  res: ResultadoPaso[]; estados: Map<string, Exclude<Estado, "INICIADO">>; nuevas: Map<string, number>;
};

/** Filas de la tabla del paso; undefined si no se pudo contar (un conteo fallido no es 0: daría filas nuevas negativas). */
async function contar(c: ClickHouseClient, sql: string, log: (l: string) => void): Promise<number | undefined> {
  if (!sql) return 0;
  try { const rs = await c.query({ query: sql, format: "JSONCompactEachRow" }); const [[n]] = await rs.json<[string | number]>(); return Number(n); }
  catch (e) { log(`   (no se pudo contar: ${e instanceof Error ? e.message : e})`); return undefined; }
}

async function omitir(x: Ctx, orden: number, paso: string, motivo: string) {
  const t = x.ahora();
  await x.b.registrar({ ciclo_id: x.ciclo, orden, paso, estado: "OMITIDO", inicio: t, fin: t, detalle: motivo, origen: x.o.origen });
  x.res.push({ orden, paso, estado: "OMITIDO", segundos: 0, filas_nuevas: 0, detalle: motivo });
  x.estados.set(paso, "OMITIDO");
  x.log(`== ${orden} ${paso}: OMITIDO (${motivo})`);
}

/** Corre un paso con su bitácora. Devuelve false si se omitió o falló. */
async function paso(x: Ctx, orden: number, nombre: string, conteo: string, tabla: string,
  correr: () => Promise<string[]>, corrida_id = ""): Promise<boolean> {
  if (x.ahora() > x.limite) {
    await omitir(x, orden, nombre, `sin tiempo en esta invocacion (tope de ${x.o.maxDuracion} s menos ${x.o.margen} s de margen): corre en el proximo ciclo`);
    return false;
  }
  const antes = await contar(x.c, conteo, x.log);
  const ini = x.ahora();
  x.log(`== ${orden} ${nombre}`);
  await x.b.registrar({ ciclo_id: x.ciclo, orden, paso: nombre, estado: "INICIADO", inicio: ini, tabla, filas_antes: antes, origen: x.o.origen });
  let lineas: string[] = [];
  let error = "";
  try { lineas = await correr(); } catch (e) { error = e instanceof Error ? e.message : String(e); }
  const fin = x.ahora();
  const despues = await contar(x.c, conteo, x.log);
  const nuevas = antes !== undefined && despues !== undefined ? despues - antes : 0;
  const estado = error ? "ERROR" : "OK";
  const detalle = (lineas.filter((l) => l.trim()).at(-1) ?? "").slice(0, 300);
  for (const l of lineas.slice(-15)) x.log(`   ${l}`);
  await x.b.registrar({ ciclo_id: x.ciclo, orden, paso: nombre, estado, inicio: ini, fin, tabla, filas_antes: antes, filas_despues: despues,
    detalle: error ? "" : detalle, error: error.slice(0, 900), corrida_id, origen: x.o.origen });
  const r: ResultadoPaso = { orden, paso: nombre, estado, segundos: Math.round((fin - ini) / 100) / 10, filas_nuevas: nuevas, detalle: error || detalle };
  if (error) r.error = error;
  x.res.push(r);
  x.estados.set(nombre, estado);
  x.nuevas.set(nombre, nuevas);
  x.log(`   -> ${estado} · ${r.segundos} s · ${r.filas_nuevas} filas nuevas`);
  return !error;
}

/** Omite el paso si su requisito falló en este ciclo (o, en la fase auditoria, en la última ingesta). */
async function depende(x: Ctx, orden: number, nombre: string, requisito: string): Promise<boolean> {
  if (x.estados.get(requisito) !== "ERROR") return true;
  await omitir(x, orden, nombre, `depende de ${requisito}, que fallo en este ciclo`);
  return false;
}

// ------------------------------------------------------------------------------------------------- ingesta (pasos 1-8)
async function ingesta(x: Ctx) {
  const { c } = x;
  await omitir(x, 1, "schema", "el cron no aplica DDL: db/schema.sql se aplica con db/apply.sh al desplegar (ADR 0032)");
  const carrilSecop = async () => {
    await paso(x, 2, "fngrd", "SELECT count() FROM operadores_fngrd FINAL", "operadores_fngrd", async () => [
      ...await correrSql(c, "db/ingesta/fngrd_transferencias.sql", { csv: leer("db/fuentes/fngrd_sismo_transferencias.csv") }),
      ...await correrSql(c, "db/ingesta/fngrd_operadores.sql", { mapa: leer("db/fuentes/fngrd_sismo_operadores.csv") }),
    ]);
    if (await depende(x, 3, "secop_contratos", "fngrd"))
      await paso(x, 3, "secop_contratos", "SELECT count() FROM contratos_observados FINAL", "contratos_observados",
        () => correrSql(c, "db/ingesta/secop_contratos.sql", { solo_ids: "" }));
    if (await depende(x, 8, "historial_proveedor", "secop_contratos"))
      await paso(x, 8, "historial_proveedor", "SELECT count() FROM proveedor_historial FINAL", "proveedor_historial", async () => {
        const lotes = await correrSql(c, "db/ingesta/historial_nits.sql", { solo_nuevos: 1, lote: 40 });
        if (!lotes.length) return ["OK: ningun NIT nuevo de la crisis sin historial"];
        const version = x.ahora();
        const out: string[] = [];
        const todos: string[] = [];
        for (const l of lotes) {
          const nits = JSON.parse(l.replaceAll("'", '"')) as string[]; // TSVRaw de un Array(String) de solo dígitos: ['1','2']
          todos.push(...nits);
          out.push(...await correrSql(c, "db/ingesta/historial_lote.sql", { nits, version }));
        }
        return [...out, ...await correrSql(c, "db/ingesta/historial_cierre.sql", { nits: todos, version })];
      });
  };
  const carrilProcesos = () => paso(x, 4, "secop_procesos", "SELECT count() FROM procesos_observados FINAL", "procesos_observados",
    () => correrSql(c, "db/ingesta/secop_procesos.sql"));
  const carrilTvec = async () => {
    await paso(x, 5, "tvec", "SELECT count() FROM tvec_ordenes FINAL", "tvec_ordenes", () => correrSql(c, "db/ingesta/tvec.sql", { amp: 0, desde: "" }));
    await paso(x, 6, "amp", "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026'", "precios_referencia", async () => [
      ...await correrSql(c, "db/ingesta/amp_techos.sql", { json: leer("db/precios/cce_amp_ayudas_2026_techos.json") }),
      ...await correrSql(c, "db/ingesta/tvec.sql", { amp: 1, desde: "" }),
    ]);
    if (!(await depende(x, 7, "historico", "tvec"))) return;
    const conteoTvec = "SELECT count() FROM precios_referencia FINAL WHERE fuente = 'TVEC'";
    const pt = await contar(c, conteoTvec, x.log);
    if ((x.nuevas.get("tvec") ?? 0) > 0 || pt === 0)
      await paso(x, 7, "historico", conteoTvec, "precios_referencia", () => correrSql(c, "db/ingesta/historico_precios.sql"));
    else await omitir(x, 7, "historico", `sin ordenes nuevas de la TVEC: los ${pt} precios unitarios TVEC siguen vigentes`);
  };
  const carrilBogota = () => paso(x, 13, "bogota", "SELECT count() FROM contratos_bogota FINAL", "contratos_bogota",
    () => correrSql(c, "db/ingesta/bogota_contratos.sql"));
  await Promise.all([carrilSecop(), carrilProcesos(), carrilTvec(), carrilBogota()]);
}

// ----------------------------------------------------------------------------------------------- auditoria (pasos 9-12)
async function auditoria(x: Ctx) {
  const { c } = x;
  // En la fase auditoria sola, las dependencias de secop_contratos salen de la última ingesta (otra invocación del cron).
  if (!x.estados.has("secop_contratos")) {
    const rs = await c.query({ format: "JSONEachRow", query: `SELECT toString(estado) AS estado FROM v_ciclo_pasos
      WHERE paso = 'secop_contratos' AND estado != 'INICIADO' AND inicio >= now64(3) - toIntervalHour(36) ORDER BY inicio DESC LIMIT 1` });
    const [u] = await rs.json<{ estado: Exclude<Estado, "INICIADO"> }>();
    if (u?.estado === "ERROR") x.estados.set("secop_contratos", "ERROR");
  }
  await paso(x, 9, "agentes", "SELECT count() FROM alertas FINAL WHERE emergencia_id = 'observacion' AND estado = 'ABIERTA'", "alertas", async () => {
    const v = x.ahora();
    const out: string[] = [];
    for (const f of ["C1_fraccionamiento", "C2_concentracion", "C3_posible_duplicado", "C4_monto_atipico", "C5_ejecucion"])
      out.push(...await correrSql(c, "db/agentes/alertas.sql", { regla: f.slice(0, 2), v }, { consulta: leer(`db/agentes/${f}.sql`) }));
    return out;
  });

  // Croma: un presupuesto por ciclo (ciclo_croma_presupuesto, §21). Nunca se gasta sin presupuesto: sin él, con 0 o sin llave,
  // los pasos quedan OMITIDO y no llaman. Lo que gasta croma_contratistas se descuenta antes de darle el resto a reputacion.
  const creditos = "SELECT toUInt64(sum(creditos)) FROM croma_llamadas";
  let p = x.o.presupuestoCroma;
  if (p === undefined) {
    const rs = await c.query({ format: "JSONEachRow", query: `SELECT toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))
      WHERE clave = 'ciclo_croma_presupuesto'` });
    const [r] = await rs.json<{ v: number }>();
    p = r && Number.isFinite(r.v) && r.v >= 0 ? Math.floor(r.v) : undefined;
  }
  const c0 = await contar(c, creditos, x.log);
  const llave = Boolean(process.env.CROMA_API_KEY);
  if (await depende(x, 10, "croma_contratistas", "secop_contratos")) {
    let pend = "los contratistas de la crisis sin verificar";
    try { pend = (await correrSql(c, "db/queries/46_ciclo_pendientes_croma.sql"))[0] ?? pend; } catch {}
    if (p === undefined) await omitir(x, 10, "croma_contratistas", "sin ciclo_croma_presupuesto en parametros: no se gasta sin presupuesto");
    else if (p === 0) await omitir(x, 10, "croma_contratistas", `presupuesto 0: ${pend} quedan NO_AUDITADO`);
    else if (!llave) await omitir(x, 10, "croma_contratistas", `sin CROMA_API_KEY: ${pend} quedan NO_AUDITADO`);
    else await paso(x, 10, "croma_contratistas", "SELECT count() FROM proveedores FINAL WHERE emergencia_id = 'auditoria'", "proveedores", async () => {
      const out: string[] = [];
      await auditarConCroma("nuevos", { presupuesto: p, procuraduria: 0, cliente: c, log: (s) => out.push(s) });
      return out;
    });
  }
  if (await depende(x, 11, "reputacion", "secop_contratos")) {
    const c1 = await contar(c, creditos, x.log);
    // Sin poder contar lo gastado no se sabe cuánto queda: se toma 0 (nunca se gasta sin presupuesto).
    const r = c0 === undefined || c1 === undefined ? 0 : Math.max(0, (p ?? 0) - (c1 - c0));
    if (p === undefined || r === 0) await omitir(x, 11, "reputacion", `sin creditos del ciclo para reputacion (presupuesto ${p ?? "?"}, quedan 0): no se gasta sin presupuesto`);
    else if (!llave) await omitir(x, 11, "reputacion", "sin CROMA_API_KEY");
    else await paso(x, 11, "reputacion", creditos, "croma_llamadas", async () => {
      const out: string[] = [];
      await auditarConCroma("reputacion", { presupuesto: r, cliente: c, log: (s) => out.push(s) });
      return [...out, ...await correrSql(c, "db/auditoria/senales_vinculos.sql")];
    });
  }
  const corrida = `${x.ciclo}-aud`;
  await paso(x, 12, "auditoria", `SELECT count() FROM hallazgos_contrato WHERE corrida_id = '${corrida}'`, "hallazgos_contrato",
    () => correrSql(c, "db/auditoria/corrida.sql", { corrida }, { dedup: corrida }), corrida);
}

async function delta(c: ClickHouseClient) {
  const leerJson = async (ruta: string) => (await c.query({ query: leer(ruta).replace(/;\s*$/, ""), format: "JSONEachRow" })).json<Record<string, string>>();
  const [d] = await leerJson("db/queries/44_auditoria_delta_resumen.sql");
  const criticos = d && Number(d.criticos_nuevos) > 0 ? await leerJson("db/queries/47_ciclo_criticos_nuevos.sql") : [];
  return { d, criticos };
}

function resumen(r: Omit<ResultadoCiclo, "resumen">): string {
  const l = [`ciclo ${r.ciclo_id} (fase ${r.fase}): ${r.estado} en ${r.segundos} s${r.motivo ? ` — ${r.motivo}` : ""}`];
  for (const p of r.pasos) l.push(`  ${p.orden} ${p.paso}: ${p.estado} · ${p.segundos} s · ${p.filas_nuevas} filas nuevas${p.detalle ? ` · ${p.detalle}` : ""}`);
  const d = r.delta;
  if (d) {
    l.push(Number(d.hay_anterior) ? `delta ${d.corrida_anterior} → ${d.corrida_actual}: entran a MEDIO o más ${d.entran_medio_o_mas}, salen ${d.salen_medio_o_mas}, cambios de nivel ${d.cambios_nivel}, CRÍTICO nuevos ${d.criticos_nuevos}, hallazgos nuevos ${d.hallazgos_nuevos}, desaparecidos ${d.hallazgos_desaparecidos}, contratistas auditados con Croma ${d.contratistas_auditados}`
      : `primera corrida (${d.corrida_actual}): no hay con qué comparar`);
    l.push(`contratistas de la crisis sin auditar con Croma (NO_AUDITADO, no significa limpios): ${d.contratistas_sin_auditar}, por $${Math.round(Number(d.valor_sin_auditar) / 1e6)} M`);
  }
  for (const k of r.criticos_nuevos ?? []) l.push(`  CRÍTICO nuevo: ${k.id_contrato} · ${k.entidad} · ${k.proveedor} · $${k.valor_millones} M · ${k.nivel_anterior} (${k.score_anterior}) → ${k.nivel_actual} (${k.score_actual})`);
  return l.join("\n");
}

/** Corre una fase del ciclo. Nunca lanza por un paso que falla: queda ERROR en la bitácora y en el resultado. */
export async function correrCiclo(c: ClickHouseClient, o: OpcCiclo, b: Bitacora = bitacoraClickHouse(c)): Promise<ResultadoCiclo> {
  const ahora = o.ahora ?? Date.now;
  const log = o.log ?? ((s: string) => console.log(s));
  const t0 = ahora();
  // Sufijo al azar: dos invocaciones en el mismo milisegundo (entrega doble del cron) no comparten id ni turno.
  const ciclo = `ciclo-${t0}-${randomBytes(2).toString("hex")}`;
  const fin = (r: Omit<ResultadoCiclo, "resumen" | "segundos">): ResultadoCiclo => {
    const out = { ...r, segundos: Math.round((ahora() - t0) / 100) / 10 };
    return { ...out, resumen: resumen(out) };
  };

  // Ya corrió: un reintento de la misma ejecución del cron no repite la fase (la corrida de auditoría dejaría un delta vacío).
  if (!o.forzar) {
    const u = await b.ultimoOk(o.fase, o.horasEntreCiclos);
    if (u) {
      const r = fin({ ciclo_id: ciclo, fase: o.fase, estado: "YA_CORRIO", motivo: `la fase ${o.fase} ya corrio OK en ${u.ciclo_id} (fin ${u.fin}); forzar=1 para repetir`, pasos: [] });
      log(r.resumen);
      return r;
    }
  }
  // Turno: se registra el inicio y se mira quién llegó primero entre los ciclos sin cierre de la ventana.
  const detalle = `fase ${o.fase}`;
  await b.registrar({ ciclo_id: ciclo, orden: 0, paso: "ciclo", estado: "INICIADO", inicio: t0, detalle, origen: o.origen });
  let otro: CicloActivo | null;
  try { otro = quienTieneElTurno(await b.activos(o.maxDuracion + 60), ciclo); }
  catch (e) { // sin poder leer el turno no se corre; se cierra el inicio para no bloquear al siguiente
    const error = `no se pudo leer el turno: ${e instanceof Error ? e.message : e}`;
    await b.registrar({ ciclo_id: ciclo, orden: 0, paso: "ciclo", estado: "ERROR", inicio: t0, fin: ahora(), detalle, error, origen: o.origen }).catch(() => {});
    throw e;
  }
  if (otro) {
    const motivo = `otro ciclo en curso: ${otro.ciclo_id} (desde ${otro.desde}); este no corre`;
    await b.registrar({ ciclo_id: ciclo, orden: 0, paso: "ciclo", estado: "OMITIDO", inicio: t0, fin: ahora(), detalle: `${detalle}: ${motivo}`, origen: o.origen });
    const r = fin({ ciclo_id: ciclo, fase: o.fase, estado: "OCUPADO", motivo, pasos: [] });
    log(r.resumen);
    return r;
  }

  const x: Ctx = { c, b, ciclo, o, ahora, log, limite: t0 + (o.maxDuracion - o.margen) * 1000, res: [], estados: new Map(), nuevas: new Map() };
  log(`ciclo ${ciclo} (fase ${o.fase}, ${o.origen})`);
  let fallo = "";
  try {
    if (o.fase !== "auditoria") await ingesta(x);
    if (o.fase !== "ingesta") await auditoria(x);
  } catch (e) { fallo = e instanceof Error ? e.message : String(e); } // la bitácora misma falló
  let d: Awaited<ReturnType<typeof delta>> | undefined;
  if (x.estados.get("auditoria") === "OK") { try { d = await delta(c); } catch (e) { log(`no se pudo leer el delta: ${e instanceof Error ? e.message : e}`); } }

  const errores = x.res.filter((p) => p.estado === "ERROR").length;
  const estado = errores || fallo ? "ERROR" : "OK";
  const pasos = [...x.res].sort((a, b) => a.orden - b.orden);
  const r = fin({ ciclo_id: ciclo, fase: o.fase, estado, pasos, motivo: fallo || (errores ? `${errores} paso(s) con error` : undefined), delta: d?.d, criticos_nuevos: d?.criticos });
  try {
    await b.registrar({ ciclo_id: ciclo, orden: 0, paso: "ciclo", estado: estado === "OK" ? "OK" : "ERROR", inicio: t0, fin: ahora(),
      detalle: `${detalle}: ${pasos.length} pasos`, error: estado === "OK" ? "" : (r.motivo ?? "error"), corrida_id: x.estados.get("auditoria") === "OK" ? `${ciclo}-aud` : "", origen: o.origen });
  } catch (e) { log(`no se pudo cerrar el ciclo en la bitácora: ${e instanceof Error ? e.message : e}`); }
  log(r.resumen);
  return r;
}
