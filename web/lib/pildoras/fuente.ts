// Fuente real de los hechos: las mismas lecturas que la API pública (/api/v1), con el cliente de solo lectura y la
// allowlist de redaccion.ts. Lo que llega a hechos.ts (y de ahí a Claude) ya pasó por la redacción de PII.
import { leer } from "../publico/ch.ts";
import { cuadre } from "../publico/datos.ts";
import { proyectar } from "../publico/redaccion.ts";
import { PILDORA, PILDORA_SECOP, VIGIA } from "./config.ts";
import { TIPOS_EVENTO } from "./hechos.ts";
import { esHoraDeResumen, type Candidatos, type Historial } from "./vigia.ts";
import type { AlertaSecop, PanoramaSecop } from "./secop.ts";
import type { Fuente } from "./generar.ts";
import type { Pildora } from "./almacen.ts";

export const fuentePublica: Fuente = {
  async evento(e, id) {
    const f = await leer(
      `SELECT id, toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, regla, tipo_intentado, proveedor_nit, usuario, motivo
       FROM eventos_libro WHERE emergencia_id = {e:String} AND id = {id:String} LIMIT 1`, { e, id });
    // proyectar = allowlist del libro público; luego solo los campos que necesita la píldora (sin NIT, usuario ni motivo).
    const p = proyectar("libro", f)[0];
    return p && { id: String(p.id), ts: String(p.ts), tipo: String(p.tipo), rubro: String(p.rubro), monto: Number(p.monto),
      regla: String(p.regla ?? ""), tipo_intentado: String(p.tipo_intentado ?? "") };
  },
  async rechazosConRegla(e, regla) {
    const r = await leer<{ n: number }>(
      `SELECT count() AS n FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND regla = {r:String}`, { e, r: regla });
    return Number(r[0]?.n ?? 0);
  },
  async disponibleDespues(e, rubro, ts) {
    const c = await cuadre(e, ts);
    return Number(c.rubros.find((r) => r.rubro === rubro)?.disponible ?? 0);
  },
  async dia(e, fecha) {
    const p = { e, f: fecha, z: PILDORA.zona_horaria };
    const [a, r] = await Promise.all([
      leer<{ asignado: number; n: number }>(
        `SELECT sum(monto) AS asignado, count() AS n FROM eventos_libro
         WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND toDate(ts, {z:String}) = toDate({f:String})`, p),
      leer<{ regla: string; n: number }>(
        `SELECT regla, count() AS n FROM eventos_libro
         WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND toDate(ts, {z:String}) = toDate({f:String})
         GROUP BY regla ORDER BY n DESC, regla`, p),
    ]);
    return { asignado: Number(a[0]?.asignado ?? 0), asignaciones: Number(a[0]?.n ?? 0), detenidos: r.map((x) => ({ regla: x.regla, n: Number(x.n) })) };
  },
  async proveedores(e) {
    return leer<{ nit: string; razon_social: string }>(`SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}`, { e });
  },
  // SECOP: la alerta abierta de los agentes y su contrato de contratos_observados (datos abiertos). Sin NIT ni documento
  // del proveedor; el nombre solo si es empresa, y solo para que el verificador lo prohíba (secop.ts).
  async secop(alerta_id) {
    const f = await leer<Record<string, string | number>>(
      `SELECT a.id AS alerta_id, toString(a.regla) AS regla, toFloat64(a.valor) AS valor, toFloat64(a.umbral) AS umbral, toString(a.ts) AS abierta_ts,
              k.id_contrato AS id_contrato, k.entidad AS entidad, toString(k.departamento) AS departamento, toString(k.ciudad) AS ciudad,
              ifNull(toString(k.fecha_firma), '') AS fecha_firma, k.valor AS valor_contrato, k.valor_facturado AS valor_facturado,
              k.valor_pagado AS valor_pagado, k.rubro_sugerido AS rubro, k.objeto AS objeto, k.url AS url,
              k.persona_natural AS persona_natural, if(k.persona_natural = 1, '', k.proveedor) AS proveedor
       FROM (SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND id = {id:String} AND estado = 'ABIERTA') AS a
       INNER JOIN v_contratos AS k ON k.id_contrato = a.entidad_id
       LIMIT 1`, { e: PILDORA_SECOP.emergencia, id: alerta_id });
    const r = f[0];
    if (!r) return undefined;
    const n = (x: unknown) => Number(x ?? 0);
    const alerta: AlertaSecop = {
      alerta_id: String(r.alerta_id), regla: String(r.regla), valor: n(r.valor), umbral: n(r.umbral), abierta_ts: String(r.abierta_ts),
      contrato: {
        id_contrato: String(r.id_contrato), entidad: String(r.entidad), departamento: String(r.departamento), ciudad: String(r.ciudad),
        fecha_firma: String(r.fecha_firma), valor: n(r.valor_contrato), valor_facturado: n(r.valor_facturado), valor_pagado: n(r.valor_pagado),
        rubro: String(r.rubro), objeto: String(r.objeto), url: String(r.url), persona_natural: n(r.persona_natural) === 1, proveedor: String(r.proveedor),
      },
    };
    return alerta;
  },
  async panorama(hasta, dias) {
    const p = { h: hasta, d: dias, z: PILDORA.zona_horaria };
    const filtro = `valor > 0 AND fecha_firma IS NOT NULL
      AND toDate(fecha_firma, {z:String}) > toDate({h:String}) - {d:UInt32} AND toDate(fecha_firma, {z:String}) <= toDate({h:String})`;
    const [t, r] = await Promise.all([
      leer<Record<string, number>>(
        `SELECT count() AS contratos, sum(valor) AS total, uniqExact(nit_entidad) AS entidades, uniqExactIf(departamento, lower(toString(departamento)) != 'no definido') AS departamentos
         FROM v_contratos WHERE ${filtro}`, p),
      leer<{ rubro: string; suma: number; n: number }>(
        `SELECT rubro_sugerido AS rubro, sum(valor) AS suma, count() AS n FROM v_contratos
         WHERE ${filtro} GROUP BY rubro ORDER BY suma DESC`, p),
    ]);
    const x = t[0] ?? {};
    const panorama: PanoramaSecop = {
      hasta, dias, contratos: Number(x.contratos ?? 0), total: Number(x.total ?? 0), entidades: Number(x.entidades ?? 0),
      departamentos: Number(x.departamentos ?? 0), por_rubro: r.map((y) => ({ rubro: String(y.rubro), valor: Number(y.suma), n: Number(y.n) })),
    };
    return panorama;
  },
  existente: existenteEn(leer),
};

