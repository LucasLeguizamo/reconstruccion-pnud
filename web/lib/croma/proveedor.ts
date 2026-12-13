// Validar un proveedor con Croma (PARAMETROS §5, §11; SPEC §1.1). Solo servidor: lee y escribe ClickHouse y llama a
// Croma con CROMA_API_KEY. El resto de la app no conoce la API: entra por validarProveedor().
//
// Por cada fuente (secop/profile 1 cr., rues/entity-by-nit 10 cr.):
//   1. caché primero: croma_cache con status 200 y ts dentro de croma_cache_ttl_horas → 0 créditos.
//   2. si no, presupuesto: créditos gastados (db/queries/15_croma_creditos.sql) + costo ≤ croma_creditos_tope_demo;
//      si se pasa, no llama y lo dice.
//   3. llama; guarda la respuesta cruda en croma_cache (append-only: fila nueva con ts y créditos) y el intento en
//      croma_llamadas (también los fallidos y los que salen de caché, con 0 créditos).
// Fallback explícito: si una de las dos fuentes no responde, no hay validación a medias ni datos simulados. No se
// escribe proveedor ni señales; se devuelve el motivo y el ledger guarda el intento.
//
// PII (Ley 1581): dirección → proveedores.direccion; representante legal y teléfono/email → personas_pii. Las señales,
// las alertas y la respuesta de la acción no llevan PII. croma_cache.response_json es copia cruda de la fuente (PII):
// nunca sale por /api/v1 (lib/publico solo lee las tablas de la allowlist de redaccion.ts).
import { createHash } from "node:crypto";
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente } from "../ch.ts";
import { sql } from "../publico/ch.ts";
import { CromaError, cost, createCroma, keyOf } from "./cliente.ts";
import {
  CLAVES_SCORE, PERFIL, RUES, decidir, evaluarSenales, normalizarNit, presupuesto, ruta,
  type Estado, type Perfil, type PrmScore, type Rues, type Senal,
} from "./senales.ts";

// Un cliente por proceso: así un 402 (sin créditos) es terminal para todo el proceso (regla 9 de la skill).
// Sin caché ni ledger en disco: la caché y el ledger son croma_cache y croma_llamadas.
const croma = createCroma({ store: null, ledgerPath: null });

const aCH = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");
const ahora = () => aCH(new Date());
// Fecha de Croma (ISO con zona) → DateTime64 de ClickHouse en UTC; null si no se entiende.
const fechaCH = (x: unknown) => { const d = new Date(String(x ?? "")); return x && !Number.isNaN(d.getTime()) ? aCH(d) : null; };
const FUERTE = { select_sequential_consistency: "1" } as const;

