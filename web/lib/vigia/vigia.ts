// Vigía de prensa (PARAMETROS §27). Una vez al día por emergencia, después de vigia_hora (Colombia):
//   1. elige hasta vigia_hallazgos_dia hallazgos objetivos de los últimos vigia_ventana_dias que no se buscaron antes
//      (rechazos de la compuerta, alertas que bloquean, reportes ciudadanos confirmados), por criterio público: primero
//      los más graves, después el monto más alto;
//   2. busca noticias de cada uno (prensa.ts) y guarda una fila en noticias_hallazgo, haya o no noticias;
//   3. si la prensa respalda el hallazgo: alerta PRENSA a la entidad y, si el hallazgo es reportable (§22), borrador de
//      PQR a la Contraloría con las noticias como anexo;
//   4. píldoras en BORRADOR: el resumen de ayer y la del rechazo más grave elegido.
// Nada se publica ni se radica solo: la píldora la aprueba COMUNICACIONES y la PQR la firma un SUPERVISOR.
import { q } from "../ch.ts";
import { VISIBLES } from "../emergencias.ts";
import { alerta, cop, insertar, prm } from "../escritura.ts";
import { documentosPN, REGLAS } from "../publico/datos.ts";
import { ocultarPN } from "../publico/redaccion.ts";
import { centroMunicipio } from "../secop/fuentes.ts";
import { objetivos } from "../ciudadano-objetivos.ts";
import { PILDORA } from "../pildoras/config.ts";
import type { Buscador, Resultado } from "./prensa.ts";
import { detallePrensa, diaColombia, elegir, horaColombia, type Candidato } from "./reglas.ts";

const PRM = ["vigia_hallazgos_dia", "vigia_ventana_dias", "vigia_busquedas_max", "vigia_noticias_dias", "vigia_hora"] as const;

