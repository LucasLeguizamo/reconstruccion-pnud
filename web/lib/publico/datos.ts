// Lecturas de la API pública. Cada función devuelve filas ya proyectadas por la allowlist de redaccion.ts.
// Reutiliza las consultas de db/queries (con parámetros de ClickHouse {x:Tipo}, nunca concatenando valores).
import { leer, paginada, sql } from "./ch.ts";
import { VISIBLES } from "../emergencias.ts";
import { ocultarPN, persona, proyectar, textoS5, type DocumentoPN } from "./redaccion.ts";
import { ORDEN_PRIORIDAD, REGLA_PRIORIDAD } from "../jev/vinculacion.ts";

export class ErrorApi extends Error {
  status: number;
  constructor(status: number, mensaje: string) {
    super(mensaje);
    this.status = status;
  }
}

// ponytail: paginación (operativo, no regla de negocio).
export const LIMITE_PAGINA_DEFECTO = 100;
export const LIMITE_PAGINA_MAX = 500;

export const OBSERVACION = "observacion"; // pseudo-emergencia de los agentes de control sobre SECOP II (C1–C5)

type Fila = Record<string, unknown>;

export function pagina(sp: URLSearchParams) {
  const p = entero(sp.get("pagina"), 1, "pagina");
  const limite = entero(sp.get("limite"), LIMITE_PAGINA_DEFECTO, "limite");
  if (p < 1) throw new ErrorApi(400, "pagina debe ser >= 1");
  if (limite < 1 || limite > LIMITE_PAGINA_MAX) throw new ErrorApi(400, `limite debe estar entre 1 y ${LIMITE_PAGINA_MAX}`);
  return { pagina: p, limite, offset: (p - 1) * limite };
}

function entero(v: string | null, defecto: number, nombre: string) {
  if (v === null || v === "") return defecto;
  if (!/^\d{1,9}$/.test(v)) throw new ErrorApi(400, `${nombre} debe ser un entero`);
  return Number(v);
}

