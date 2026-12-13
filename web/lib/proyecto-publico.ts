// Ficha pública de un proyecto o contrato (PARAMETROS §25): qué es, dónde, quién lo ejecuta, quién lo revisó, qué se
// pagó y qué evidencia confirmada hay. Solo servidor, solo lectura. Nunca nombres de usuarios: solo la entidad y el ID
// anónimo del validador. La persona natural no aparece (Ley 1581). Del historial se publica el paso y la entidad; el
// texto solo de las decisiones, que es la justificación pública del validador.
import { q } from "./ch.ts";
import { fotoReferencia } from "./fotos.ts";
import { objetivos, type Objetivo } from "./ciudadano-objetivos.ts";
import { documentosPN } from "./publico/datos.ts";
import { ocultarPN } from "./publico/redaccion.ts";
import { centroMunicipio } from "./secop/fuentes.ts";
import { idAnonimo } from "./proyectos/reglas.ts";

export const PASOS: Record<string, string> = {
  RADICADO: "Radicado por el contratista", ASIGNADO: "Validador asignado al azar", DECISION: "Decisión del validador",
  BLOQUEO_AUTOMATICO: "Bloqueo automático del control previo", EXCEPCION_SOLICITADA: "Excepción solicitada", EXCEPCION_APROBADA: "Excepción aprobada",
  EXCEPCION_NEGADA: "Excepción negada", PAGO_AUTORIZADO: "Pago autorizado", URGENCIA: "Marcado como urgente", APELACION: "Apelación del contratista",
  APELACION_RESUELTA: "Segunda instancia", CUPO_COMPROMETIDO: "Cupo comprometido en el libro", CUPO_RECHAZADO: "Cupo rechazado por el control previo",
  CONFLICTO: "Conflicto de interés de un validador: se reasignó", ALERTA_VINCULADO: "Alerta sobre vinculados de la empresa",
  ALERTA_SIMILAR: "Compra similar detectada", MARCA_SIMILAR: "Compra similar detectada", SCORE_PROVEEDOR: "Puntaje de riesgo del proveedor", AUDITORIA: "Auditoría",
};
// Pasos cuyo texto es la justificación pública de una entidad (los demás pueden traer datos de terceros).
const CON_TEXTO = new Set(["DECISION", "BLOQUEO_AUTOMATICO", "EXCEPCION_APROBADA", "EXCEPCION_NEGADA", "PAGO_AUTORIZADO", "APELACION_RESUELTA", "CUPO_RECHAZADO"]);
const ROL_PASO: Record<string, string> = { DECISION: "validación", PAGO_AUTORIZADO: "autorización de pago", APELACION_RESUELTA: "segunda instancia",
  EXCEPCION_APROBADA: "firma de excepción", EXCEPCION_NEGADA: "firma de excepción" };

export type Ficha = {
  e: string; emergencia: string; o: Objetivo; rubro_nombre: string;
  lugar: { lat: number; lon: number; nombre: string } | null;
  imagen: { src: string; referencia: boolean };
  proyecto: { urgente: boolean; urgencia: string; excepcion: string; bloqueos: string[]; documento: string; documento_sha: string } | null;
  pasos: { tipo: string; titulo: string; de: string; a: string; entidad: string; texto: string; ts: string; hash: string }[];
  revisores: { entidad: string; rol: string; quien: string }[];
  proveedor: { nombre: string; nit: string; estado: string; rues: string; matricula: string; ciiu: string; municipio: string; score: number | null } | null;
  cotizaciones: { nombre: string; monto: number; ganadora: boolean }[];
  facturas: { numero: string; fecha: string; total: number; dian: boolean }[];
  pagos: { ts: string; tipo: string; monto: number }[];
  hallazgos: { radicado: string; ts: string; gravedad: string; descripcion: string; foto: string; tipo: string; respuesta: string }[];
  id_secop: string;
};