async function candidatos(e: string, ventana: number): Promise<Candidato[]> {
  const [[em], ya, rech, alts, reps, pn, txt] = await Promise.all([
    q<{ nombre: string }>(`SELECT nombre FROM emergencias FINAL WHERE id = {e:String}`, { e }),
    q<{ id: string }>(`SELECT DISTINCT origen_id AS id FROM noticias_hallazgo WHERE emergencia_id = {e:String} AND relacion != 'ERROR'`, { e }),
    q<{ id: string; ts: string; regla: string; rubro: string; monto: string; tipo_intentado: string; nit: string; razon: string; mun: string }>(
      `SELECT r.id AS id, toString(r.ts) AS ts, r.regla AS regla, r.rubro AS rubro, r.monto AS monto, r.tipo_intentado AS tipo_intentado,
              r.proveedor_nit AS nit, ifNull(p.razon_social, '') AS razon, r.municipio_dane AS mun
       FROM (SELECT * FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND ts >= now64(3) - toIntervalDay({d:UInt32})) AS r
       LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p ON p.nit = r.proveedor_nit`, { e, d: ventana }),
    q<{ id: string; ts: string; regla: string; entidad_tipo: string; entidad_id: string; detalle: string; valor: string; razon: string }>(
      `SELECT a.id AS id, toString(a.ts) AS ts, a.regla AS regla, a.entidad_tipo AS entidad_tipo, a.entidad_id AS entidad_id, a.detalle AS detalle,
              a.valor AS valor, ifNull(p.razon_social, '') AS razon
       FROM (SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND toString(nivel) = 'BLOQUEA' AND estado = 'ABIERTA'
             AND regla != 'PRENSA' AND ts >= now64(3) - toIntervalDay({d:UInt32})) AS a
       LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p ON p.nit = a.entidad_id`, { e, d: ventana }),
    q<{ id: string; ts: string; objetivo: string; gravedad: string }>(
      `SELECT id, toString(ts_servidor) AS ts, objetivo, toString(gravedad) AS gravedad FROM reportes_vigentes
       WHERE emergencia_id = {e:String} AND estado = 'CONFIRMADO' AND ts_servidor >= now64(3) - toIntervalDay({d:UInt32})`, { e, d: ventana }),
    documentosPN(),
    q<{ v: string }>(`SELECT valor_txt AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) WHERE clave = 'pqr_reglas_excluidas'`, { e }),
  ]);
  const emergencia = em?.nombre ?? e;
  const hecho = new Set(ya.map((x) => x.id));
  const excluidas = (txt[0]?.v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const esPN = (nit: string) => !nit || nit.startsWith("PN-") || pn.some((x) => x.documento === nit);
  const municipios = new Map<string, string>();
  const municipio = async (c: string) => {
    if (!c) return "";
    if (!municipios.has(c)) municipios.set(c, (await centroMunicipio(c))?.nombre ?? "");
    return municipios.get(c)!;
  };
  const out: Candidato[] = [];
  for (const r of rech) {
    if (hecho.has(r.id) || excluidas.includes(r.regla)) continue;
    const pnat = esPN(r.nit);
    out.push({ origen: "RECHAZO", origen_id: r.id, emergencia, municipio: await municipio(r.mun), rubro: r.rubro, regla: r.regla,
      que_paso: `La compuerta del control previo rechazó un movimiento ${r.tipo_intentado || ""}${Number(r.monto) ? ` por ${cop(r.monto)}` : ""} ` +
        `por la regla «${REGLAS[r.regla] ?? r.regla}».`.replace(/\s+/g, " "),
      contratista: pnat ? "" : r.razon, nit: pnat ? "" : r.nit, fecha: r.ts.slice(0, 10), monto: Number(r.monto), grave: true });
  }
  const rechazos = new Set(rech.map((x) => x.id));
  for (const a of alts) {
    if (hecho.has(a.id) || excluidas.includes(a.regla) || rechazos.has(a.id.split(":")[0])) continue;
    const prov = a.entidad_tipo === "PROVEEDOR" && !esPN(a.entidad_id);
    out.push({ origen: "ALERTA", origen_id: a.id, emergencia, municipio: "", rubro: a.entidad_tipo === "RUBRO" ? a.entidad_id : "", regla: a.regla,
      que_paso: ocultarPN(a.detalle, pn).slice(0, 400), contratista: prov ? a.razon : "", nit: prov ? a.entidad_id : "",
      fecha: a.ts.slice(0, 10), monto: 0, grave: true });
  }
  if (reps.length) {
    const obj = new Map((await objetivos(e)).map((o) => [o.id, o]));
    for (const r of reps) {
      const o = obj.get(r.objetivo);
      if (hecho.has(r.id) || !o) continue;
      out.push({ origen: "REPORTE", origen_id: r.id, emergencia, municipio: o.municipio, rubro: o.rubro, regla: "REPORTE_CIUDADANO",
        que_paso: `La entidad confirmó un reporte ciudadano${r.gravedad ? ` de gravedad ${r.gravedad}` : ""} sobre ${o.tipo === "PROYECTO" ? "el proyecto" : "el contrato"} «${o.nombre}».`,
        contratista: o.nit ? o.contratista : "", nit: o.nit, fecha: r.ts.slice(0, 10), monto: o.monto, grave: r.gravedad === "GRAVE" });
    }
  }
  return out;
}

// Lo que vigilar buscaría hoy, sin buscar ni escribir nada.
export async function delDia(e: string): Promise<Candidato[]> {
  const p = await prm(e, PRM);
  return elegir(await candidatos(e, p.vigia_ventana_dias), p.vigia_hallazgos_dia);
}

export type Corrida = { emergencia_id: string; hallazgos: number; con_noticias: number; denuncias: number; pildoras: number; notas: string[] };

export type DepsVigia = {
  buscador: Buscador;
  pildora?: (p: { emergencia_id: string; generada_por: string } & ({ evento_id: string } | { fecha: string })) => Promise<{ ok: boolean; id?: string; motivo?: string; repetida?: boolean }>;
  base_url: string;
};

// Una emergencia. No mira la hora ni si ya corrió hoy: eso lo decide pasadaVigia (o quien lo llame a mano).
export async function vigilar(e: string, d: DepsVigia): Promise<Corrida> {
  const p = await prm(e, PRM);
  const hoy = diaColombia();
  const elegidos = await delDia(e);
  const c: Corrida = { emergencia_id: e, hallazgos: elegidos.length, con_noticias: 0, denuncias: 0, pildoras: 0, notas: [] };
  const { preparar } = await import("../pqr/servicio.ts");

  for (const h of elegidos) {
    const { grave: _g, ...hechos } = h; // eslint-disable-line @typescript-eslint/no-unused-vars
    let r: Resultado | null = null, error = "";
    try { r = await d.buscador.buscar(hechos, { busquedas_max: p.vigia_busquedas_max, noticias_dias: p.vigia_noticias_dias }); }
    catch (err) { error = err instanceof Error ? err.message : String(err); }
    let alerta_id = "", pqr_id = "";
    const notas: string[] = [];
    if (r?.relacion === "RESPALDA") {
      c.con_noticias++;
      alerta_id = `${h.origen_id}:prensa:${hoy}`;
      await alerta(e, { id: alerta_id, regla: "PRENSA", nivel: "ALERTA",
        entidad_tipo: h.nit ? "PROVEEDOR" : h.rubro ? "RUBRO" : "EMERGENCIA", entidad_id: h.nit || h.rubro || e,
        detalle: detallePrensa(h, r.noticias), evidencia: { origen: h.origen, origen_id: h.origen_id, noticias: r.noticias } });
      if (h.origen !== "REPORTE") {
        const v = await preparar({ emergencia_id: e, origen: h.origen, origen_id: h.origen_id, quien: "sistema", base_url: d.base_url,
          prensa: { fecha: hoy, noticias: r.noticias.filter((x) => x.relacion !== "CONTEXTO") } });
        if (v.ok) { pqr_id = v.pqr.id; if (!v.repetida) c.denuncias++; else notas.push(`ya había PQR ${v.pqr.id} de este hecho`); }
        else notas.push(`PQR no preparada: ${v.motivo}`);
      }
    }
    await insertar("noticias_hallazgo", [{
      id: `${h.origen_id}:prensa:${hoy}`, emergencia_id: e, origen: h.origen, origen_id: h.origen_id, consulta: JSON.stringify(hechos),
      noticias: JSON.stringify(r?.noticias ?? []), relacion: r ? r.relacion : "ERROR",
      conclusion: [r?.conclusion ?? error, r?.descartadas ? `${r.descartadas} resultado(s) descartados por URL no verificada` : "", ...notas].filter(Boolean).join(" · "),
      alerta_id, pqr_id, pildora_id: "", modelo: d.buscador.modelo,
    }]);
    if (error) c.notas.push(`${h.origen_id}: ${error}`);
  }

  if (d.pildora) {
    const ayer = diaColombia(new Date(Date.now() - 86_400_000));
    const [mov] = await q<{ n: string }>(
      `SELECT count() AS n FROM eventos_libro WHERE emergencia_id = {e:String} AND toDate(ts, {z:String}) = {f:Date}`, { e, z: PILDORA.zona_horaria, f: ayer });
    const destacado = elegidos.find((x) => x.origen === "RECHAZO");
    const pedidos = [...(Number(mov?.n) ? [{ fecha: ayer }] : []), ...(destacado ? [{ evento_id: destacado.origen_id }] : [])];
    for (const pedido of pedidos) {
      try {
        const v = await d.pildora({ emergencia_id: e, generada_por: "sistema", ...pedido });
        if (v.ok && !v.repetida) c.pildoras++;
        if (!v.ok) c.notas.push(`píldora ${"fecha" in pedido ? `resumen ${ayer}` : pedido.evento_id}: ${v.motivo}`);
      } catch (err) { c.notas.push(`píldora: ${err instanceof Error ? err.message : String(err)}`); }
    }
  }

  await insertar("vigia_corridas", [{ emergencia_id: e, fecha: hoy, hallazgos: c.hallazgos, con_noticias: c.con_noticias, denuncias: c.denuncias,
    pildoras: c.pildoras, resultado: c.notas.join(" · ") || "ok" }]);
  return c;
}

// Dependencias reales. Sin ANTHROPIC_API_KEY lanza SinCredencial: el vigía no corre ni deja corrida a medias.
export async function depsVigia(): Promise<DepsVigia> {
  const [{ buscadorClaude }, { generar }, { depsReales }] = await Promise.all([
    import("./prensa.ts"), import("../pildoras/generar.ts"), import("../pildoras/servicio.ts")]);
  const buscador = buscadorClaude();
  const deps = depsReales();
  return { buscador, pildora: (p) => generar(p, deps), base_url: process.env.SITE_URL ?? "http://localhost:3000" };
}

// Pasada del programador: emergencias que hoy no corrieron, si ya pasó vigia_hora.
export async function pasadaVigia(): Promise<Corrida[] | string> {
  const { vigia_hora } = await prm("*", ["vigia_hora"] as const);
  if (horaColombia() < vigia_hora) return `espera a las ${vigia_hora}:00 (Colombia)`;
  const pendientes = await q<{ id: string }>(
    `SELECT id FROM emergencias FINAL WHERE id != 'observacion' AND ${VISIBLES} AND id NOT IN (SELECT emergencia_id FROM vigia_corridas WHERE fecha = {f:Date}) ORDER BY id`,
    { f: diaColombia() });
  if (!pendientes.length) return "ya corrió hoy";
  const d = await depsVigia();
  const out: Corrida[] = [];
  for (const { id } of pendientes) {
    try { out.push(await vigilar(id, d)); }
    catch (err) {
      // Se registra el fallo del día: no se reintenta cada 15 minutos gastando búsquedas.
      const motivo = `error: ${err instanceof Error ? err.message : String(err)}`;
      await insertar("vigia_corridas", [{ emergencia_id: id, fecha: diaColombia(), hallazgos: 0, con_noticias: 0, denuncias: 0, pildoras: 0, resultado: motivo }]);
      out.push({ emergencia_id: id, hallazgos: 0, con_noticias: 0, denuncias: 0, pildoras: 0, notas: [motivo] });
    }
  }
  return out;
}
