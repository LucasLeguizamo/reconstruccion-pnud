// Proyectos y contratos de una emergencia tal como los ve la ciudadanía (PARAMETROS §25). Solo servidor, solo lectura.
// Proyectos aprobados en adelante y asignaciones del libro que no salieron de un proyecto. La persona natural nunca
// aparece por nombre ni documento (Ley 1581, ADR 0024): queda como «persona natural».
import { q } from "./ch.ts";
import { documentosPN } from "./publico/datos.ts";
import { ocultarPN } from "./publico/redaccion.ts";
import { centroMunicipio, codigoMunicipio } from "./secop/fuentes.ts";

export type Objetivo = {
  id: string; tipo: "PROYECTO" | "CONTRATO"; nombre: string; objeto: string; rubro: string; municipio_dane: string; municipio: string;
  monto: number; estado: string; contratista: string; nit: string; inicio: string; reportes: number; confirmados: number;
};

const PUBLICOS = ["APROBADO", "EN_EJECUCION", "FINALIZADO", "PAGO_AUTORIZADO", "CERRADO"];

export async function objetivos(e: string): Promise<Objetivo[]> {
  const [proy, asig, conteo, pn] = await Promise.all([
    q<{ id: string; nombre: string; objeto: string; rubro: string; municipio_dane: string; monto: string; estado: string; razon: string; nit: string; inicio: string }>(
      `SELECT p.id AS id, p.nombre AS nombre, p.objeto AS objeto, p.rubro AS rubro, p.municipio_dane AS municipio_dane, p.monto AS monto,
              toString(p.estado) AS estado, p.razon_social AS razon, p.empresa_nit AS nit, toString(ifNull(i.desde, p.ts)) AS inicio
       FROM (SELECT * FROM proyectos FINAL WHERE emergencia_id = {e:String} AND toString(estado) IN {s:Array(String)}) AS p
       LEFT JOIN (SELECT id, min(ts) AS desde FROM proyectos WHERE emergencia_id = {e:String} AND toString(estado) IN {s:Array(String)} GROUP BY id) AS i ON i.id = p.id`,
      { e, s: PUBLICOS }),
    // Sin municipio en la asignación, el del contrato SECOP que la respalda (id_secop): departamento y ciudad de la entidad.
    q<{ id: string; rubro: string; motivo: string; monto: string; municipio_dane: string; nit: string; razon: string; inicio: string; dpto: string; ciudad: string }>(
      `SELECT a.id AS id, a.rubro AS rubro, a.motivo AS motivo, a.monto AS monto, a.municipio_dane AS municipio_dane, a.proveedor_nit AS nit,
              ifNull(p.razon_social, '') AS razon, toString(a.ts) AS inicio, ifNull(s.dpto, '') AS dpto, ifNull(s.ciudad, '') AS ciudad
       FROM (SELECT id, rubro, motivo, monto, municipio_dane, proveedor_nit, ts, id_secop FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION') AS a
       LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS p ON p.nit = a.proveedor_nit
       LEFT JOIN (SELECT id_contrato, any(departamento_std) AS dpto, any(ciudad_std) AS ciudad FROM v_contratos_std
                  WHERE id_contrato IN (SELECT id_secop FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND id_secop != '')
                  GROUP BY id_contrato) AS s ON s.id_contrato = a.id_secop
       WHERE a.id NOT IN (SELECT concat(id, ':asig') FROM proyectos FINAL WHERE emergencia_id = {e:String})
         AND NOT match(a.id, '^.+:asig:[0-9]+$')`, { e }),
    q<{ objetivo: string; n: string; c: string }>(
      `SELECT objetivo, count() AS n, countIf(estado = 'CONFIRMADO') AS c FROM reportes_vigentes WHERE emergencia_id = {e:String} GROUP BY objetivo`, { e }),
    documentosPN(),
  ]);
  for (const a of asig) if (!a.municipio_dane && a.ciudad) a.municipio_dane = await codigoMunicipio(a.dpto, a.ciudad);
  const cuenta = new Map(conteo.map((x) => [x.objetivo, x]));
  const esPN = (nit: string) => nit.startsWith("PN-") || pn.some((x) => x.documento === nit);
  const codigos = [...new Set([...proy, ...asig].map((x) => x.municipio_dane).filter(Boolean))];
  const nombres = new Map(await Promise.all(codigos.map(async (c) => [c, (await centroMunicipio(c))?.nombre ?? ""] as const)));
  const fila = (x: { id: string; rubro: string; monto: string; municipio_dane: string; nit: string; razon: string; inicio: string }) => ({
    rubro: x.rubro, municipio_dane: x.municipio_dane, municipio: nombres.get(x.municipio_dane) ?? "", monto: Number(x.monto),
    contratista: esPN(x.nit) ? "persona natural" : x.razon || `NIT ${x.nit}`, nit: esPN(x.nit) ? "" : x.nit, inicio: x.inicio,
    reportes: Number(cuenta.get(x.id)?.n ?? 0), confirmados: Number(cuenta.get(x.id)?.c ?? 0),
  });
  return [
    ...proy.map((x) => ({ id: x.id, tipo: "PROYECTO" as const, nombre: x.nombre, objeto: x.objeto, estado: x.estado, ...fila(x) })),
    ...asig.map((x) => {
      const motivo = ocultarPN(x.motivo, pn);
      return { id: x.id, tipo: "CONTRATO" as const, nombre: motivo.slice(0, 90) || `Asignación ${x.rubro}`, objeto: motivo, estado: "ASIGNADO", ...fila(x) };
    }),
  ];
}