async function filas<T>(c: ClickHouseClient, query: string, query_params: Record<string, unknown> = {}) {
  const rs = await c.query({ query, query_params, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return rs.json<T>();
}

export type Consulta<T> =
  | { ok: true; data: T; as_of: string; fuente: "cache" | "red"; creditos: number }
  | { ok: false; motivo: string };

// Cuenta de Croma en uso: huella de CROMA_API_KEY (no se puede volver a la clave). Varias instancias comparten la base
// con claves distintas; el tope se cuenta por cuenta. Sin clave no hay cuenta y la llamada falla por falta de clave.
export function cuentaCroma(): string {
  const k = process.env.CROMA_API_KEY;
  return k ? createHash("sha256").update(k).digest("hex").slice(0, 12) : "sin-clave";
}

// Créditos ya gastados por esta cuenta (todas las emergencias): fila «(total)» de 15_croma_creditos.sql.
export async function creditosGastados(c: ClickHouseClient = cliente()): Promise<number> {
  const r = await filas<{ endpoint: string; creditos_gastados: string }>(c, sql("15_croma_creditos.sql"), { emergencia_id: "", cuenta: cuentaCroma() });
  return Number(r.find((x) => x.endpoint === "(total)")?.creditos_gastados ?? 0);
}

async function ledger(c: ClickHouseClient, f: {
  emergencia_id: string; endpoint: string; hash: string; motivo: string; cache_hit: boolean; creditos: number; status: number; ms: number; error?: string;
}) {
  await c.insert({
    table: "croma_llamadas", format: "JSONEachRow",
    values: [{ id: crypto.randomUUID(), ts: ahora(), emergencia_id: f.emergencia_id, endpoint: f.endpoint, request_hash: f.hash,
      motivo: f.motivo, cache_hit: f.cache_hit ? 1 : 0, creditos: f.creditos, status_code: f.status, latencia_ms: f.ms, error: f.error ?? "", fuente_simulada: 0, cuenta: cuentaCroma() }],
  });
}

// Una consulta a Croma con caché en ClickHouse y tope de créditos. `ttl_horas` y `tope` salen de parametros (§11).
export async function consultar<T>(c: ClickHouseClient, endpoint: string, body: Record<string, unknown>,
  ctx: { emergencia_id: string; motivo: string; ttl_horas: number; tope: number }): Promise<Consulta<T>> {
  const path = ruta(endpoint);
  const hash = keyOf(path, body);
  const t0 = Date.now();
  const hit = await filas<{ response_json: string; as_of: string }>(c,
    `SELECT response_json, toString(as_of) AS as_of FROM croma_cache
     WHERE endpoint = {en:String} AND request_hash = {h:String} AND status_code = 200
       AND ts >= now64(3) - toIntervalSecond({ttl:UInt32})
     ORDER BY ts DESC LIMIT 1`, { en: endpoint, h: hash, ttl: Math.round(ctx.ttl_horas * 3600) });
  if (hit.length) {
    await ledger(c, { ...ctx, endpoint, hash, cache_hit: true, creditos: 0, status: 200, ms: Date.now() - t0 });
    return { ok: true, data: JSON.parse(hit[0].response_json) as T, as_of: hit[0].as_of, fuente: "cache", creditos: 0 };
  }

  const costo = cost(path, body);
  const p = presupuesto(await creditosGastados(c), costo, ctx.tope);
  if (!p.ok) {
    await ledger(c, { ...ctx, endpoint, hash, cache_hit: false, creditos: 0, status: 0, ms: 0, error: p.motivo });
    return { ok: false, motivo: `${endpoint}: ${p.motivo}` };
  }
  try {
    const data = await croma.call<T>(path, body);
    const ultimo = croma.ledger().at(-1);
    const creditos = ultimo?.credits ?? costo;
    const ts = ahora();
    const as_of = fechaCH((data as { as_of?: string | null })?.as_of) ?? ts; // live (RUES): el dato es de este momento
    await c.insert({
      table: "croma_cache", format: "JSONEachRow",
      values: [{ endpoint, request_hash: hash, request_json: JSON.stringify(body), response_json: JSON.stringify(data),
        status_code: ultimo?.status ?? 200, as_of, creditos, ts }],
    });
    await ledger(c, { ...ctx, endpoint, hash, cache_hit: false, creditos, status: ultimo?.status ?? 200, ms: Date.now() - t0 });
    return { ok: true, data, as_of, fuente: "red", creditos };
  } catch (err) {
    const e = err instanceof CromaError ? err : null;
    const motivo = e
      ? e.status === 402 ? "Croma sin créditos (402): no se reintenta en este proceso"
        : e.code === "missing_api_key" ? "falta CROMA_API_KEY en el servidor"
        : `Croma respondió ${e.status} ${e.code}`
      : `Croma no respondió (${(err as Error).message})`;
    await ledger(c, { ...ctx, endpoint, hash, cache_hit: false, creditos: 0, status: e?.status ?? 0, ms: Date.now() - t0, error: motivo });
    return { ok: false, motivo: `${endpoint}: ${motivo}` };
  }
}

export type Validacion =
  | { ok: true; nit: string; razon_social: string; score: number; estado: Estado; senales: Senal[]; creditos: number; desde_cache: string[]; evaluacion_id: string }
  | { ok: false; nit: string; motivo: string; creditos: number };

const PRM = [...CLAVES_SCORE, "croma_cache_ttl_horas", "croma_creditos_tope_demo", "dias_inscripcion_temprana"] as const;

export async function validarProveedor(emergencia_id: string, nitEntrada: string, usuario: string, c: ClickHouseClient = cliente()): Promise<Validacion> {
  const nit = normalizarNit(nitEntrada);
  if (!nit) return { ok: false, nit: nitEntrada, motivo: `«${nitEntrada}» no es un NIT (solo dígitos, 6 a 15, sin dígito de verificación)`, creditos: 0 };

  const [prmFilas, emer, previo] = await Promise.all([
    filas<{ clave: string; v: number }>(c, `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3))
      WHERE clave IN ({k:Array(String)})`, { e: emergencia_id, k: [...PRM] }),
    filas<{ d: string }>(c, `SELECT toString(toDate(declaratoria_ts)) AS d FROM emergencias FINAL WHERE id = {e:String}`, { e: emergencia_id }),
    filas<{ fecha_inscripcion: string; municipio_dane: string; vinculos: unknown[] }>(c,
      `SELECT toString(fecha_inscripcion) AS fecha_inscripcion, municipio_dane, vinculos FROM proveedores FINAL
       WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e: emergencia_id, n: nit }),
  ]);
  if (!emer.length) return { ok: false, nit, motivo: `la emergencia ${emergencia_id} no existe`, creditos: 0 };
  const prm = Object.fromEntries(prmFilas.map((r) => [r.clave, Number(r.v)])) as Record<(typeof PRM)[number], number>;
  const falta = PRM.filter((k) => prm[k] === undefined);
  if (falta.length) return { ok: false, nit, motivo: `faltan parámetros: ${falta.join(", ")}`, creditos: 0 }; // falla cerrado

  const ctx = { emergencia_id, motivo: `validar proveedor ${nit}`, ttl_horas: prm.croma_cache_ttl_horas, tope: prm.croma_creditos_tope_demo };
  // Barato primero (SPEC §1.1): el perfil SECOP (1 cr.) y luego RUES (10 cr.).
  const perfil = await consultar<Perfil>(c, PERFIL, { document: nit }, ctx);
  const rues = await consultar<Rues>(c, RUES, { document_number: nit }, ctx);
  const creditos = (perfil.ok ? perfil.creditos : 0) + (rues.ok ? rues.creditos : 0);
  if (!perfil.ok || !rues.ok) {
    const motivos = [perfil, rues].filter((x) => !x.ok).map((x) => (x as { motivo: string }).motivo);
    return { ok: false, nit, creditos, motivo: `No se validó: ${motivos.join(" · ")}. Sin las dos fuentes no se decide el estado (no hay datos simulados); el proveedor queda como estaba.` };
  }

  const hoy = new Date();
  const senales = evaluarSenales({ rues: rues.data, perfil: { ...perfil.data, as_of: perfil.as_of }, prm: prm as PrmScore, declaratoria: emer[0].d, hoy, rues_as_of: rues.as_of });
  const { score, estado } = decidir(senales, prm as PrmScore);
  const evaluacion_id = crypto.randomUUID();
  const ts = ahora();
  const ent = rues.data.found ? rues.data.entity ?? null : null;
  const sup = perfil.data.supplier ?? null;
  const razon_social = ent?.name || sup?.name || nit;

  // PII → personas_pii (representante legal principal de RUES o, si no hay, el de SECOP; contacto de SECOP).
  const rep = rues.data.related_parties?.find((r) => /principal/i.test(r.role ?? "")) ?? rues.data.related_parties?.[0];
  const pii: Record<string, unknown>[] = [];
  const version = Date.now();
  const repNombre = rep?.name ?? sup?.legal_rep_name ?? "";
  if (repNombre) pii.push({ id: `croma:${nit}:rep`, relacion: "REPRESENTANTE_LEGAL", tipo_documento: rep?.document_type ?? sup?.legal_rep_document_type ?? "",
    documento: rep?.document_number ?? sup?.legal_rep_document ?? "", nombre: repNombre, finalidad: "validación de proveedor (PARAMETROS §5)", version, ts });
  if (sup?.phone || sup?.email) pii.push({ id: `croma:${nit}:contacto`, relacion: "CONTACTO", telefono: sup.phone ?? "", email: sup.email ?? "",
    finalidad: "validación de proveedor (PARAMETROS §5)", version, ts });
  if (pii.length) await c.insert({ table: "personas_pii", format: "JSONEachRow", values: pii });

  const declaratoria = new Date(`${emer[0].d}T00:00:00Z`);
  const fecha_inscripcion = previo[0]?.fecha_inscripcion ?? hoy.toISOString().slice(0, 10);
  const tardia = (new Date(`${fecha_inscripcion}T00:00:00Z`).getTime() - declaratoria.getTime()) / 86_400_000 > prm.dias_inscripcion_temprana;
  await c.insert({
    table: "proveedor_senales", format: "JSONEachRow",
    values: senales.map((s) => ({ emergencia_id, nit, evaluacion_id, codigo: s.codigo, disparada: s.disparada ? 1 : 0, puntos: s.puntos,
      valor: s.valor, umbral: s.umbral, fuente: s.fuente, croma_endpoint: s.croma_endpoint, as_of: s.as_of, fuente_simulada: 0, detalle: s.detalle, ts })),
  });
  await c.insert({
    table: "proveedores", format: "JSONEachRow",
    values: [{
      emergencia_id, nit, razon_social, fecha_matricula: ent?.registration_date?.slice(0, 10) ?? null, ciiu: ent?.primary_activity?.code ?? "",
      direccion: sup?.address ?? "", municipio_dane: previo[0]?.municipio_dane ?? "", estado_rues: ent?.registration_status ?? (rues.data.found ? "" : "SIN_MATRICULA"),
      ultimo_anio_renovado: Number(ent?.last_renewed_year ?? 0) || 0, fecha_inscripcion, inscripcion_tardia: tardia ? 1 : 0,
      estado, score, evaluacion_id, rep_legal_pii_id: repNombre ? `croma:${nit}:rep` : "",
      contacto_pii_id: sup?.phone || sup?.email ? `croma:${nit}:contacto` : "", vinculos: previo[0]?.vinculos ?? [], version, usuario, ts,
    }],
  });
  // Toda señal disparada queda también como alerta explicable (regla, número observado, umbral, texto).
  const disparadas = senales.filter((s) => s.disparada);
  if (disparadas.length) await c.insert({
    table: "alertas", format: "JSONEachRow",
    values: disparadas.map((s) => ({
      id: `${evaluacion_id}:${s.codigo}`, emergencia_id, regla: s.codigo, nivel: estado === "NO_VALIDADO" ? "BLOQUEA" : "ALERTA",
      entidad_tipo: "PROVEEDOR", entidad_id: nit, valor: s.valor_num, umbral: s.umbral_num, unidad: s.unidad,
      // Sin NIT ni razón social (Ley 1581, ADR 0024): puede ser la cédula y el nombre de una persona natural; el
      // proveedor va en entidad_id y la lectura pública lo oculta si es persona natural efectiva.
      detalle: `${s.detalle}. +${s.puntos} puntos; score ${score} → ${estado}`,
      evidencia: JSON.stringify({ evaluacion_id, croma_endpoint: s.croma_endpoint, as_of: s.as_of, usuario }), version, ts,
    })),
  });
  return {
    ok: true, nit, razon_social, score, estado, senales, creditos, evaluacion_id,
    desde_cache: [perfil, rues].flatMap((x, i) => (x.fuente === "cache" ? [[PERFIL, RUES][i]] : [])),
  };
}
