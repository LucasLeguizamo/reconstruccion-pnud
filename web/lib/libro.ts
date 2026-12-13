// La compuerta con estado: turno por emergencia + lectura del libro + registro. La decisión es de evaluar() (pura).
// ClickHouse no tiene transacciones: leer disponible e insertar en dos pasos solo es seguro si nadie más asigna en
// medio. Dos capas (ADR 0031, que reemplaza la instancia única de ADR 0027):
//   1. cola en memoria por clave: dentro de una instancia los pedidos esperan su turno sin ir a ClickHouse;
//   2. turno en ClickHouse (turno.ts, tabla compuerta_turnos): excluye entre instancias de Vercel, procesos
//      `next start` y despliegues vivos a la vez. El turno tiene plazo; registrar() no escribe con el turno vencido
//      y, tras escribir una ASIGNACION, relee el rubro y la revierte si otra escritura pasó el tope.
// ponytail: el turno cuesta 3 o 4 viajes a ClickHouse por operación (mirar, pedir, leer, soltar). Con muchas
// escrituras por segundo en una misma emergencia, el siguiente paso es un dueño del cupo (Postgres con
// SELECT … FOR UPDATE o Keeper) en vez de una tabla append-only.
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente } from "./ch.ts";
import { evaluar, montoDe, pideFirma, rangoNivel, reglasFirma, reversoPorConcurrencia, rubroDe, NIVELES_AUDITORIA, type Actor, type Alerta, type AlertaGuardada, type Asignacion, type ContratoHistorial, type Decision, type Estado, type Evento, type Factura, type Historial, type Linea, type Prm, type Proveedor, type SenalCapacidad, type SenalHistorial, type Solicitud } from "./compuerta.ts";
import { RUES, patrimonioDeRues, type Rues } from "./croma/senales.ts";
import { conTurno, SinTurno, TurnoVencido, type Turno } from "./turno.ts";

const colas = new Map<string, Promise<unknown>>();
let compartido: ClickHouseClient | undefined;

// Serializa fn por clave en esta instancia y, dentro, toma el turno de la clave en ClickHouse (el de la base de `c`):
// fn corre con exclusión entre instancias. Si el turno no llega en compuerta_espera_max_ms, falla con SinTurno.
export function enCola<T>(clave: string, fn: (t: Turno) => Promise<T>, c?: ClickHouseClient): Promise<T> {
  const correr = () => conTurno(c ?? (compartido ??= cliente()), clave, fn);
  const previa = colas.get(clave) ?? Promise.resolve();
  const turno = previa.then(correr, correr);
  const cola = turno.catch(() => undefined);
  colas.set(clave, cola);
  void cola.then(() => { if (colas.get(clave) === cola) colas.delete(clave); }); // no acumular claves (PQR, píldoras)
  return turno;
}

// Lectura fuerte: la compuerta tiene que ver el INSERT anterior aunque lo haya atendido otra réplica.
const FUERTE = { select_sequential_consistency: "1" } as const;
const NUM = ["umbral_alerta", "umbral_critico", "umbral_bloqueo", "aprobaciones_critico", "aprobaciones_reserva",
  "aprobaciones_proveedor_alerta", "aprobaciones_sobregiro", "reserva_absorbe_reducciones_primero",
  "monto_max_temprano", "monto_max_tardio", "dias_inscripcion_temprana", "sobreprecio_alerta", "sobreprecio_bloqueo", "tolerancia_cantidad",
  "adicion_monto_segunda_firma", "aprobaciones_adicion", "dup_tolerancia_total", "dup_ventana_dias", "dup_similitud_items",
  "dup_tolerancia_cantidad", "dup_tolerancia_precio",
  "fracc_ventana_dias", "aprobaciones_fraccionamiento", "aprobaciones_resolver_alerta",
  // S9 capacidad (PARAMETROS §5): reusa los umbrales y puntos de A17/A27 (§21), ADR 0014.
  "aud_capacidad_multiplo", "aud_capacidad_multiplo_grave", "aud_puntos_A17", "aud_puntos_A27",
  // S2, S4 y S6 al asignar (PARAMETROS §5).
  "s2_puntos", "s4_puntos", "s6_puntos", "s4_multiplo", "s6_concentracion", "score_alerta_min", "score_no_validado_min"] as const;
// Claves de texto. gate_historial_nivel_min y gate_historial_reglas_firma: S10 historial (PARAMETROS §5, ADR 0026 y 0033).
const TXT = ["rubro_reserva", "gate_historial_nivel_min", "gate_historial_reglas_firma"] as const;
// Niveles que puede tomar gate_historial_nivel_min: un valor fuera de la lista no se adivina, falla cerrado.
const NIVEL_GATE = ["MEDIO", "ALTO", "CRITICO"];

async function filas<T>(c: ClickHouseClient, query: string, query_params: Record<string, unknown>) {
  const rs = await c.query({ query, query_params, format: "JSONEachRow", clickhouse_settings: FUERTE });
  return rs.json<T>();
}