/** Lector de SQL: por defecto el de solo lectura de la API pública; el modo --prueba del vigía pasa uno de otra base. */
export type LeerSql = <T>(query: string, query_params?: Record<string, unknown>) => Promise<T[]>;

/** La píldora vigente de un hecho, leída de la base que diga `leerPildoras` (la de la app, o la de prueba). */
export function existenteEn(leerPildoras: LeerSql): Fuente["existente"] {
  return async (e, clave) => {
    const r = await leerPildoras<Pildora>(
      `SELECT id, toString(estado) AS estado, mp4 FROM pildoras_vigentes
       WHERE emergencia_id = {e:String} AND evento_id = {ev:String} AND fecha_resumen = {f:String}
       ORDER BY ts DESC LIMIT 1`, { e, ev: clave.evento_id ?? "", f: clave.fecha_resumen ?? "" });
    return r[0];
  };
}

/** Señales abiertas de SECOP que todavía no tienen píldora (ni borrador ni aprobada), las más fuertes primero. */
export async function senalesSinPildora(limite = 10) {
  return leer<{ alerta_id: string; regla: string; valor: number; detalle: string }>(
    `SELECT a.id AS alerta_id, toString(a.regla) AS regla, toFloat64(a.valor) AS valor, a.detalle AS detalle
     FROM (SELECT * FROM alertas FINAL) AS a
     WHERE a.emergencia_id = {e:String} AND a.estado = 'ABIERTA' AND toString(a.regla) IN {reglas:Array(String)}
       AND a.entidad_id IN (SELECT id_contrato FROM contratos_observados FINAL WHERE valor > 0)
       AND a.id NOT IN (SELECT evento_id FROM pildoras_vigentes WHERE emergencia_id = {e:String} AND estado != 'RECHAZADA')
     ORDER BY transform(toString(a.regla), [${PILDORA_SECOP.orden_reglas.map((r) => `'${r}'`).join(", ")}], [${PILDORA_SECOP.orden_reglas.map((_, i) => i).join(", ")}], 99), a.valor DESC
     LIMIT {n:UInt32}`, { e: PILDORA_SECOP.emergencia, reglas: [...PILDORA_SECOP.orden_reglas], n: limite });
}

