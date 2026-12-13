// Preparar una PQR desde una anomalía (lee el libro, arma los hechos, redacta) y decidir sus pasos (firmar, radicar,
// descartar). Solo servidor. Los permisos (exigir) y el registro de R1 los hace la server action (app/pqr/acciones.ts).
// Lecturas con columnas explícitas: nunca personas_pii, evidencia (JSON libre) ni datos de contacto del proveedor.
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente } from "../ch.ts";
import { enCola } from "../libro.ts";
import { REGLAS } from "../publico/datos.ts";
import { insertarEstado, leerPqr, vivaDe, ahora, type Pqr } from "./almacen.ts";
import { asunto, CLAVES_REGLA, noElegible, prmPqr, rastrosPii, redactar, type Evidencia, type Hechos, type ParametroCitado } from "./borrador.ts";
import { DESTINO, transicion, type Datos, type Paso } from "./estados.ts";
import type { Rol } from "../permisos.ts";

// Nombres de las reglas que solo rechazan (las de alertas vienen de la API pública: un solo texto por regla).
const NOMBRES: Record<string, string> = {
  ...REGLAS,
  MONTO_MAX: "Excede el máximo por asignación", PROVEEDOR: "Proveedor no validado", FIRMAS: "Faltan firmas", MONTO: "Monto inválido",
  TOTAL: "Reducción mayor al total", RUBRO: "Rubro inexistente", ACTOR: "Adición sin compromiso verificado", CATALOGO: "Ítem fuera del catálogo",
  FECHA: "Fecha de factura inválida", SIN_REFERENCIA: "Ítem sin precio techo", I2: "Factura sobre lo asignado", I3: "Pago sin recibido",
  I4: "Factura sin asignación", CANTIDAD: "Cantidad recibida menor a la facturada", CONSTANCIA: "Constancia de recibido incompleta",
};