// Fecha ISO 8601 (o YYYY-MM-DD) → literal DateTime64(3, 'UTC') para un parámetro de ClickHouse.
export function fecha(v: string | null, nombre: string, defecto?: Date): string | undefined {
  if (v === null || v === "") return defecto && aCH(defecto);
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T23:59:59.999Z` : v);
  if (Number.isNaN(d.getTime())) throw new ErrorApi(400, `${nombre} no es una fecha ISO 8601 válida`);
  return aCH(d);
}
const aCH = (d: Date) => d.toISOString().replace("T", " ").replace("Z", "");

const texto = (sp: URLSearchParams, k: string) => sp.get(k)?.slice(0, 100) ?? "";

async function existe(e: string) {
  if (e === OBSERVACION) return;
  const r = await leer(`SELECT 1 FROM emergencias FINAL WHERE id = {e:String}`, { e });
  if (!r.length) throw new ErrorApi(404, `emergencia ${e} no existe`);
}

// Roles vigentes por usuario: solo usuario_id y rol (la vista también tiene nombre y pin_hash; no se leen).
async function roles(e: string) {
  const r = await leer<{ usuario_id: string; roles: string[] }>(
    `SELECT usuario_id, arraySort(groupUniqArray(toString(rol))) AS roles
     FROM roles_vigentes(a_fecha = now64(3)) WHERE emergencia_id IN ({e:String}, '*') GROUP BY usuario_id`, { e });
  return new Map(r.map((x) => [x.usuario_id, x.roles]));
}

// Ley 1581 (ADR 0024): documentos y nombres de personas naturales efectivas que pueden aparecer en un texto de la compuerta.
// La definición es pn_efectiva (db/schema.sql), la misma de v_contratos_std; aquí solo se lee la lista.
export async function documentosPN(): Promise<DocumentoPN[]> {
  return leer<DocumentoPN>(`SELECT documento, nombre FROM v_pn_efectiva_documentos`);
}
const textoPN = (f: Fila, pares: DocumentoPN[], ...claves: string[]) =>
  Object.fromEntries(claves.filter((k) => typeof f[k] === "string").map((k) => [k, ocultarPN(String(f[k]), pares)]));
const nitPN = (nit: unknown, pares: DocumentoPN[]) => (pares.some((p) => p.documento === nit) ? "" : nit);

export async function emergencias() {
  const filas = await leer(
    `SELECT e.id AS id, e.nombre AS nombre, e.declaratoria_ts AS declaratoria_ts, e.moneda AS moneda,
            t.total_vigente AS total_vigente, l.n AS eventos_libro, a.n AS alertas_abiertas
     FROM (SELECT * FROM emergencias FINAL WHERE ${VISIBLES}) AS e
     LEFT JOIN (SELECT emergencia_id, sum(total_delta) AS total_vigente FROM cuadre_rubro GROUP BY emergencia_id) AS t ON t.emergencia_id = e.id
     LEFT JOIN (SELECT emergencia_id, count() AS n FROM eventos_libro GROUP BY emergencia_id) AS l ON l.emergencia_id = e.id
     LEFT JOIN (SELECT emergencia_id, count() AS n FROM alertas FINAL WHERE estado = 'ABIERTA' GROUP BY emergencia_id) AS a ON a.emergencia_id = e.id
     ORDER BY e.declaratoria_ts DESC, e.id`);
  const obs = await leer(`SELECT count() AS n FROM alertas FINAL WHERE emergencia_id = {e:String} AND estado = 'ABIERTA'`, { e: OBSERVACION });
  return [
    ...proyectar("emergencias", filas),
    { id: OBSERVACION, nombre: "Observación externa: contratos de urgencia manifiesta en SECOP II (solo alertas, no hay libro)",
      alertas_abiertas: obs[0]?.n ?? 0 },
  ];
}

export async function cuadre(e: string, a_fecha?: string) {
  await existe(e);
  const filas = a_fecha
    ? await leer(sql("02_cuadre_a_fecha.sql"), { emergencia_id: e, as_of: a_fecha })
    : await leer(sql("01_cuadre_actual.sql"), { emergencia_id: e });
  const rubros = proyectar("cuadre", filas);
  const total = rubros.reduce((s, r) => Math.max(s, Number(r.total_vigente ?? 0)), 0);
  return { emergencia_id: e, a_fecha: a_fecha ?? null, total_vigente: total, rubros };
}

export async function libro(e: string, sp: URLSearchParams) {
  await existe(e);
  const pg = pagina(sp);
  const p = { e, tipo: texto(sp, "tipo"), rubro: texto(sp, "rubro"), desde: fecha(sp.get("desde"), "desde", new Date(0)),
    hasta: fecha(sp.get("hasta"), "hasta", new Date("2999-01-01")), limite: pg.limite + 1, offset: pg.offset };
  const [filas, r] = await Promise.all([
    leer(`SELECT id, ts, toString(tipo) AS tipo, rubro, monto, usuario, actor_id, motivo, regla, tipo_intentado, proveedor_nit,
                 asignacion_id, factura_id, municipio_dane, item_catalogo, cantidad, pesos, aprobaciones, id_secop
          FROM eventos_libro
          WHERE emergencia_id = {e:String} AND ({tipo:String} = '' OR toString(tipo) = {tipo:String})
            AND ({rubro:String} = '' OR rubro = {rubro:String})
            AND ts >= {desde:DateTime64(3, 'UTC')} AND ts <= {hasta:DateTime64(3, 'UTC')}
          ORDER BY ts, id LIMIT {limite:UInt32} OFFSET {offset:UInt32}`, p),
    roles(e),
  ]);
  const pn = await documentosPN();
  const datos = proyectar("libro", filas.slice(0, pg.limite)).map((f) => ({
    ...f, ...textoPN(f, pn, "motivo"), proveedor_nit: nitPN(f.proveedor_nit, pn),
    usuario: persona(String(f.usuario ?? ""), r),
    aprobaciones: ((f.aprobaciones as string[]) ?? []).map((u) => persona(u, r)),
  }));
  return { emergencia_id: e, pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos };
}

// Nombres de las reglas: etiquetas para leer, no umbrales (los números vienen en cada alerta).
export const REGLAS: Record<string, string> = {
  CUPO: "Asignación por encima del disponible del rubro", SOBREGIRO: "Rubro con comprometido mayor que su tope",
  D1: "CUFE repetido", D2: "Mismo NIT y número de factura", D3: "Archivo idéntico (SHA-256)", D4: "Casi duplicado",
  D5: "Fraccionamiento de facturas", D6: "Misma necesidad atendida por dos actores", SOBREPRECIO: "Sobreprecio por línea",
  S1: "Empresa recién creada", S2: "Actividad no relacionada", S3: "Sin contratos públicos previos", S4: "Monto atípico",
  S5: "Vínculos compartidos con otro proveedor", S6: "Concentración del rubro", S7: "Matrícula no renovada",
  S8: "Sanciones o antecedentes", S9: "Capacidad frente al patrimonio", S10: "Historial en SECOP con nivel de auditoría alto", C1: "Fraccionamiento", C2: "Concentración", C3: "Posible duplicado",
  C4: "Monto atípico", C5: "Ejecución sobre lo contratado", P1: "Cambio de parámetro rechazado",
  R1: "Rechazo por rol o separación de funciones",
  D7: "Mismo proveedor, total y fecha con otro CUFE", SOBREPRECIO_MERCADO: "Sobreprecio frente a precios públicos (TVEC / SECOP)",
  SIMILAR: "Compra similar", SIMILAR_FRACC: "Compras similares que suman más que una grande", AGOTAMIENTO: "Rubro que se agota pronto al ritmo actual",
  SYNC_NO_REGISTRADO: "Contrato en SECOP sin control previo", SYNC_FUERA_DE_RUBRO: "Contrato en SECOP fuera de los rubros",
  SYNC_RUBRO_MAL_ASIGNADO: "Contrato cargado a otro rubro", SYNC_SOBRECUPO: "Contrato en SECOP por encima del cupo",
  SYNC_DIFERENCIA_VALOR: "Valor distinto en SECOP y en la plataforma", SYNC_VALOR_ATIPICO: "Valor atípico frente a contratos similares",
  SYNC_ANTECEDENTES: "Contratista con antecedentes", SYNC_FACTURADO_SIN_SOPORTE: "Facturado en SECOP sin factura validada",
  SYNC_FACTURA_PENDIENTE: "Factura sin validar o sin recibido",
  PRENSA: "Noticias de prensa sobre un hallazgo",
  DIAN: "CUFE no validado en la DIAN",
};

const explicar = (a: Fila) =>
  `${a.regla} (${REGLAS[String(a.regla)] ?? a.regla}): observado ${a.valor}${a.unidad ? ` ${a.unidad}` : ""}, umbral ${a.umbral}. ${a.detalle ?? ""}`.replace(/\s+/g, " ").trim();

// Reglas calculadas en vivo desde db/queries (barrido de toda la emergencia).
const CALCULADAS = ["04_d1_cufe.sql", "05_d2_nit_numero.sql", "06_d3_sha256.sql", "07_d4_casi_duplicado.sql",
  "08_sobreprecio.sql", "09_s5_vinculos.sql", "10_d6_duplicidad_actores.sql", "16_d5_fraccionamiento.sql"];

export async function alertas(e: string, sp: URLSearchParams) {
  await existe(e);
  return leerAlertas(e, sp);
}

// Sin chequear que la emergencia exista: el test de Ley 1581 barre también 'auditoria' (contratistas verificados con Croma,
// donde están las personas naturales reales). La API pública entra solo por alertas().
export async function leerAlertas(e: string, sp: URLSearchParams) {
  const pg = pagina(sp);
  const f = { e, regla: texto(sp, "regla"), nivel: texto(sp, "nivel"), estado: texto(sp, "estado"), limite: pg.limite + 1, offset: pg.offset };
  const registradas = await leer(
    `SELECT id, 'REGISTRADA' AS origen, regla, toString(nivel) AS nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle,
            toString(estado) AS estado, fuente_simulada, ts
     FROM alertas FINAL
     WHERE emergencia_id = {e:String} AND ({regla:String} = '' OR regla = {regla:String})
       AND ({nivel:String} = '' OR toString(nivel) = {nivel:String}) AND ({estado:String} = '' OR toString(estado) = {estado:String})
     ORDER BY ts DESC, id LIMIT {limite:UInt32} OFFSET {offset:UInt32}`, f);
  let calculadas: Fila[] = [];
  if (e !== OBSERVACION && sp.get("calculadas") !== "0") {
    const ahora = aCH(new Date());
    const p = { emergencia_id: e, factura_id: "", nit: "", as_of: ahora };
    const res = await Promise.all(CALCULADAS.map((a) => leer(sql(a), p)));
    calculadas = res.flat().map((a): Fila => ({ ...a, origen: "CALCULADA", estado: "ABIERTA",
      ...(a.regla === "S5" ? { detalle: s5Publico(String(a.detalle ?? "")) } : {}) }))
      .filter((a) => (!f.regla || a.regla === f.regla) && (!f.nivel || a.nivel === f.nivel));
  }
  // Ley 1581: el detalle de S3/S7 escrito antes llevaba «NIT <cédula> (<nombre>)»; entidad_id de un PROVEEDOR es su documento
  // y el id de la alerta de la auditoría lo repite («auditoria:S7:<documento>»).
  const pn = await documentosPN();
  const conTexto = (xs: Fila[]) => proyectar("alertas", xs.map((a0) => {
    const a: Fila = { ...a0, ...textoPN(a0, pn, "id", "detalle"), entidad_id: nitPN(a0.entidad_id, pn) };
    return { ...a, nombre_regla: REGLAS[String(a.regla)] ?? "", explicacion: explicar(a) };
  }));
  return {
    emergencia_id: e, pagina: pg.pagina, limite: pg.limite, hay_mas: registradas.length > pg.limite,
    registradas: conTexto(registradas.slice(0, pg.limite)),
    calculadas: conTexto(calculadas),
  };
}

// 09_s5_vinculos arma «Comparte telefono con 900…, 901…; direccion con 902…» desde los TIPOS de vínculo (hashes salados,
// nunca el dato). Se reescribe al formato público «comparte teléfono con proveedor NIT X».
export function s5Publico(detalle: string): string {
  const cuerpo = detalle.replace(/^Comparte\s+/i, "");
  const pares = cuerpo.split("; ").map((s) => {
    const m = s.match(/^(\S+) con (.+)$/);
    return m ? { tipo: m[1], nits: m[2].split(", ").filter((n) => /^[\w.-]+$/.test(n)) } : null;
  });
  if (!cuerpo || pares.some((p) => !p)) return "comparte datos de contacto con otro proveedor (detalle oculto)";
  return textoS5(pares as { tipo: string; nits: string[] }[]);
}

export async function parametros(e: string, a_fecha?: string) {
  await existe(e);
  const filas = await leer(
    `SELECT clave, valor_num, valor_txt, unidad, version, vigente_desde, origen
     FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = {f:DateTime64(3, 'UTC')}) ORDER BY clave`,
    { e, f: a_fecha ?? aCH(new Date()) });
  return { emergencia_id: e, a_fecha: a_fecha ?? null, parametros: proyectar("parametros", filas) };
}

export async function parametrosHistorial(e: string, sp: URLSearchParams) {
  await existe(e);
  const pg = pagina(sp);
  const [filas, r] = await Promise.all([
    leer(`SELECT emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, ts, usuario, motivo, fuente
          FROM parametros WHERE emergencia_id IN ({e:String}, '*') AND ({clave:String} = '' OR clave = {clave:String})
          ORDER BY clave, vigente_desde, version LIMIT {limite:UInt32} OFFSET {offset:UInt32}`,
      { e, clave: texto(sp, "clave"), limite: pg.limite + 1, offset: pg.offset }),
    roles(e),
  ]);
  const datos = proyectar("parametros_historial", filas.slice(0, pg.limite)).map((f) => ({ ...f, usuario: persona(String(f.usuario ?? ""), r) }));
  return { emergencia_id: e, pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos };
}

// Ley 1581 (ADR 0024): v_proveedores_publico deja nit vacío y razon_social «Persona natural» si es persona natural efectiva
// (pn_efectiva, la misma definición de v_contratos_std). nit_interno solo cruza con las señales; no se proyecta. Buscar por
// la cédula de una persona natural da 404, igual que un NIT que no existe.
export async function proveedores(e: string, nit = "") {
  await existe(e);
  return leerProveedores(e, nit);
}

// Ídem leerAlertas: sin chequear la emergencia, para barrer 'auditoria' en el test.
export async function leerProveedores(e: string, nit = "") {
  const [base, senales, s5, pn] = await Promise.all([
    leer(`SELECT nit_interno, nit, razon_social, estado, score, fecha_matricula, ciiu, municipio_dane, estado_rues,
                 ultimo_anio_renovado, fecha_inscripcion, inscripcion_tardia
          FROM v_proveedores_publico
          WHERE emergencia_id = {e:String} AND ({nit:String} = '' OR (nit_interno = {nit:String} AND persona_natural_efectiva = 0))
          ORDER BY persona_natural_efectiva, nit_interno`,
      { e, nit }),
    leer(sql("14_score_proveedor.sql"), { emergencia_id: e, nit }),
    leer<{ entidad_id: string; detalle: string }>(sql("09_s5_vinculos.sql"), { emergencia_id: e, nit }),
    documentosPN(),
  ]);
  if (nit && !base.length) throw new ErrorApi(404, `proveedor NIT ${nit} no existe en ${e}`);
  const s5Por = new Map(s5.map((x) => [x.entidad_id, ocultarPN(s5Publico(x.detalle), pn)]));
  const datos = base.map((p) => {
    const mias = senales.filter((s) => s.nit === p.nit_interno).map((s): Fila =>
      // S5: el valor guardado puede ser un dato de contacto; sale solo el texto con tipo de vínculo y NIT.
      s.senal === "S5" ? { ...s, valor: "", detalle: s5Por.get(String(p.nit_interno)) ?? textoS5([]) } : { ...s, ...textoPN(s, pn, "detalle") });
    return { ...p, score_total: mias[0]?.score_total ?? null, decision_calculada: mias[0]?.decision_calculada ?? null,
      senales: proyectar("senales", mias) };
  });
  return { emergencia_id: e, proveedores: proyectar("proveedores", datos) };
}

// Directorio de todas las emergencias: una fila por proveedor con su última evaluación. nit_interno solo agrupa; no se
// proyecta (ADR 0024: persona natural efectiva sale con nit vacío y «Persona natural», igual que en leerProveedores).
export type ProveedorDirectorio = {
  nit: string; razon_social: string; estado: string; score: number; score_max: number; emergencias: number;
  ultima_emergencia: string; ciiu: string; estado_rues: string; fecha_inscripcion: string;
};
export async function directorioProveedores() {
  const filas = await leer<ProveedorDirectorio>(
    `SELECT argMax(n, k) AS nit, argMax(rs, k) AS razon_social, argMax(es, k) AS estado,
            toUInt8(argMax(sc, k)) AS score, toUInt8(max(sc)) AS score_max, toUInt32(uniqExact(em)) AS emergencias,
            argMax(em, k) AS ultima_emergencia, argMax(ci, k) AS ciiu,
            argMax(ru, k) AS estado_rues, toString(max(fi)) AS fecha_inscripcion
     FROM (SELECT nit_interno AS ni, nit AS n, razon_social AS rs, toString(estado) AS es, score AS sc, toString(emergencia_id) AS em,
                  toString(ciiu) AS ci, toString(estado_rues) AS ru, fecha_inscripcion AS fi, tuple(fecha_inscripcion, emergencia_id) AS k
           FROM v_proveedores_publico WHERE emergencia_id != 'observacion'
             AND emergencia_id NOT IN (SELECT id FROM emergencias FINAL WHERE NOT (${VISIBLES})))
     GROUP BY ni
     ORDER BY score DESC, razon_social`, {});
  return filas.map((x) => ({ ...x, score: Number(x.score), score_max: Number(x.score_max), emergencias: Number(x.emergencias) }));
}

export async function auditoria(e: string, sp: URLSearchParams) {
  await existe(e);
  const pg = pagina(sp);
  const [filas, r] = await Promise.all([
    leer(paginada("11_auditoria_linea_tiempo.sql"), { emergencia_id: e, desde: fecha(sp.get("desde"), "desde", new Date(0)),
      hasta: fecha(sp.get("hasta"), "hasta", new Date("2999-01-01")), limite: pg.limite + 1, offset: pg.offset }),
    roles(e),
  ]);
  const pn = await documentosPN();
  const datos = proyectar("auditoria", filas.slice(0, pg.limite))
    .map((f) => ({ ...f, ...textoPN(f, pn, "motivo", "detalle"), usuario: persona(String(f.usuario ?? ""), r) }));
  return { emergencia_id: e, pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos };
}

export async function integridad(e: string) {
  await existe(e);
  const filas = proyectar("integridad", await leer(sql("13_integridad_libro.sql"), { emergencia_id: e }));
  return { emergencia_id: e, ok: filas.every((f) => Boolean(f.ok)), chequeos: filas };
}

// Score de auditoría de cada contrato SECOP (ADR 0010, PARAMETROS §21): embudo, tabla con desglose y detalle por contrato.
// Lee la última corrida de db/auditoria/correr.sh; el desglose suma exactamente puntos_brutos (score = tope de eso).
const PERIODOS = ["", "CRISIS", "PRE_CRISIS", "OTRO"];
const NIVELES = ["", "CRITICO", "ALTO", "MEDIO", "BAJO", "SIN_HALLAZGOS"];
// Ley 1581 (ADR 0024): nit_proveedor y proveedor salen de v_score_contrato ya ocultos si es persona natural efectiva.

export async function auditoriaContratos(sp: URLSearchParams) {
  const pg = pagina(sp);
  const periodo = texto(sp, "periodo").toUpperCase();
  if (!PERIODOS.includes(periodo)) throw new ErrorApi(400, `periodo debe ser uno de ${PERIODOS.filter(Boolean).join(", ")}`);
  const nivel = texto(sp, "nivel").toUpperCase();
  if (!NIVELES.includes(nivel)) throw new ErrorApi(400, `nivel debe ser uno de ${NIVELES.filter(Boolean).join(", ")}`);
  const regla = texto(sp, "regla").toUpperCase();
  if (regla && !/^A\d{1,2}$/.test(regla)) throw new ErrorApi(400, "regla debe tener la forma A<n>");
  const [embudo, corrida, filas] = await Promise.all([
    leer(sql("35_embudo_auditoria.sql")),
    // Última corrida y créditos de Croma gastados en la auditoría de contratistas (ledger croma_llamadas, emergencia 'auditoria').
    leer(`SELECT corrida_id, ts, contratos, hallazgos, version_parametros,
                 (SELECT sum(creditos) FROM croma_llamadas WHERE emergencia_id = 'auditoria') AS creditos_croma
          FROM auditoria_corridas ORDER BY ts DESC LIMIT 1`),
    leer(`SELECT * FROM v_score_contrato WHERE ({periodo:String} = '' OR periodo = {periodo:String})
            AND ({nivel:String} = '' OR nivel = {nivel:String})
            AND ({regla:String} = '' OR has(reglas, {regla:String}))
          ORDER BY score DESC, valor DESC, id_contrato LIMIT {limite:UInt32} OFFSET {offset:UInt32}`,
      { periodo, nivel, regla, limite: pg.limite + 1, offset: pg.offset }),
  ]);
  return { periodo: periodo || null, nivel: nivel || null, regla: regla || null, corrida: proyectar("corrida_auditoria", corrida)[0] ?? null,
    embudo: proyectar("embudo_auditoria", embudo), pagina: pg.pagina, limite: pg.limite,
    hay_mas: filas.length > pg.limite, datos: proyectar("score_contrato", filas.slice(0, pg.limite)) };
}

export async function auditoriaContrato(id: string) {
  if (!/^[\w.-]{1,64}$/.test(id)) throw new ErrorApi(400, "id de contrato inválido");
  const filas = await leer(`SELECT * FROM v_score_contrato WHERE id_contrato = {id:String}`, { id });
  if (!filas.length) throw new ErrorApi(404, `contrato ${id} no existe`);
  return proyectar("score_contrato", filas)[0];
}

// Qué cambió desde la corrida anterior (v_auditoria_delta y db/queries/44, ADR 0022): resumen con las cifras y una página
// de cambios, filtrable por tipo y por periodo. CRITICO nuevos primero, después por valor.
export const TIPOS_DELTA = ["", "ENTRA_MEDIO_O_MAS", "SALE_MEDIO_O_MAS", "CAMBIO_NIVEL", "HALLAZGO_NUEVO", "HALLAZGO_DESAPARECIDO", "CONTRATISTA_AUDITADO"];
export async function auditoriaDelta(sp: URLSearchParams) {
  const pg = pagina(sp);
  const tipo = texto(sp, "tipo").toUpperCase();
  if (!TIPOS_DELTA.includes(tipo)) throw new ErrorApi(400, `tipo debe ser uno de ${TIPOS_DELTA.filter(Boolean).join(", ")}`);
  const periodo = texto(sp, "periodo").toUpperCase();
  if (!PERIODOS.includes(periodo)) throw new ErrorApi(400, `periodo debe ser uno de ${PERIODOS.filter(Boolean).join(", ")}`);
  const critico = sp.get("critico_nuevo") === "1";
  const [resumen, filas] = await Promise.all([
    leer(sql("44_auditoria_delta_resumen.sql")),
    leer(`SELECT * FROM v_auditoria_delta WHERE ({tipo:String} = '' OR tipo = {tipo:String})
            AND ({periodo:String} = '' OR periodo = {periodo:String}) AND (NOT {critico:Bool} OR critico_nuevo)
          ORDER BY critico_nuevo DESC, valor DESC, id_contrato, regla, nit_proveedor LIMIT {limite:UInt32} OFFSET {offset:UInt32}`,
      { tipo, periodo, critico, limite: pg.limite + 1, offset: pg.offset }),
  ]);
  return { tipo: tipo || null, periodo: periodo || null, resumen: proyectar("delta_resumen", resumen)[0] ?? null,
    pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos: proyectar("delta_auditoria", filas.slice(0, pg.limite)) };
}

// S10 (ADR 0026): cuántos contratistas de la crisis pedirían segunda firma en la compuerta por su historial en SECOP, con
// el valor global de gate_historial_nivel_min. Una fila (db/queries/45), sin PII.
export async function auditoriaGate() {
  return proyectar("gate_historial", await leer(sql("45_gate_historial.sql"), { emergencia_id: "*" }))[0] ?? null;
}

// Destilado de la última corrida (v_auditoria_destilado, AUDITORIA_CRISIS §9): de lo ingestado a lo que la compuerta frena,
// con contratos y valor en COP por periodo, y lo que no se revisó (NO_AUDITADO, EVIDENCIA_VENCIDA) como cubetas aparte.
export async function auditoriaDestilado() {
  return proyectar("destilado_auditoria", await leer(`SELECT * FROM v_auditoria_destilado ORDER BY orden`));
}

// Cobertura por tipo de irregularidad (tipos_irregularidad, AUDITORIA_CRISIS §9): estado declarado (COBERTURA, PARCIAL o
// SIN_COBERTURA, con el motivo) y lo que deja hoy cada regla. A23, A29 y A30 no son de grano contrato ni se guardan por corrida:
// v_cobertura_regla los deja en NULL y aquí se cuentan con db/queries/36 y 37, las mismas consultas de AUDITORIA_CRISIS §3.
type Entidades = { q36: Fila | undefined; q37: Fila | undefined };
export function completarReglasEntidad(reglas: Fila[], { q36, q37 }: Entidades): Fila[] {
  const tasa = (h: unknown, u: unknown) => (Number(u) > 0 ? Math.round((10000 * Number(h)) / Number(u)) / 100 : null);
  const cuenta: Record<string, [unknown, unknown] | undefined> = {
    A23: q36 && [q36.procesos_sin_contrato, q36.procesos],
    A29: q36 && [q36.entidades_sin_publicar, q36.entidades],
    A30: q37 && [q37.entidades_nomina, q37.entidades],
  };
  return reglas.map((r) => {
    const c = cuenta[String(r.regla)];
    if (!c || r.hallazgos !== null) return r;
    return { ...r, hallazgos: Number(c[0]), universo: Number(c[1]), tasa_pct: tasa(c[0], c[1]) };
  });
}

export async function auditoriaCobertura() {
  const [tipos, reglas, [q36], [q37]] = await Promise.all([
    leer(`SELECT * FROM v_cobertura_irregularidad ORDER BY orden`),
    leer(`SELECT * FROM v_cobertura_regla`),
    leer(`SELECT count() AS entidades, countIf(cumple = 0) AS entidades_sin_publicar, sum(vencidos) AS procesos,
                 sum(n_sin_contrato) AS procesos_sin_contrato FROM (\n${sql("36_publicidad_entidades.sql")}\n)`),
    leer(`SELECT count() AS entidades, countIf(cumple = 0) AS entidades_nomina FROM (\n${sql("37_urgencia_nomina_entidades.sql")}\n)`),
  ]);
  const porRegla = new Map(proyectar("cobertura_regla", completarReglasEntidad(reglas, { q36, q37 })).map((r) => [String(r.regla), r]));
  return proyectar("cobertura_tipo", tipos).map((t): Fila & { detalle: Fila[] } => ({ ...t, detalle: (t.reglas as string[]).map((r) => porRegla.get(r) ?? { regla: r }) }));
}

// Resumen por regla de la última corrida: cuántos contratos incumplen, cuántos suman puntos y cuántos quedaron en 0
// porque el régimen exceptúa el procedimiento (el contraste ingenuo vs correcto, regla por regla).
export async function auditoriaReglas(sp: URLSearchParams) {
  const periodo = texto(sp, "periodo").toUpperCase();
  if (!PERIODOS.includes(periodo)) throw new ErrorApi(400, `periodo debe ser uno de ${PERIODOS.filter(Boolean).join(", ")}`);
  // nombre_regla y base_legal vienen de PARAMETROS §21 (aud_nombre_A<n>, aud_base_legal_A<n>). evaluados_croma: contratos del
  // periodo cuyo contratista se verificó con Croma; solo las reglas CONTRATISTA dependen de eso.
  const filas = await leer(`
    WITH (SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
          FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
         (SELECT count() FROM v_score_contrato WHERE ({periodo:String} = '' OR periodo = {periodo:String})) AS universo,
         (SELECT countIf(cobertura_contratista = 'AUDITADO') FROM v_score_contrato WHERE ({periodo:String} = '' OR periodo = {periodo:String})) AS auditados
    SELECT h.regla AS regla, pt[concat('aud_nombre_', h.regla)] AS nombre_regla, pt[concat('aud_base_legal_', h.regla)] AS base_legal,
           any(h.tipo_regla) AS tipo_regla, any(h.aplicacion) AS aplicacion, toString(max(h.severidad)) AS severidad,
           uniqExact(h.id_contrato) AS contratos, uniqExactIf(h.id_contrato, h.puntos > 0) AS con_puntos,
           uniqExactIf(h.id_contrato, h.puntos = 0 AND h.puntos_ordinario > 0) AS exceptuados, max(h.puntos_ordinario) AS puntos_max,
           if(any(h.tipo_regla) = 'CONTRATISTA', auditados, universo) AS evaluados, universo
    FROM hallazgos_contrato AS h
    INNER JOIN (SELECT id_contrato FROM v_score_contrato WHERE {periodo:String} = '' OR periodo = {periodo:String}) AS k USING (id_contrato)
    WHERE h.corrida_id = (SELECT argMax(corrida_id, ts) FROM auditoria_corridas)
    GROUP BY h.regla ORDER BY toUInt8OrZero(substring(h.regla, 2))`, { periodo });
  return proyectar("reglas_auditoria", filas);
}

// A19 priorizada por un modelo System One (docs/JEV.md, ADR 0020): última corrida del caso 'vinculacion' en
// evaluaciones_semanticas. Modo OBSERVACION: no cambia score ni hallazgos; ordena la cola del auditor. Cada fila trae la
// elección del modelo, su distribución completa y la regla de código que la convirtió en prioridad.
export async function auditoriaA19(sp: URLSearchParams) {
  const pg = pagina(sp);
  const prioridad = texto(sp, "prioridad").toUpperCase();
  if (prioridad && !(ORDEN_PRIORIDAD as string[]).includes(prioridad)) throw new ErrorApi(400, `prioridad debe ser una de ${ORDEN_PRIORIDAD.join(", ")}`);
  const ultima = `(SELECT argMax(corrida_id, ts) FROM evaluaciones_semanticas WHERE caso = 'vinculacion')`;
  const base = `
    WITH e AS (SELECT * FROM evaluaciones_semanticas WHERE caso = 'vinculacion' AND corrida_id = ${ultima}),
         c AS (SELECT id_contrato, url, entidad_std AS entidad, departamento_std_nombre AS departamento, fecha_firma, valor, objeto
               FROM v_contratos_std WHERE id_contrato IN (SELECT id_contrato FROM e))`;
  const [corrida, resumen, filas] = await Promise.all([
    leer(`SELECT corrida_id, max(ts) AS ts, any(version_preguntas) AS version_preguntas, any(proveedor) AS proveedor, any(modelo) AS modelo,
                 count() AS contratos
          FROM evaluaciones_semanticas WHERE caso = 'vinculacion' AND corrida_id = ${ultima} GROUP BY corrida_id`),
    leer(`${base} SELECT e.prioridad AS prioridad, count() AS contratos, uniqExact(e.objeto_hash) AS objetos, sum(c.valor) AS valor
          FROM e INNER JOIN c USING (id_contrato) GROUP BY prioridad`),
    leer(`${base} SELECT e.id_contrato AS id_contrato, c.url AS url, c.entidad AS entidad, c.departamento AS departamento, c.fecha_firma AS fecha_firma,
                 c.valor AS valor, c.objeto AS objeto, e.eleccion AS eleccion, e.probabilidad AS probabilidad, e.probabilidades AS probabilidades,
                 e.prioridad AS prioridad, e.motivo AS motivo, e.efecto_operativo AS efecto_operativo
          FROM e INNER JOIN c USING (id_contrato)
          WHERE {prioridad:String} = '' OR e.prioridad = {prioridad:String}
          ORDER BY indexOf({orden:Array(String)}, e.prioridad), c.valor DESC, e.id_contrato
          LIMIT {limite:UInt32} OFFSET {offset:UInt32}`,
      { prioridad, orden: ORDEN_PRIORIDAD, limite: pg.limite + 1, offset: pg.offset }),
  ]);
  const regla = (f: Record<string, unknown>) => ({ ...f, regla: REGLA_PRIORIDAD[f.prioridad as keyof typeof REGLA_PRIORIDAD] ?? "" });
  const orden = (f: Record<string, unknown>) => ORDEN_PRIORIDAD.indexOf(f.prioridad as (typeof ORDEN_PRIORIDAD)[number]);
  return {
    modo: "OBSERVACION", efecto_operativo: "NINGUNO", prioridad: prioridad || null,
    corrida: proyectar("a19_corrida", corrida)[0] ?? null,
    resumen: proyectar("a19_resumen", resumen.map(regla).sort((a, b) => orden(a) - orden(b))),
    pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite,
    datos: proyectar("a19_priorizada", filas.slice(0, pg.limite).map(regla)),
  };
}