export async function leerEstado(c: ClickHouseClient, emergencia_id: string): Promise<Estado> {
  const p = { e: emergencia_id };
  const [prm, emer, cuadre, pesos, sobregiros, asignaciones, facturas, actores, aportes, aprobadores] = await Promise.all([
    filas<{ clave: string; v: number; t: string }>(c,
      `SELECT clave, toFloat64(argMax(valor_num, (emergencia_id != '*', vigente_desde, version))) AS v,
              argMax(valor_txt, (emergencia_id != '*', vigente_desde, version)) AS t
       FROM parametros WHERE emergencia_id IN ({e:String}, '*') GROUP BY clave`, p),
    filas<{ d: string }>(c, `SELECT toString(toDate(declaratoria_ts)) AS d FROM emergencias FINAL WHERE id = {e:String}`, p),
    filas<{ rubro: string; comprometido: string; total: string }>(c,
      `SELECT rubro, sum(comprometido) AS comprometido, sum(total_delta) AS total FROM cuadre_rubro
       WHERE emergencia_id = {e:String} GROUP BY rubro`, p),
    filas<{ m: Record<string, number>; d: string }>(c,
      `SELECT argMax(pesos, (ts, id)) AS m, argMax(detalle, (ts, id)) AS d FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'REPROGRAMACION'`, p),
    // Última marca SOBREGIRO por rubro: si es la aceptación (regla ACEPTADO), su monto es lo aceptado.
    filas<{ r: string; regla_ultima: string; monto_ultimo: string }>(c,
      `SELECT rubro AS r, argMax(regla, (ts, id)) AS regla_ultima, argMax(monto, (ts, id)) AS monto_ultimo FROM eventos_libro
       WHERE emergencia_id = {e:String} AND tipo = 'SOBREGIRO' GROUP BY rubro`, p),
    filas<{ a: string; r: string; nit: string; fecha: string; neto: string; fac: string; caus: string; pag: string }>(c,
      `SELECT asignacion_id AS a, anyIf(rubro, tipo = 'ASIGNACION') AS r, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS nit,
              anyIf(toString(toDate(ts)), tipo = 'ASIGNACION') AS fecha,
              sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS neto, sumIf(monto, tipo = 'FACTURA') AS fac,
              sumIf(monto, tipo = 'RECIBIDO') AS caus, sumIf(monto, tipo = 'PAGO') AS pag
       FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != ''
         AND tipo IN ('ASIGNACION', 'LIBERACION', 'FACTURA', 'RECIBIDO', 'PAGO')
       GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0`, p),
    // Facturas aceptadas: la cabecera que decide D1–D3 viaja en el `detalle` del evento FACTURA (el libro es la fuente).
    filas<{ f: string; a: string; nit: string; numero: string; cufe: string; sha: string; fecha: string; items: string[]; cargo: string;
            tot: string; caus: string; pag: string; receptores: string[] }>(c,
      `SELECT factura_id AS f, anyIf(asignacion_id, tipo = 'FACTURA') AS a, anyIf(detalle, tipo = 'FACTURA') AS cab,
              JSONExtractString(cab, 'nit') AS nit, JSONExtractString(cab, 'numero') AS numero, JSONExtractString(cab, 'cufe') AS cufe,
              JSONExtractString(cab, 'sha256') AS sha, JSONExtractString(cab, 'fecha') AS fecha, JSONExtract(cab, 'items', 'Array(String)') AS items,
              anyIf(usuario, tipo = 'FACTURA') AS cargo, sumIf(monto, tipo = 'FACTURA') AS tot, sumIf(monto, tipo = 'RECIBIDO') AS caus,
              sumIf(monto, tipo = 'PAGO') AS pag, groupUniqArrayIf(usuario, tipo = 'RECIBIDO') AS receptores
       FROM eventos_libro WHERE emergencia_id = {e:String} AND factura_id != '' AND tipo IN ('FACTURA', 'RECIBIDO', 'PAGO')
       GROUP BY factura_id HAVING countIf(tipo = 'FACTURA') > 0`, p),
    // Actores (PARAMETROS §8): estado y compromiso vigentes; lo aportado sale del libro (ADICION − REDUCCION con su actor_id).
    filas<{ id: string; estado: Actor["estado"]; comp: string }>(c,
      `SELECT id, toString(estado) AS estado, compromiso_monto AS comp FROM actores FINAL WHERE emergencia_id = {e:String}`, p),
    filas<{ id: string; ap: string }>(c,
      `SELECT actor_id AS id, sumIf(monto, tipo = 'ADICION') - sumIf(monto, tipo = 'REDUCCION') AS ap FROM eventos_libro
       WHERE emergencia_id = {e:String} AND actor_id != '' AND tipo IN ('ADICION', 'REDUCCION') GROUP BY actor_id`, p),
    // Quién puede dar una segunda firma hoy (PARAMETROS §17): evaluar() rechaza con R1 la firma de cualquier otro.
    filas<{ u: string }>(c,
      `SELECT DISTINCT usuario_id AS u FROM roles_vigentes(a_fecha = now64(3))
       WHERE rol = 'APROBADOR' AND emergencia_id IN ({e:String}, '*')`, p),
  ]);
  if (!emer.length) throw new Error(`emergencia ${emergencia_id} no existe`);
  const pv = Object.fromEntries(prm.map((r) => [r.clave, r]));
  const falta = [...NUM, ...TXT].filter((k) => !pv[k]);
  if (falta.length) throw new Error(`faltan parámetros: ${falta.join(", ")}`); // falla cerrado, nunca un default aquí
  if (!NIVEL_GATE.includes(pv.gate_historial_nivel_min.t))
    throw new Error(`gate_historial_nivel_min = «${pv.gate_historial_nivel_min.t}»: debe ser ${NIVEL_GATE.join(", ")} (PARAMETROS §5)`);
  // Un código que no es de una regla de auditoría (A<n>) no se adivina: falla cerrado (ADR 0033). Vacío es válido.
  const malas = reglasFirma(pv.gate_historial_reglas_firma.t).filter((r) => !/^A\d{1,3}$/.test(r));
  if (malas.length)
    throw new Error(`gate_historial_reglas_firma = «${pv.gate_historial_reglas_firma.t}»: ${malas.join(", ")} no es un código de regla A<n> (PARAMETROS §5)`);
  return {
    emergencia_id,
    declaratoria: emer[0].d,
    hoy: new Date().toISOString().slice(0, 10),
    total: cuadre.reduce((a, r) => a + Number(r.total), 0),
    pesos: numeros(pesos[0]?.m ?? {}),
    // Pesos base: los guarda cada REPROGRAMACION en `detalle` (ADR 0005); la inicial de la semilla no los trae y vale la suya.
    pesos_base: numeros(base(pesos[0]?.d) ?? pesos[0]?.m ?? {}),
    comprometido: Object.fromEntries(cuadre.filter((r) => r.rubro !== "GLOBAL").map((r) => [r.rubro, Number(r.comprometido)])),
    sobregiro_aceptado: Object.fromEntries(sobregiros.filter((x) => x.regla_ultima === "ACEPTADO").map((x) => [x.r, Number(x.monto_ultimo)])),
    asignaciones: Object.fromEntries(asignaciones.map((x): [string, Asignacion] => [x.a, {
      rubro: x.r, proveedor_nit: x.nit, monto: Number(x.neto), facturado: Number(x.fac), causado: Number(x.caus), pagado: Number(x.pag), fecha: x.fecha,
    }])),
    facturas: Object.fromEntries(facturas.map((x): [string, Factura] => [x.f, {
      asignacion_id: x.a, nit: x.nit, numero: x.numero, cufe: x.cufe, sha256: x.sha, total: Number(x.tot), causado: Number(x.caus),
      pagado: Number(x.pag), receptores: x.receptores, fecha: x.fecha, items: x.items ?? [], cargada_por: x.cargo,
    }])),
    actores: Object.fromEntries(actores.map((x): [string, Actor] => [x.id, {
      id: x.id, estado: x.estado, compromiso_monto: Number(x.comp), aportado: Number(aportes.find((y) => y.id === x.id)?.ap ?? 0),
    }])),
    aprobadores: aprobadores.map((x) => x.u),
    prm: { ...Object.fromEntries(NUM.map((k) => [k, pv[k].v])), ...Object.fromEntries(TXT.map((k) => [k, pv[k].t])) } as Prm,
  };
}