export async function ficha(e: string, id: string, secreto: string): Promise<Ficha | null> {
  const [lista, [em], pn] = await Promise.all([
    objetivos(e),
    q<{ nombre: string }>(`SELECT nombre FROM emergencias FINAL WHERE id = {e:String}`, { e }),
    documentosPN(),
  ]);
  const o = lista.find((x) => x.id === id);
  if (!o) return null;
  const esPN = (nit: string) => !nit || nit.startsWith("PN-") || pn.some((x) => x.documento === nit);

  const [rubro, lugar, reps, prov] = await Promise.all([
    q<{ nombre: string }>(`SELECT nombre FROM rubros FINAL WHERE emergencia_id = {e:String} AND codigo = {r:String} LIMIT 1`, { e, r: o.rubro }),
    centroMunicipio(o.municipio_dane),
    q<{ radicado: string; ts: string; gravedad: string; descripcion: string; sha: string; tipo: string; respuesta: string }>(
      `SELECT r.radicado AS radicado, toString(r.ts_servidor) AS ts, toString(r.gravedad) AS gravedad, r.descripcion AS descripcion,
              r.evidencia_sha256 AS sha, r.evidencia_tipo AS tipo, ifNull(x.texto, '') AS respuesta
       FROM (SELECT * FROM reportes_vigentes WHERE emergencia_id = {e:String} AND objetivo = {o:String} AND estado = 'CONFIRMADO') AS r
       LEFT JOIN (SELECT reporte_id, argMax(texto, ts) AS texto FROM respuestas_reporte GROUP BY reporte_id) AS x ON x.reporte_id = r.id
       ORDER BY r.ts_servidor DESC`, { e, o: id }),
    o.nit ? q<{ razon_social: string; estado: string; estado_rues: string; fecha_matricula: string; ciiu: string; municipio_dane: string; score: string }>(
      `SELECT razon_social, toString(estado) AS estado, estado_rues, toString(fecha_matricula) AS fecha_matricula, ciiu, municipio_dane, toString(score) AS score
       FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String} LIMIT 1`, { e, n: o.nit }) : Promise.resolve([]),
  ]);

  const hallazgos = reps.map((r) => ({ radicado: r.radicado, ts: r.ts, gravedad: r.gravedad, descripcion: ocultarPN(r.descripcion, pn), tipo: r.tipo,
    foto: r.sha && r.tipo.startsWith("image/") ? `/proyectos/evidencia/${r.sha}` : "", respuesta: ocultarPN(r.respuesta, pn) }));
  const foto = hallazgos.find((h) => h.foto)?.foto;
  const p0 = prov[0];
  const base: Ficha = {
    e, emergencia: em?.nombre ?? e, o, rubro_nombre: rubro[0]?.nombre ?? "", lugar,
    imagen: foto ? { src: foto, referencia: false } : { src: fotoReferencia(o.rubro, `${o.nombre} ${o.objeto}`), referencia: true },
    proyecto: null, pasos: [], revisores: [], cotizaciones: [], facturas: [], pagos: [], hallazgos, id_secop: "",
    proveedor: o.nit ? { nombre: o.contratista, nit: o.nit, estado: p0?.estado ?? "", rues: p0?.estado_rues ?? "", matricula: p0?.fecha_matricula?.slice(0, 10) ?? "",
      ciiu: p0?.ciiu ?? "", municipio: p0?.municipio_dane ? (await centroMunicipio(p0.municipio_dane))?.nombre ?? "" : "", score: p0 ? Number(p0.score) : null } : null,
  };
  const entidades = async (usuarios: string[]) => {
    const u = [...new Set(usuarios.filter(Boolean))];
    if (!u.length) return new Map<string, string>();
    const r = await q<{ usuario_id: string; entidad: string }>(`SELECT usuario_id, entidad FROM usuarios_entidad_vigente WHERE usuario_id IN {u:Array(String)}`, { u });
    return new Map(r.map((x) => [x.usuario_id, x.entidad]));
  };

  if (o.tipo === "PROYECTO") {
    const [[p], ev] = await Promise.all([
      q<{ urgente: number; urgencia_motivo: string; validador: string; excepcion: string; bloqueos: string[]; documento_nombre: string; documento_sha256: string }>(
        `SELECT urgente, urgencia_motivo, validador, toString(excepcion) AS excepcion, bloqueos, documento_nombre, documento_sha256
         FROM proyectos FINAL WHERE emergencia_id = {e:String} AND id = {id:String}`, { e, id }),
      q<{ tipo: string; de_estado: string; a_estado: string; entidad: string; justificacion: string; ts: string; hash: string }>(
        `SELECT tipo, de_estado, a_estado, entidad, justificacion, toString(ts) AS ts, hash FROM proyecto_eventos
         WHERE emergencia_id = {e:String} AND proyecto_id = {id:String} ORDER BY ts`, { e, id }),
    ]);
    const ent = await entidades([p?.validador ?? ""]);
    base.proyecto = p ? { urgente: !!p.urgente, urgencia: ocultarPN(p.urgencia_motivo, pn), excepcion: p.excepcion, bloqueos: p.bloqueos,
      documento: p.documento_nombre, documento_sha: p.documento_sha256 } : null;
    base.pasos = ev.map((x) => ({ tipo: x.tipo, titulo: PASOS[x.tipo] ?? x.tipo, de: x.de_estado, a: x.a_estado, entidad: x.entidad,
      texto: CON_TEXTO.has(x.tipo) ? ocultarPN(x.justificacion, pn) : "", ts: x.ts, hash: x.hash }));
    if (p?.validador) base.revisores.push({ entidad: ent.get(p.validador) ?? "", rol: "validador asignado al azar", quien: idAnonimo(p.validador, secreto) });
    const vistos = new Set<string>();
    for (const x of ev) {
      const rol = ROL_PASO[x.tipo];
      if (!rol || !x.entidad || vistos.has(`${x.entidad}:${rol}`)) continue;
      vistos.add(`${x.entidad}:${rol}`);
      base.revisores.push({ entidad: x.entidad, rol, quien: "" });
    }
    base.pagos = ev.filter((x) => x.tipo === "PAGO_AUTORIZADO").map((x) => ({ ts: x.ts, tipo: "PAGO_AUTORIZADO", monto: o.monto }));
  } else {
    const [[a], fac, sol] = await Promise.all([
      q<{ usuario: string; aprobaciones: string[]; id_secop: string }>(
        `SELECT usuario, aprobaciones, id_secop FROM eventos_libro WHERE emergencia_id = {e:String} AND id = {id:String} LIMIT 1`, { e, id }),
      q<{ id: string; numero: string; fecha: string; total: string; dian: number }>(
        `SELECT id, numero_factura AS numero, toString(fecha_emision) AS fecha, total, dian_validada AS dian FROM facturas
         WHERE emergencia_id = {e:String} AND asignacion_id = {id:String} ORDER BY fecha_emision`, { e, id }),
      q<{ convocatoria_id: string; postulacion_id: string; entidad: string }>(
        `SELECT convocatoria_id, postulacion_id, entidad FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND asignacion_id = {id:String} LIMIT 1`, { e, id }),
    ]);
    base.id_secop = a?.id_secop ?? "";
    const ent = await entidades([a?.usuario ?? "", ...(a?.aprobaciones ?? [])]);
    if (a?.usuario) base.revisores.push({ entidad: ent.get(a.usuario) ?? "", rol: "asignó el contrato", quien: "" });
    for (const x of a?.aprobaciones ?? []) base.revisores.push({ entidad: ent.get(x) ?? "", rol: "segunda firma", quien: "" });
    if (sol[0]?.entidad) base.revisores.push({ entidad: sol[0].entidad, rol: "solicitó el gasto", quien: "" });
    base.facturas = fac.map((f) => ({ numero: f.numero, fecha: f.fecha.slice(0, 10), total: Number(f.total), dian: !!f.dian }));
    const [pagos, cot] = await Promise.all([
      fac.length ? q<{ ts: string; tipo: string; monto: string }>(
        `SELECT toString(ts) AS ts, toString(tipo) AS tipo, monto FROM eventos_libro WHERE emergencia_id = {e:String}
         AND factura_id IN {f:Array(String)} AND tipo != 'RECHAZO' ORDER BY ts`, { e, f: fac.map((f) => f.id) }) : Promise.resolve([]),
      sol[0]?.convocatoria_id ? q<{ id: string; nit: string; monto: string; razon: string }>(
        `SELECT p.id AS id, p.proveedor_nit AS nit, p.monto AS monto, ifNull(v.razon_social, '') AS razon FROM postulaciones AS p
         LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}) AS v ON v.nit = p.proveedor_nit
         WHERE p.emergencia_id = {e:String} AND p.convocatoria_id = {c:String} ORDER BY p.monto`, { e, c: sol[0].convocatoria_id }) : Promise.resolve([]),
    ]);
    base.pagos = pagos.map((x) => ({ ts: x.ts, tipo: x.tipo, monto: Number(x.monto) }));
    base.cotizaciones = cot.map((c) => ({ nombre: esPN(c.nit) ? "persona natural" : c.razon || `NIT ${c.nit}`, monto: Number(c.monto), ganadora: c.id === sol[0]?.postulacion_id }));
  }
  base.revisores = base.revisores.filter((r) => r.entidad);
  return base;
}