const FUERTE = { select_sequential_consistency: "1" } as const;
async function filas<T>(c: ClickHouseClient, query: string, query_params: Record<string, unknown>): Promise<T[]> {
  const rs = await c.query({ query, query_params, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return rs.json<T>();
}

type Leido = { hechos: Hechos; causantes: string[]; eventos_ids: string[]; nivel: string } | { error: string };

// Lee del libro todo lo que el borrador cita. `pqr_id` y `base_url` van en el texto (enlace al registro público).
export async function leerHechos(
  a: { emergencia_id: string; origen: "ALERTA" | "RECHAZO"; origen_id: string; pqr_id: string; base_url: string; hoy: string },
  c: ClickHouseClient = cliente(),
): Promise<Leido> {
  const e = a.emergencia_id;
  const [em] = await filas<{ id: string; nombre: string; declaratoria: string }>(c,
    `SELECT id, nombre, toString(declaratoria_ts) AS declaratoria FROM emergencias FINAL WHERE id = {e:String}`, { e });
  if (!em) return { error: `la emergencia ${e} no existe` };

  let base: { ts: string; regla: string; nivel: string; descripcion: string; valor: number | null; umbral: number | null; unidad: string;
    tipo_intentado: string; monto: number; rubro: string; asignacion_id: string; factura_id: string; nit: string; evento_ids: string[]; usuarios: string[] };
  if (a.origen === "ALERTA") {
    const [al] = await filas<{ regla: string; nivel: string; entidad_tipo: string; entidad_id: string; valor: number; umbral: number; unidad: string; detalle: string; ts: string }>(c,
      `SELECT regla, toString(nivel) AS nivel, entidad_tipo, entidad_id, toFloat64(valor) AS valor, toFloat64(umbral) AS umbral, unidad, detalle, toString(ts) AS ts
       FROM alertas FINAL WHERE emergencia_id = {e:String} AND id = {id:String}`, { e, id: a.origen_id });
    if (!al) return { error: `la alerta ${a.origen_id} no existe en ${e}` };
    // Las alertas de la compuerta llevan el id del evento que las originó antes del primer «:» (libro.ts guardarAlertas).
    const origenEvento = a.origen_id.includes(":") ? a.origen_id.split(":")[0] : "";
    base = { ts: al.ts, regla: al.regla, nivel: al.nivel, descripcion: al.detalle, valor: al.valor, umbral: al.umbral, unidad: al.unidad,
      tipo_intentado: "", monto: 0, rubro: "", asignacion_id: al.entidad_tipo === "ASIGNACION" ? al.entidad_id : "",
      factura_id: al.entidad_tipo === "FACTURA" ? al.entidad_id : "", nit: al.entidad_tipo === "PROVEEDOR" ? al.entidad_id : "",
      evento_ids: origenEvento ? [origenEvento] : [], usuarios: [] };
  } else {
    const [ev] = await filas<{ ts: string; regla: string; tipo_intentado: string; rubro: string; monto: number; motivo: string; usuario: string;
      proveedor_nit: string; asignacion_id: string; factura_id: string }>(c,
      `SELECT toString(ts) AS ts, regla, toString(tipo_intentado) AS tipo_intentado, rubro, monto, motivo, usuario, proveedor_nit, asignacion_id, factura_id
       FROM eventos_libro WHERE emergencia_id = {e:String} AND id = {id:String} AND tipo = 'RECHAZO' LIMIT 1`, { e, id: a.origen_id });
    if (!ev) return { error: `el rechazo ${a.origen_id} no existe en el libro de ${e}` };
    base = { ts: ev.ts, regla: ev.regla, nivel: "BLOQUEA", descripcion: ev.motivo, valor: null, umbral: null, unidad: "",
      tipo_intentado: ev.tipo_intentado, monto: Number(ev.monto), rubro: ev.rubro, asignacion_id: ev.asignacion_id, factura_id: ev.factura_id,
      nit: ev.proveedor_nit, evento_ids: [a.origen_id], usuarios: [ev.usuario] };
  }

  // Factura → su asignación y NIT; asignación → rubro, NIT y monto.
  let factura_numero = "";
  if (base.factura_id) {
    const [f] = await filas<{ asignacion_id: string; nit: string; numero: string; total: number }>(c,
      `SELECT asignacion_id, nit, numero_factura AS numero, total FROM facturas WHERE emergencia_id = {e:String} AND id = {f:String} ORDER BY ts DESC LIMIT 1`,
      { e, f: base.factura_id });
    if (f) {
      factura_numero = f.numero;
      base.asignacion_id ||= f.asignacion_id;
      base.nit ||= f.nit;
      if (a.origen === "ALERTA") base.monto = Number(f.total);
    }
  }
  // Evidencia: el evento de origen, los de la factura y la asignación de la que cuelga (append-only, con id).
  const eventos = await filas<Evidencia & { usuario: string; asignacion_id: string; proveedor_nit: string; rubro: string }>(c,
    `SELECT id, toString(ts) AS ts, toString(tipo) AS tipo, regla, monto, usuario, asignacion_id, proveedor_nit, rubro FROM eventos_libro
     WHERE emergencia_id = {e:String}
       AND (has({ids:Array(String)}, id) OR ({f:String} != '' AND factura_id = {f:String}) OR ({a:String} != '' AND asignacion_id = {a:String} AND tipo = 'ASIGNACION'))
     ORDER BY ts, id LIMIT 30`, { e, ids: base.evento_ids, f: base.factura_id, a: base.asignacion_id });
  const asig = eventos.find((x) => x.tipo === "ASIGNACION");
  if (asig) {
    base.rubro ||= asig.rubro;
    base.nit ||= asig.proveedor_nit;
    if (!base.monto && a.origen === "ALERTA") base.monto = Number(asig.monto);
  }
  // Causantes: quien registró el evento de origen, quien cargó la factura y, si la alerta es de una asignación, quien asignó.
  const causantes = new Set(base.usuarios);
  for (const x of eventos) {
    if (base.evento_ids.includes(x.id) || x.tipo === "FACTURA" || (x.tipo === "ASIGNACION" && base.asignacion_id && !base.factura_id)) causantes.add(x.usuario);
  }
  causantes.delete("sistema");
  causantes.delete("");

  const [prov] = base.nit
    ? await filas<{ nit: string; razon_social: string }>(c,
      `SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: base.nit })
    : [];

  // Parámetros: los de la regla a la fecha del hecho (los que valían cuando se disparó) y los de la PQR, hoy.
  const claves = CLAVES_REGLA[base.regla] ?? [];
  const [deRegla, dePqr] = await Promise.all([
    claves.length
      ? filas<{ clave: string; valor_num: number; valor_txt: string; unidad: string; version: number; origen: string }>(c,
        `SELECT clave, toFloat64(valor_num) AS valor_num, valor_txt, unidad, version, origen
         FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = {t:DateTime64(3, 'UTC')}) WHERE has({k:Array(String)}, clave) ORDER BY clave`,
        { e, t: base.ts, k: claves })
      : Promise.resolve([]),
    filas<{ clave: string; valor_txt: string }>(c,
      `SELECT clave, valor_txt FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) WHERE startsWith(clave, 'pqr_')`, { e }),
  ]);
  const prm = prmPqr(new Map(dePqr.map((p) => [p.clave, p.valor_txt])));
  const parametros: ParametroCitado[] = deRegla.map((p) => ({ clave: p.clave, valor: p.valor_txt || String(p.valor_num), unidad: p.unidad, version: Number(p.version), origen: p.origen }));

  const no = noElegible({ regla: base.regla, nivel: base.nivel }, prm);
  if (no) return { error: no };

  const hechos: Hechos = {
    pqr_id: a.pqr_id, base_url: a.base_url,
    emergencia: { id: em.id, nombre: em.nombre, declaratoria: em.declaratoria },
    origen: a.origen, origen_id: a.origen_id, regla: base.regla, nombre_regla: NOMBRES[base.regla] ?? "", nivel: base.nivel,
    ts: base.ts, descripcion: base.descripcion, valor: base.valor, umbral: base.umbral, unidad: base.unidad, tipo_intentado: base.tipo_intentado,
    monto: base.monto, rubro: base.rubro, asignacion_id: base.asignacion_id, factura_id: base.factura_id, factura_numero,
    proveedor: prov ? { nit: prov.nit, razon_social: prov.razon_social } : null,
    parametros,
    eventos: eventos.map(({ id, ts, tipo, regla, monto }) => ({ id, ts, tipo, regla, monto: Number(monto) })),
    destinatario: prm.destinatario, canal: prm.canal, preparada: a.hoy,
  };
  return { hechos, causantes: [...causantes].sort(), eventos_ids: eventos.map((x) => x.id), nivel: base.nivel };
}

export type Veredicto = { ok: true; pqr: Pqr; repetida?: boolean } | { ok: false; regla: string; motivo: string; pqr?: Pqr };

// Prepara el BORRADOR. En cola por anomalía: dos clics simultáneos no crean dos PQR del mismo hecho.
export const preparar = (a: { emergencia_id: string; origen: "ALERTA" | "RECHAZO"; origen_id: string; quien: string; base_url: string; prensa?: Hechos["prensa"] }) =>
  enCola(`pqr-origen:${a.emergencia_id}:${a.origen_id}`, () => prepararYa(a));

async function prepararYa(a: { emergencia_id: string; origen: "ALERTA" | "RECHAZO"; origen_id: string; quien: string; base_url: string; prensa?: Hechos["prensa"] }): Promise<Veredicto> {
  const viva = await vivaDe(a.emergencia_id, a.origen_id);
  if (viva) return { ok: true, pqr: viva, repetida: true };
  const id = `pqr-${crypto.randomUUID().slice(0, 8)}`;
  const hoy = new Date().toISOString().slice(0, 10);
  const l = await leerHechos({ ...a, pqr_id: id, hoy });
  if ("error" in l) return { ok: false, regla: "ELEGIBLE", motivo: l.error };
  if (a.prensa?.noticias.length) l.hechos.prensa = a.prensa;
  const texto = redactar(l.hechos);
  const pii = rastrosPii(texto);
  if (pii.length) return { ok: false, regla: "PII", motivo: `el borrador contiene ${pii.join(", ")}: no se guarda; revisar el texto de la alerta de origen` };
  const fila = {
    id, emergencia_id: a.emergencia_id, estado: "BORRADOR" as const, usuario: a.quien, motivo: "", origen: a.origen, origen_id: a.origen_id,
    regla: l.hechos.regla, nivel: l.nivel, causantes: l.causantes, eventos_ids: l.eventos_ids, preparada_por: a.quien, firmada_por: "",
    firmada_ts: null, radicado: "", radicado_fecha: null, destinatario: l.hechos.destinatario, canal: l.hechos.canal,
    asunto: asunto(l.hechos), texto, datos: JSON.stringify(l.hechos),
  };
  await insertarEstado(fila);
  return { ok: true, pqr: { ...fila, ts: ahora(), preparada_ts: ahora() } };
}

// Firmar, radicar o descartar. En cola por PQR: dos decisiones simultáneas no pasan ambas desde el mismo estado.
export const decidir = (id: string, paso: Paso, quien: string, d: Datos): Promise<Veredicto> =>
  enCola(`pqr:${id}`, () => decidirYa(id, paso, quien, d));

async function decidirYa(id: string, paso: Paso, quien: string, d: Datos): Promise<Veredicto> {
  const p = await leerPqr(id);
  if (!p) return { ok: false, regla: "ESTADO", motivo: `la PQR ${id} no existe` };
  const no = transicion(p, paso, quien, d, new Date().toISOString().slice(0, 10));
  if (no) return { ok: false, ...no, pqr: p };
  const { ts: _ts, preparada_ts: _p, ...fila } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
  const nueva = {
    ...fila, estado: DESTINO[paso], usuario: quien, motivo: d.motivo?.trim() ?? "",
    ...(paso === "FIRMAR" ? { firmada_por: quien, firmada_ts: ahora() } : {}),
    ...(paso === "RADICAR" ? { radicado: d.radicado!.trim(), radicado_fecha: d.radicado_fecha!.trim() } : {}),
  };
  await insertarEstado(nueva);
  return { ok: true, pqr: { ...nueva, ts: ahora(), preparada_ts: p.preparada_ts } };
}

// Decidir y, si la separación de funciones lo impide, dejar el R1 donde quedan todos: alerta R1 + RECHAZO R1 en el
// libro (regla 5 de AGENTS.md). Dependencias inyectadas para probarlo sin cookies ni ClickHouse (test/pqr.test.ts).
export type DepsR1 = {
  decidir: typeof decidir;
  alertaR1: (a: { emergencia_id: string; usuario: string; rol?: Rol; accion: string; detalle: string; extra?: Record<string, unknown> }) => Promise<void>;
  rechazo: (r: { emergencia_id: string; usuario: string; accion: string; regla: string; motivo: string }) => Promise<void>;
};
export async function decidirConR1(
  a: { emergencia_id: string; id: string; paso: Paso; quien: string; rol: Rol; accion: string; datos: Datos }, deps: DepsR1,
): Promise<Veredicto> {
  const v = await deps.decidir(a.id, a.paso, a.quien, a.datos);
  if (!v.ok && v.regla === "R1") {
    await deps.alertaR1({ emergencia_id: a.emergencia_id, usuario: a.quien, rol: a.rol, accion: a.accion, detalle: `${v.motivo} (${a.emergencia_id})`,
      extra: { pqr_id: a.id, causantes: v.pqr?.causantes ?? [] } });
    await deps.rechazo({ emergencia_id: a.emergencia_id, usuario: a.quien, accion: a.accion, regla: "R1", motivo: v.motivo });
  }
  return v;
}