const numeros = (m: Record<string, number | string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number(v)]));
function base(detalle: string | undefined): Record<string, number> | undefined {
  if (!detalle) return undefined;
  try { return JSON.parse(detalle).pesos_base; } catch { return undefined; }
}

// Proveedor validado y lo que hace falta para S2, S4 y S6: CIIU con sus rubros afines (ciiu_rubro) y su mayor contrato
// público previo (proveedor_historial, SECOP I/II). `alAsignar`: además, patrimonio (S9) e historial en SECOP (S10).
async function leerProveedor(c: ClickHouseClient, emergencia_id: string, nit: string, alAsignar = false, reglas: string[] = []): Promise<Proveedor | undefined> {
  const [r] = await filas<Proveedor & { score: number }>(c,
    `SELECT nit, toString(estado) AS estado, toString(fecha_inscripcion) AS fecha_inscripcion, toUInt8(score) AS score, toString(ciiu) AS ciiu
     FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e: emergencia_id, n: nit });
  if (!r) return undefined;
  const division = (r.ciiu ?? "").replace(/\D/g, "").slice(0, 2);
  const [mapa, hist, patrimonio, historial] = await Promise.all([
    filas<{ division: string; rubro: string }>(c, `SELECT division, rubro FROM ciiu_rubro FINAL`, {}),
    filas<{ m: string }>(c, `SELECT toString(argMax(mayor_previo, version)) AS m FROM proveedor_historial WHERE nit = {n:String}`, { n: nit }),
    alAsignar ? leerPatrimonio(c, nit) : undefined,
    alAsignar ? leerHistorial(c, nit, reglas) : undefined,
  ]);
  const p: Proveedor = { ...r, score: Number(r.score), rubros_ciiu: mapa.filter((x) => x.division === division).map((x) => x.rubro),
    rubros_mapeados: [...new Set(mapa.map((x) => x.rubro))], mayor_previo: hist.length && hist[0].m !== "" ? Number(hist[0].m) : null };
  return alAsignar ? { ...p, patrimonio, historial } : p;
}

// D1 entre emergencias: la misma factura electrónica (CUFE) no se cobra dos veces aunque sea en otra emergencia.
async function cufeEnOtra(c: ClickHouseClient, emergencia_id: string, cufe: string) {
  const [r] = await filas<{ emergencia_id: string; factura_id: string; numero: string }>(c,
    `SELECT emergencia_id, factura_id, JSONExtractString(detalle, 'numero') AS numero FROM eventos_libro
     WHERE tipo = 'FACTURA' AND emergencia_id != {e:String}
       AND replaceRegexpAll(upperUTF8(trimBoth(JSONExtractString(detalle, 'cufe'))), '[[:space:]]+', '') = {c:String}
     ORDER BY ts LIMIT 1`, { e: emergencia_id, c: cufe.trim().toUpperCase().replace(/\s+/g, "") });
  return r;
}

// Historial para S10 (PARAMETROS §5, ADR 0026): contratos del proveedor en v_score_contrato (última corrida de la
// auditoría). Cruce por NIT tal cual, sin dígito de verificación o con él (SECOP trae los dos), y por el hash PN- que
// la ingesta guarda para la persona natural (mismo cálculo que db/ingesta_secop.sh: SHA-256 del documento, 16 hex). La
// cédula usada como NIT (persona natural efectiva, ADR 0024) cruza por el documento; el texto nunca la muestra.
// La misma definición está en db/queries/45_gate_historial.sql. Falla cerrado: si la consulta falla, la asignación
// falla (no se asigna sin mirar el historial).
// `reglas`: las de gate_historial_reglas_firma (ADR 0033). Un contrato con una de ellas entra en `marcados` aunque su
// nivel sea menor que MEDIO, para que S10 lo vea.
export async function leerHistorial(c: ClickHouseClient, nit: string, reglas: string[] = []): Promise<Historial> {
  const [contratos, cortes] = await Promise.all([
    filas<{ id_contrato: string; nivel: string; score: number; reglas: string[]; periodo: string; valor: string; pn: number; pn_hash: number; corrida_id: string }>(c,
      `WITH {n:String} AS n, if(match(n, '^[89][0-9]{9}$'), substring(n, 1, 9), n) AS n9
       SELECT id_contrato, nivel, toUInt32(score) AS score, reglas, periodo, toInt64(valor) AS valor, persona_natural_efectiva AS pn,
              startsWith(proveedor_id, 'PN-') AS pn_hash, corrida_id
       FROM v_score_contrato
       WHERE proveedor_id IN (n, n9, concat('PN-', substring(hex(SHA256(n)), 1, 16)), concat('PN-', substring(hex(SHA256(n9)), 1, 16)))
          OR (match(proveedor_id, '^[89][0-9]{9}$') AND substring(proveedor_id, 1, 9) = n9)`, { n: nit }),
    filas<{ clave: string; v: number }>(c,
      `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))
       WHERE clave IN ('aud_nivel_medio_min', 'aud_nivel_alto_min', 'aud_nivel_critico_min')`, {}),
  ]);
  const corte = (k: string) => cortes.find((x) => x.clave === k)?.v;
  const marcados: ContratoHistorial[] = contratos.filter((x) => rangoNivel(x.nivel) >= rangoNivel("MEDIO") || x.reglas.some((r) => reglas.includes(r)))
    .map((x) => ({ id_contrato: x.id_contrato, nivel: x.nivel as (typeof NIVELES_AUDITORIA)[number], score: Number(x.score), reglas: x.reglas,
      periodo: x.periodo, valor: Number(x.valor) }));
  return {
    contratos: contratos.length, marcados, corrida_id: contratos[0]?.corrida_id ?? "",
    persona_natural: contratos.some((x) => Number(x.pn) === 1 || Number(x.pn_hash) === 1),
    cortes: { MEDIO: corte("aud_nivel_medio_min"), ALTO: corte("aud_nivel_alto_min"), CRITICO: corte("aud_nivel_critico_min") },
  };
}

// Patrimonio para S9: la última respuesta 200 de RUES en croma_cache para el NIT (sin dígito de verificación, como lo
// pide Croma). Sin TTL: el balance es anual y el detalle dice la renovación y el as_of. No llama a Croma: si no hay
// respuesta guardada, S9 queda «sin dato» (validar el proveedor en /proveedores la trae).
async function leerPatrimonio(c: ClickHouseClient, nit: string) {
  const doc = /^[89]\d{9}$/.test(nit) ? nit.slice(0, 9) : nit;
  const r = await filas<{ response_json: string; as_of: string }>(c,
    `SELECT response_json, toString(as_of) AS as_of FROM croma_cache
     WHERE endpoint = {en:String} AND status_code = 200 AND JSONExtractString(request_json, 'document_number') = {d:String}
     ORDER BY ts DESC LIMIT 1`, { en: RUES, d: doc });
  if (!r[0]) return null;
  try { return patrimonioDeRues(JSON.parse(r[0].response_json) as Rues, r[0].as_of); } catch { return null; }
}

// reenvio_de: id del RECHAZO por falta de firma que este pedido firmado reenvía (lo manda la UI desde el modal).
// registrar() lo verifica contra el libro antes de escribirlo en el `detalle` del evento: no se confía en el cliente.
export type Pedido = Solicitud & { emergencia_id: string; proveedor_nit?: string; reenvio_de?: string };

const FUENTE_PRECIO: Record<string, string> = { TVEC: "la Tienda Virtual del Estado", CCE_AMP_2026: "los acuerdos marco de Colombia Compra" };

// Precio techo vigente hoy por ítem (PARAMETROS §4 referencia 3). Ítem fuera del catálogo activo: en_catalogo false
// (la compuerta rechaza la factura, CATALOGO). Sin techo vigente: null (SIN_REFERENCIA, retiene el pago).
async function conTecho(c: ClickHouseClient, lineas: Linea[]): Promise<Linea[]> {
  const cat = await filas<{ codigo: string; nombre: string; techo: string | null; responsable: string; vigente: number }>(c,
    `SELECT codigo, nombre, precio_techo AS techo, techo_responsable AS responsable,
            (isNull(techo_vigente_desde) OR techo_vigente_desde <= today()) AND (isNull(techo_vigente_hasta) OR techo_vigente_hasta >= today()) AS vigente
     FROM catalogo_items FINAL WHERE codigo IN {items:Array(String)} AND activo = 1`, { items: [...new Set(lineas.map((l) => l.item))] });
  const m = new Map(cat.map((r) => [r.codigo, r]));
  // Referencia 2 (PARAMETROS §4): mediana de precios públicos del ítem en ventana_referencia_meses, con al menos
  // n_min_mediana_local observaciones. Solo alerta (SOBREPRECIO_MERCADO).
  const mer = await filas<{ item: string; mediana: string; n: string; fuentes: string[] }>(c,
    `WITH (SELECT toFloat64(argMax(valor_num, version)) FROM parametros WHERE emergencia_id = '*' AND clave = 'ventana_referencia_meses') AS meses,
          (SELECT toFloat64(argMax(valor_num, version)) FROM parametros WHERE emergencia_id = '*' AND clave = 'n_min_mediana_local') AS n_min
     SELECT item_catalogo AS item, toString(round(quantileExact(0.5)(precio_unitario))) AS mediana, toString(count()) AS n, groupUniqArray(fuente) AS fuentes
     FROM precios_referencia WHERE item_catalogo IN {items:Array(String)} AND precio_unitario > 0 AND fecha >= today() - toIntervalMonth(toUInt32(meses))
     GROUP BY item_catalogo HAVING count() >= n_min`, { items: [...new Set(lineas.map((l) => l.item))] });
  const mm = new Map(mer.map((r) => [r.item, { mediana: Number(r.mediana), n: Number(r.n), fuente: r.fuentes.map((f) => FUENTE_PRECIO[f] ?? f).join(" y ") }]));
  return lineas.map((l) => {
    const r = m.get(l.item);
    return { ...l, en_catalogo: !!r, nombre: r?.nombre ?? l.item, techo: r?.vigente && r.techo != null ? Number(r.techo) : null,
      techo_fuente: r?.techo != null ? `techo del catálogo (${r.responsable || "sin responsable"})` : "SIN_REFERENCIA", mercado: mm.get(l.item) ?? null };
  });
}

// Las líneas de RECIBIDO y PAGO salen de factura_items, nunca del formulario.
async function lineasDe(c: ClickHouseClient, emergencia_id: string, factura_id: string): Promise<Linea[]> {
  const r = await filas<{ linea: number; item: string; cantidad: number; precio: string }>(c,
    `SELECT linea, item_catalogo AS item, toFloat64(cantidad) AS cantidad, precio_unitario AS precio FROM factura_items
     WHERE emergencia_id = {e:String} AND factura_id = {f:String} ORDER BY linea LIMIT 1 BY linea`, { e: emergencia_id, f: factura_id });
  return conTecho(c, r.map((x) => ({ linea: Number(x.linea), item: x.item, cantidad: Number(x.cantidad), precio_unitario: Number(x.precio) })));
}

// Alertas BLOQUEA de una entidad, última versión de cada una (cualquier estado: RESUELTA libera, DESCARTADA no).
async function alertasDe(c: ClickHouseClient, emergencia_id: string, filtro: string, params: Record<string, string>): Promise<AlertaGuardada[]> {
  const r = await filas<AlertaGuardada & { valor: string; umbral: string }>(c,
    `SELECT id, regla, toString(nivel) AS nivel, toString(estado) AS estado, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia
     FROM alertas FINAL WHERE emergencia_id = {e:String} AND ${filtro} ORDER BY ts, id`, { e: emergencia_id, ...params });
  return r.map((x) => ({ ...x, valor: Number(x.valor), umbral: Number(x.umbral) }));
}

// Completa la solicitud con lo que el servidor sabe y el cliente no decide: proveedor (también al pagar, releído hoy),
// techo, líneas, alertas de la factura y la alerta a resolver.
async function completar(c: ClickHouseClient, pedido: Pedido, estado: Estado): Promise<Solicitud> {
  const e = pedido.emergencia_id;
  if (pedido.tipo === "ASIGNACION" && pedido.proveedor_nit) return { ...pedido, proveedor: await leerProveedor(c, e, pedido.proveedor_nit, true, reglasFirma(estado.prm.gate_historial_reglas_firma)) };
  if (pedido.tipo === "FACTURA") {
    const [lineas, otra] = await Promise.all([conTecho(c, pedido.lineas), pedido.cufe ? cufeEnOtra(c, e, pedido.cufe) : undefined]);
    return { ...pedido, lineas, cufe_en_otra: otra };
  }
  if (pedido.tipo === "RECIBIDO") return { ...pedido, lineas: await lineasDe(c, e, pedido.factura_id) };
  if (pedido.tipo === "PAGO") {
    const nit = estado.facturas[pedido.factura_id]?.nit;
    const [alertas, lineas, proveedor] = await Promise.all([
      alertasDe(c, e, "entidad_tipo = 'FACTURA' AND entidad_id = {f:String} AND nivel = 'BLOQUEA'", { f: pedido.factura_id }),
      lineasDe(c, e, pedido.factura_id),
      nit ? leerProveedor(c, e, nit) : undefined,
    ]);
    return { ...pedido, lineas, alertas, proveedor };
  }
  if (pedido.tipo === "RESOLVER_ALERTA")
    return { ...pedido, alerta: (await alertasDe(c, e, "id = {id:String}", { id: pedido.alerta_id }))[0] };
  return pedido;
}

// Soporte que se guarda ANTES de decidir (como en la semilla): la cabecera y líneas de toda factura cargada, y la
// constancia de recibido. La decisión vive en el libro; un soporte rechazado queda visible como tal (v_facturas_estado).
async function guardarSoporte(c: ClickHouseClient, pedido: Pedido, ts: string) {
  const ajustes = { insert_deduplication_token: `soporte:${pedido.id}` };
  if (pedido.tipo === "FACTURA") {
    const total = pedido.lineas.reduce((a, l) => a + Math.round(l.cantidad * l.precio_unitario), 0);
    await c.insert({ table: "facturas", format: "JSONEachRow", clickhouse_settings: ajustes, values: [{
      id: pedido.factura_id, emergencia_id: pedido.emergencia_id, asignacion_id: pedido.asignacion_id, nit: pedido.nit, numero_factura: pedido.numero,
      cufe: pedido.cufe, sha256: pedido.sha256 ?? "", fecha_emision: pedido.fecha_emision, total, usuario: pedido.usuario, ts, ia_confianza: {},
    }] });
    await c.insert({ table: "factura_items", format: "JSONEachRow", clickhouse_settings: ajustes, values: pedido.lineas.map((l) => ({
      emergencia_id: pedido.emergencia_id, item_catalogo: l.item, factura_id: pedido.factura_id, linea: l.linea, nit: pedido.nit,
      cantidad: l.cantidad, precio_unitario: l.precio_unitario, subtotal: Math.round(l.cantidad * l.precio_unitario), fecha: pedido.fecha_emision,
    })) });
  }
  if (pedido.tipo === "RECIBIDO")
    await c.insert({ table: "recibidos", format: "JSONEachRow", clickhouse_settings: ajustes, values: [{
      id: pedido.id, emergencia_id: pedido.emergencia_id, factura_id: pedido.factura_id, recibido_por_pii_id: pedido.usuario, ts,
      lugar: pedido.lugar, municipio_dane: pedido.municipio_dane ?? "", evidencia_url: pedido.evidencia,
      cantidades: Object.fromEntries(Object.entries(pedido.cantidades ?? {}).filter(([, v]) => Number.isFinite(v) && v >= 0)),
    }] });
}

async function guardarAlertas(c: ClickHouseClient, emergencia_id: string, id: string, alertas: Alerta[] = [], ts: string) {
  if (!alertas.length) return;
  await c.insert({ table: "alertas", format: "JSONEachRow", clickhouse_settings: { insert_deduplication_token: `alertas:${id}` },
    // Una alerta con id es una versión nueva de una existente (resolución): mismo id, version mayor (ReplacingMergeTree).
    values: alertas.map((a, i) => ({ ...a, id: a.id ?? `${id}:${a.regla}:${i}`, emergencia_id, evidencia: a.evidencia ?? "",
      estado: a.estado ?? "ABIERTA", resuelta_por: a.resuelta_por ?? "", version: Date.now(), ts })) });
}

// S9 (y lo que venga evaluado al asignar) a proveedor_senales, append-only, con evaluacion_id = id del pedido: queda
// aunque la asignación se rechace por falta de firma. No es una evaluación del proveedor: 13_integridad_libro la lee
// aparte (I5) y no la mezcla con el score de validación.
// S10 va en el mismo INSERT, con fuente SECOP y 0 puntos; su `detalle` no lleva NIT ni nombre (ADR 0024).
async function guardarSenales(c: ClickHouseClient, emergencia_id: string, id: string, senales: SenalCapacidad[] = [], ts: string, s10?: SenalHistorial) {
  const values = [
    ...senales.map((x) => ({ emergencia_id, nit: x.nit, evaluacion_id: id, codigo: x.codigo, disparada: x.disparada ? 1 : 0, puntos: x.puntos,
      valor: x.valor, umbral: x.umbral_txt, fuente: x.evaluada ? "RUES" : "SIN_DATO", croma_endpoint: x.evaluada ? RUES : "",
      as_of: x.as_of, fuente_simulada: 0, detalle: x.detalle, ts })),
    ...(s10 ? [{ emergencia_id, nit: s10.nit, evaluacion_id: id, codigo: s10.codigo, disparada: s10.disparada ? 1 : 0, puntos: 0,
      valor: s10.valor, umbral: s10.umbral_txt, fuente: s10.evaluada ? "SECOP" : "SIN_DATO", croma_endpoint: "",
      as_of: null, fuente_simulada: 0, detalle: s10.detalle, ts }] : []),
  ];
  if (!values.length) return;
  await c.insert({ table: "proveedor_senales", format: "JSONEachRow", clickhouse_settings: { insert_deduplication_token: `senales:${id}` }, values });
}

const ahora = () => new Date().toISOString().replace("T", " ").replace("Z", "");

// Evalúa y registra un pedido. Una sola operación = un solo INSERT (atómico en ClickHouse) con token = id del pedido:
// un reintento no duplica ni la operación ni el cuadre. Los rechazos también quedan en el libro.
// Si el turno no llega (otra instancia lo tuvo más de compuerta_espera_max_ms) o vence antes de escribir, el pedido no
// se evaluó: queda un RECHAZO TURNO con otro id (`<id>:turno:<n>`) y el mismo pedido se puede reenviar.
export async function registrar(pedido: Pedido, c: ClickHouseClient = cliente()): Promise<Decision & { repetido?: boolean }> {
  try {
    return await enCola(pedido.emergencia_id, (turno) => registrarEnTurno(pedido, c, turno), c);
  } catch (err) {
    if (!(err instanceof SinTurno || err instanceof TurnoVencido)) throw err;
    return registrarRechazo({ ...pedido, id: `${pedido.id}:turno:${Date.now()}` }, "TURNO", err.message, c);
  }
}

async function registrarEnTurno(pedido: Pedido, c: ClickHouseClient, turno: Turno): Promise<Decision & { repetido?: boolean }> {
  // Una sola lectura para el id propio (idempotencia), su reverso por concurrencia y el RECHAZO que este pedido
  // reenvía firmado, si lo hay.
  const rev = `${pedido.id}:concurrencia`;
  const previos = await filas<{ id: string; tipo: string; regla: string; motivo: string; usuario: string; tipo_intentado: string }>(c,
    `SELECT id, toString(tipo) AS tipo, regla, motivo, usuario, tipo_intentado FROM eventos_libro
     WHERE emergencia_id = {e:String} AND id IN ({id:String}, {rev:String}, {ref:String})`,
    { e: pedido.emergencia_id, id: pedido.id, rev, ref: pedido.reenvio_de ?? pedido.id });
  const revertido = previos.find((x) => x.id === rev);
  if (revertido) return { aceptado: false, regla: revertido.regla, motivo: revertido.motivo, eventos: [], repetido: true };
  const previo = previos.filter((x) => x.id === pedido.id);
  if (previo.length) { // fuera de la ventana de deduplicación también: se consulta el id antes de reenviar (SCHEMA.md)
    // Una ASIGNACION repetida se vuelve a chequear: si la instancia que la escribió cayó antes de releer, el reverso
    // por concurrencia lo hace el reintento.
    if (previo[0].tipo === "ASIGNACION" && pedido.tipo === "ASIGNACION") {
      const r = await revertirSiExcede(c, pedido.emergencia_id, { id: pedido.id, tipo: "ASIGNACION", rubro: pedido.rubro, monto: pedido.monto,
        usuario: pedido.usuario, motivo: pedido.motivo, proveedor_nit: pedido.proveedor_nit, actor_id: pedido.actor_id, aprobaciones: pedido.aprobaciones });
      if (r) return { ...r, repetido: true };
    }
    return { aceptado: previo[0].tipo !== "RECHAZO", regla: previo[0].regla, motivo: previo[0].motivo, eventos: [], repetido: true };
  }
  // La referencia solo se escribe si apunta a un RECHAZO del mismo usuario por la misma operación.
  const ref = previos.find((x) => x.id === pedido.reenvio_de && x.id !== pedido.id && x.tipo === "RECHAZO"
    && x.usuario === pedido.usuario && x.tipo_intentado === pedido.tipo);

  const ts = ahora();
  await guardarSoporte(c, pedido, ts);
  const estado = await leerEstado(c, pedido.emergencia_id);
  const d = evaluar(estado, await completar(c, pedido, estado));
  if (ref) d.eventos = d.eventos.map((v) => (v.id === pedido.id ? conReenvio(v, ref) : v));
  turno.exigir(); // valla: con el turno vencido no se escribe el libro (otra instancia ya puede tenerlo)
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: d.eventos.map((v) => ({ ...v, emergencia_id: pedido.emergencia_id, ts, pesos: v.pesos ?? {}, aprobaciones: v.aprobaciones ?? [] })),
    clickhouse_settings: { insert_deduplication_token: pedido.id },
  });
  await guardarAlertas(c, pedido.emergencia_id, pedido.id, d.alertas, ts);
  await guardarSenales(c, pedido.emergencia_id, pedido.id, d.senales, ts, d.historial);
  const asignada = d.aceptado ? d.eventos.find((v) => v.id === pedido.id && v.tipo === "ASIGNACION") : undefined;
  return (asignada && (await revertirSiExcede(c, pedido.emergencia_id, asignada))) || d;
}

// Defensa en profundidad (ADR 0031): relee el estado con lectura fuerte y, si el rubro de la asignación quedó por
// encima del tope, escribe el reverso (LIBERACION + RECHAZO CONCURRENCIA). La decisión es de reversoPorConcurrencia().
async function revertirSiExcede(c: ClickHouseClient, emergencia_id: string, v: Evento): Promise<Decision | null> {
  const r = reversoPorConcurrencia(await leerEstado(c, emergencia_id), v);
  if (!r) return null;
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: r.eventos.map((x) => ({ ...x, emergencia_id, ts: ahora(), pesos: {}, aprobaciones: x.aprobaciones ?? [] })),
    clickhouse_settings: { insert_deduplication_token: `${v.id}:concurrencia` },
  });
  console.warn("compuerta: reverso por concurrencia", emergencia_id, v.id, r.motivo);
  return r;
}

// El evento principal de un reenvío firmado lleva en `detalle` el RECHAZO que reenvía (y su regla), sin tocar lo que
// ya traía: REPROGRAMACION guarda ahí pesos_base y RESOLUCION la alerta. eventos_libro no tiene columna de referencia.
function conReenvio(v: Evento, ref: { id: string; regla: string }): Evento {
  let d: Record<string, unknown> = {};
  if (v.detalle) {
    try {
      const x: unknown = JSON.parse(v.detalle);
      d = x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : { previo: x };
    } catch { d = { previo: v.detalle }; }
  }
  return { ...v, detalle: JSON.stringify({ ...d, reenvio_de: ref.id, reenvio_regla: ref.regla }) };
}

// Pedido sin aprobador (regla 5 de AGENTS.md): si la compuerta va a exigir otra firma (FIRMAS, D5, S9, S10), el intento
// se registra YA como RECHAZO, con la regla, el motivo y los números, sus alertas y, al asignar, las señales S9/S10 en
// proveedor_senales. Recién entonces la UI abre el modal; si el coordinador cancela, el rechazo ya está en el libro. El
// reenvío firmado es otro pedido (otro id) con reenvio_de = el id de este. Devuelve null si no hace falta firma: el
// llamador registra como siempre. simular() evita escribir un RECHAZO por cada pedido normal; la decisión que cuenta
// es la de registrar(), que vuelve a evaluar dentro de la cola (si el estado cambió en medio, devuelve lo que decidió).
export async function rechazoPorFirma(pedido: Pedido, c: ClickHouseClient = cliente()): Promise<(Decision & { repetido?: boolean }) | null> {
  const s = await simular(pedido, c);
  if (s.aceptado || !pideFirma(s.regla)) return null;
  return registrar(pedido, c);
}

// Id del próximo intento de una operación: el mismo mientras no haya rechazos (un reintento no duplica), y uno nuevo por
// cada rechazo, para que la compuerta vuelva a evaluar cuando cambia la causa (p. ej. el proveedor queda validado).
export async function idIntento(e: string, base: string, c: ClickHouseClient = cliente()): Promise<string> {
  const [r] = await filas<{ n: string }>(c,
    `SELECT count() AS n FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND (id = {b:String} OR startsWith(id, {p:String}))`,
    { e, b: base, p: `${base}:` });
  const n = Number(r?.n ?? 0);
  return n ? `${base}:${n + 1}` : base;
}

// Evalúa sin registrar, fuera de la cola: solo sirve para que la UI sepa si debe pedir la segunda firma antes de
// enviar. La decisión que cuenta es la de registrar(), que vuelve a leer el estado dentro de la cola.
export async function simular(pedido: Pedido, c: ClickHouseClient = cliente()): Promise<Decision> {
  const estado = await leerEstado(c, pedido.emergencia_id);
  return evaluar(estado, await completar(c, pedido, estado));
}

// RECHAZO de una acción que no es un evento del libro (p. ej. cambiar un parámetro) por rol o separación de funciones.
// Monto 0 y rubro GLOBAL: no toca el cuadre; tipo_intentado = la acción, para la línea de tiempo de auditoría.
export async function registrarRechazoAccion(
  r: { emergencia_id: string; usuario: string; accion: string; regla: string; motivo: string }, c: ClickHouseClient = cliente(),
): Promise<void> {
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: [{ id: crypto.randomUUID(), emergencia_id: r.emergencia_id, tipo: "RECHAZO", rubro: "GLOBAL", monto: 0, ts: ahora(),
      usuario: r.usuario, motivo: r.motivo, regla: r.regla, tipo_intentado: r.accion, pesos: {}, aprobaciones: [] }],
  });
}

// Rechazo que no decide la compuerta (rol o separación de funciones, regla R1) pero que igual queda en el libro.
// No mueve cupo, así que no pasa por la cola; el token de deduplicación es su id.
export async function registrarRechazo(pedido: Pedido, regla: string, motivo: string, c: ClickHouseClient = cliente()): Promise<Decision> {
  const v: Evento = {
    id: pedido.id, tipo: "RECHAZO", rubro: rubroDe(pedido), monto: montoDe(pedido),
    usuario: pedido.usuario, motivo, regla, tipo_intentado: pedido.tipo, actor_id: pedido.actor_id,
    proveedor_nit: pedido.tipo === "ASIGNACION" ? pedido.proveedor_nit : pedido.tipo === "FACTURA" ? pedido.nit : undefined,
    asignacion_id: pedido.tipo === "LIBERACION" || pedido.tipo === "FACTURA" ? pedido.asignacion_id : undefined,
    factura_id: "factura_id" in pedido ? pedido.factura_id : undefined,
  };
  await c.insert({
    table: "eventos_libro",
    format: "JSONEachRow",
    values: [{ ...v, emergencia_id: pedido.emergencia_id, ts: ahora(), pesos: {}, aprobaciones: "aprobaciones" in pedido ? pedido.aprobaciones ?? [] : [] }],
    clickhouse_settings: { insert_deduplication_token: pedido.id },
  });
  return { aceptado: false, regla, motivo, eventos: [v] };
}