/**
 * Candidatos del vigía (vigia.ts): hechos del libro de las últimas `ventana_eventos_h` horas, señales abiertas de SECOP,
 * días con movimiento (ayer, y hoy desde `hora_resumen`) y el panorama de hoy, cada uno con el historial de sus píldoras.
 * `leerPildoras`: de qué base sale ese historial (en --prueba, de la base de prueba; los hechos siempre de la de la app).
 */
export async function candidatosVigia(ahora = new Date(), leerPildoras: LeerSql = leer): Promise<Candidatos> {
  const z = PILDORA.zona_horaria;
  const dia = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: z }).format(d);
  const hoy = dia(ahora), ayer = dia(new Date(ahora.getTime() - 864e5));
  const fechas = esHoraDeResumen(ahora, VIGIA, z) ? [ayer, hoy] : [ayer];
  const obs = PILDORA_SECOP.emergencia;
  const [eventos, senales, dias, previas] = await Promise.all([
    leer<{ emergencia_id: string; evento_id: string; tipo: string; ts: string }>(
      `SELECT emergencia_id, id AS evento_id, toString(tipo) AS tipo, toString(l.ts) AS ts FROM eventos_libro AS l
       WHERE emergencia_id != {obs:String} AND toString(tipo) IN {tipos:Array(String)}
         AND l.ts >= now64(3) - toIntervalHour({h:UInt32})
       ORDER BY l.ts, id`, { obs, tipos: [...TIPOS_EVENTO], h: VIGIA.ventana_eventos_h }),
    leer<{ alerta_id: string; regla: string; valor: number }>(
      `SELECT id AS alerta_id, toString(regla) AS regla, toFloat64(valor) AS valor FROM alertas FINAL
       WHERE emergencia_id = {obs:String} AND estado = 'ABIERTA' AND toString(regla) IN {reglas:Array(String)}
         AND entidad_id IN (SELECT id_contrato FROM contratos_observados FINAL WHERE valor > 0)`,
      { obs, reglas: [...PILDORA_SECOP.orden_reglas] }),
    leer<{ emergencia_id: string; fecha: string }>(
      `SELECT DISTINCT emergencia_id, toString(toDate(ts, {z:String})) AS fecha FROM eventos_libro
       WHERE emergencia_id != {obs:String} AND toString(toDate(ts, {z:String})) IN {f:Array(String)}`, { obs, z, f: fechas }),
    // Historial: por hecho, cuántas píldoras terminaron rechazadas por el verificador y cuántas siguen en pie (o las rechazó una persona).
    leerPildoras<{ emergencia_id: string; evento_id: string; fecha_resumen: string; fallidas: number; otras: number }>(
      `SELECT emergencia_id, evento_id, fecha_resumen,
              countIf(estado = 'RECHAZADA' AND usuario = 'verificador') AS fallidas,
              countIf(NOT (estado = 'RECHAZADA' AND usuario = 'verificador')) AS otras
       FROM pildoras_vigentes GROUP BY emergencia_id, evento_id, fecha_resumen`),
  ]);
  const h = new Map(previas.map((p) => [`${p.emergencia_id}|${p.evento_id}|${p.fecha_resumen}`, { fallidas: Number(p.fallidas), otras: Number(p.otras) }]));
  const de = (e: string, ev = "", f = ""): Historial | undefined => h.get(`${e}|${ev}|${f}`);
  return {
    eventos: eventos.map((x) => ({ ...x, previas: de(x.emergencia_id, x.evento_id) })),
    senales: senales.map((x) => ({ ...x, valor: Number(x.valor), previas: de(obs, x.alerta_id) })),
    resumenes: dias.map((x) => ({ ...x, previas: de(x.emergencia_id, "", x.fecha) })),
    panorama: fechas.includes(hoy) ? { fecha: hoy, previas: de(obs, "", hoy) } : undefined,
  };
}
