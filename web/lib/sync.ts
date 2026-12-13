// Sincronización periódica con las fuentes (PARAMETROS §25, ADR 0037). Solo servidor. Por emergencia:
//   1. lee SECOP II, SECOP I y la Tienda Virtual del Estado (datos abiertos) desde el último corte y los guarda en
//      contratos_observados; además recruza lo ya guardado de las mismas entidades y lo que esta emergencia ya vio (así
//      una fuente caída no deja la corrida vacía);
//   2. evalúa solo los contratos nuevos o que cambiaron (huella: valor, facturado, pagado, estado);
//   3. cruza con el libro (conciliar) y suma valor atípico, antecedentes del proveedor y facturas sin validar;
//   4. guarda una fila por hallazgo más la fila CORRIDA, abre una alerta por hallazgo (id estable: no duplica) y deja en
//      revisión al proveedor de un contrato no registrado.
// Nunca escribe en el libro. Publica además las huellas diarias que falten.
import { q } from "./ch.ts";
import {
  antecedentes, conciliar, facturadoSinSoporte, facturasPendientes, huella, resumen, valorAtipico,
  type Antecedente, type ContratoSecop, type Cruce,
} from "./sincronizacion.ts";
import { leerFuentes, municipios, palabrasClave, type FilaContrato, type Lectura } from "./secop/fuentes.ts";
import { concepto, rubroDe } from "./secop/clasificar.ts";
import { NIT_SECOP, aCH, alerta, cadenaLibro, cuadre, insertar, prm, VISIBLES } from "./paneles.ts";

// Configuración de la app (PARAMETROS §25, no es fila de `parametros`): cada cuánto corre el programador.
export const SYNC_INTERVALO_HORAS = 6;

const PRM = ["sync_tolerancia_valor", "sync_valor_atipico_factor", "sync_factura_dias", "sync_validaciones_max", "sync_solape_horas",
  "n_min_mediana_local", "ventana_referencia_meses"] as const;

const hash8 = (x: string) => { let h = 0; for (const ch of x) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0; return (h >>> 0).toString(16).padStart(8, "0"); };

export async function sincronizar(e: string, usuario: string, origen: "CRON" | "MANUAL", memo?: Map<string, Promise<Record<string, unknown>[]>>) {
  const corrida_id = crypto.randomUUID();
  const p = await prm(e, PRM);
  const [[emer], [corte], publicos, entidadesUsuarios, codigos] = await Promise.all([
    q<{ nombre: string; declaratoria: string }>(`SELECT nombre, toString(declaratoria_ts) AS declaratoria FROM emergencias FINAL WHERE id = {e:String}`, { e }),
    q<{ t: string }>(`SELECT toString(max(ts)) AS t FROM sincronizaciones WHERE emergencia_id = {e:String} AND resultado = 'CORRIDA'`, { e }),
    q<{ nit: string }>(`SELECT DISTINCT nit FROM actores FINAL WHERE emergencia_id = {e:String} AND tipo = 'PUBLICO' AND nit != ''`, { e }),
    q<{ nit: string }>(`SELECT DISTINCT nit FROM usuarios_entidad_vigente WHERE match(nit, '^[0-9]{6,15}$')`),
    q<{ c: string }>(`SELECT DISTINCT c FROM (
        SELECT municipio_dane AS c FROM proyectos FINAL WHERE emergencia_id = {e:String}
        UNION ALL SELECT municipio_dane FROM solicitudes_vigentes WHERE emergencia_id = {e:String}
        UNION ALL SELECT municipio_dane FROM necesidades FINAL WHERE emergencia_id = {e:String}) WHERE c != ''`, { e }),
  ]);
  if (!emer) throw new Error(`no existe la emergencia ${e}`);
  const entidades = [...new Set([...publicos.map((x) => x.nit), ...Object.values(NIT_SECOP), ...entidadesUsuarios.map((x) => x.nit)])];
  const muni = await municipios(codigos.map((x) => x.c));
  const primera = !corte?.t || corte.t.startsWith("1970");
  const desde_cambio = primera ? emer.declaratoria : aCH(new Date(Date.parse(`${corte.t.replace(" ", "T")}Z`) - p.sync_solape_horas * 3_600_000));

  // 1. Fuentes
  const lectura: Lectura = await leerFuentes({ entidades, municipios: muni, palabras: palabrasClave(emer.nombre), desde_firma: emer.declaratoria, desde_cambio }, memo);
  if (lectura.filas.length) await insertar("contratos_observados", lectura.filas.map((x) => ({ ...x, ingestado_ts: aCH() })));
  const leidos = new Map<string, FilaContrato>(lectura.filas.map((x) => [x.id_contrato, x]));
  const guardados = (await q<FilaContrato & { firma: string }>(`SELECT id_contrato, nit_entidad, entidad, proveedor_id, proveedor, valor, valor_facturado,
      valor_pagado, unspsc, objeto, toString(fecha_firma) AS firma, estado_contrato, url, fuente FROM contratos_observados FINAL
    WHERE (nit_entidad IN {n:Array(String)} AND fecha_firma >= {d:DateTime64(3, 'UTC')})
       OR id_contrato IN (SELECT id_contrato FROM sincronizaciones WHERE emergencia_id = {e:String} AND resultado != 'FACTURA_PENDIENTE')`,
    { n: entidades, d: emer.declaratoria, e }))
    .map((x) => ({ ...x, fecha_firma: x.firma }));
  for (const g of guardados) if (!leidos.has(g.id_contrato)) leidos.set(g.id_contrato, g);

  // 2. Solo lo nuevo o lo que cambió desde la última evaluación en esta emergencia
  const [rubroPorClase, previas, asign, rubros] = await Promise.all([
    q<{ clase: string; rubro: string }>(`SELECT substring(unspsc, 1, 6) AS clase, any(rubro) AS rubro FROM (
        SELECT unspsc, rubro FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND unspsc != ''
        UNION ALL SELECT unspsc, rubro FROM convocatorias_vigentes WHERE emergencia_id = {e:String} AND unspsc != '') GROUP BY clase`, { e }),
    q<{ id: string; h: string }>(`SELECT id_contrato AS id, argMax(huella, ts) AS h FROM sincronizaciones
       WHERE emergencia_id = {e:String} AND resultado NOT IN ('CORRIDA', 'FACTURA_PENDIENTE') AND huella != '' GROUP BY id_contrato`, { e }),
    q<{ id: string; id_secop: string; proveedor_nit: string; rubro: string; neto: string; facturado: string }>(
      `SELECT asignacion_id AS id, anyIf(id_secop, tipo = 'ASIGNACION') AS id_secop, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS proveedor_nit,
              anyIf(rubro, tipo = 'ASIGNACION') AS rubro, sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS neto,
              sumIf(monto, tipo = 'FACTURA') AS facturado
       FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != '' AND tipo IN ('ASIGNACION', 'LIBERACION', 'FACTURA')
       GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0`, { e }),
    cuadre(e),
  ]);
  const clase = new Map(rubroPorClase.map((x) => [x.clase, x.rubro]));
  const yaVisto = new Map(previas.map((x) => [x.id, x.h]));
  const fichas = rubros.map((r) => ({ codigo: r.rubro, nombre: r.nombre }));
  // Rubro: el que esta emergencia ya usa para esa clase UNSPSC; si no, el clasificador (UNSPSC u objeto).
  const clasificar = (unspsc: string, objeto: string) => {
    const propio = clase.get(unspsc.slice(0, 6));
    if (propio) return { rubro: propio, por: `clase UNSPSC ${unspsc.slice(0, 6)} usada en esta emergencia` };
    const k = concepto(unspsc, objeto);
    if (!k) return { rubro: "OTRO", por: "" };
    const r = rubroDe(k.concepto, fichas);
    return r ? { rubro: r, por: k.por } : { rubro: "OTRO", por: `${k.por} indica ${k.concepto.toLowerCase()} y la emergencia no tiene ese rubro` };
  };
  const contratos: ContratoSecop[] = [...leidos.values()].map((c) => ({ ...clasificar(c.unspsc, c.objeto), c })).map(({ rubro, por, c }) => ({
    id_contrato: c.id_contrato, nit_entidad: c.nit_entidad, proveedor_nit: c.proveedor_id, valor: Number(c.valor), unspsc: c.unspsc, objeto: c.objeto,
    fecha_firma: String(c.fecha_firma ?? ""), rubro_sugerido: rubro, rubro_por: por, entidad: c.entidad, proveedor: c.proveedor,
    estado: c.estado_contrato, valor_facturado: Number(c.valor_facturado), valor_pagado: Number(c.valor_pagado), url: c.url, fuente: c.fuente,
  })).filter((c) => yaVisto.get(c.id_contrato) !== huella(c));

  // 3. Cruces y hallazgos
  const cruces: Cruce[] = conciliar(contratos, asign.map((a) => ({ ...a, monto: Number(a.neto) })), {
    entidades: new Set([...entidades, ...[...leidos.values()].map((x) => x.nit_entidad)]), rubros: new Set(rubros.map((r) => r.rubro)),
    disponible: Object.fromEntries(rubros.map((r) => [r.rubro, Number(r.disponible)])), sync_tolerancia_valor: p.sync_tolerancia_valor,
  });
  const porId = new Map(contratos.map((c) => [c.id_contrato, c]));
  const facturado = new Map(asign.map((a) => [a.id, Number(a.facturado)]));
  const extra: Cruce[] = [];

  const clases = [...new Set(contratos.map((c) => c.unspsc.slice(0, 6)).filter((x) => x.length === 6))];
  const medianas = clases.length ? await q<{ clase: string; mediana: string; n: string }>(
    `SELECT substring(unspsc, 1, 6) AS clase, quantileExact(0.5)(valor) AS mediana, count() AS n FROM contratos_observados FINAL
     WHERE substring(unspsc, 1, 6) IN {c:Array(String)} AND valor > 0 AND fecha_firma >= now64(3) - toIntervalMonth({m:UInt32})
     GROUP BY clase`, { c: clases, m: p.ventana_referencia_meses }) : [];
  const ref = new Map(medianas.map((x) => [x.clase, { mediana: Number(x.mediana), n: Number(x.n) }]));

  for (const c of cruces) {
    const k = porId.get(c.id_contrato)!;
    const v = valorAtipico(k, ref.get(k.unspsc.slice(0, 6)), p);
    if (v) extra.push(v);
    if (c.asignacion_id) {
      const f = facturadoSinSoporte(k, c.asignacion_id, facturado.get(c.asignacion_id) ?? 0, p.sync_tolerancia_valor);
      if (f) extra.push(f);
    }
  }

  // Antecedentes: lo que la plataforma ya sabe del proveedor; si no sabe nada y el contrato tiene un hallazgo, lo valida
  // con Croma (máximo sync_validaciones_max por corrida: cuesta créditos).
  const nits = [...new Set(cruces.map((c) => c.proveedor_nit).filter((x) => x && !x.startsWith("PN-")))];
  const leerAntecedentes = async () => {
    if (!nits.length) return new Map<string, Antecedente>();
    const [prov, reg, sen] = await Promise.all([
      q<{ nit: string; estado: string; score: number }>(`SELECT nit, toString(argMax(estado, version)) AS estado, toUInt8(argMax(score, version)) AS score
        FROM proveedores WHERE nit IN {n:Array(String)} GROUP BY nit`, { n: nits }),
      q<{ nit: string; estado: string }>(`SELECT nit, toString(argMax(estado, version)) AS estado FROM empresas_registro FINAL WHERE nit IN {n:Array(String)} GROUP BY nit`, { n: nits }),
      q<{ nit: string; s: string[] }>(`SELECT entidad_id AS nit, groupUniqArray(concat(regla, ' · ', detalle)) AS s FROM alertas FINAL
        WHERE entidad_tipo = 'PROVEEDOR' AND entidad_id IN {n:Array(String)} AND match(regla, '^S[0-9]+$') AND estado = 'ABIERTA' GROUP BY entidad_id`, { n: nits }),
    ]);
    const m = new Map<string, Antecedente>();
    const r = new Map(reg.map((x) => [x.nit, x.estado])), s = new Map(sen.map((x) => [x.nit, x.s]));
    for (const x of prov) m.set(x.nit, { estado: x.estado, score: Number(x.score), senales: s.get(x.nit) ?? [], registro: r.get(x.nit) ?? "" });
    for (const [nit, estado] of r) if (!m.has(nit)) m.set(nit, { estado: "", score: null, senales: s.get(nit) ?? [], registro: estado });
    return m;
  };
  let ant = await leerAntecedentes();
  const conHallazgo = new Set([...cruces.filter((c) => c.resultado !== "OK"), ...extra].map((c) => c.proveedor_nit));
  const sinDatos = nits.filter((n) => !ant.has(n) && conHallazgo.has(n)).slice(0, Math.max(0, Math.floor(p.sync_validaciones_max)));
  const validados: string[] = [];
  if (sinDatos.length) {
    const { validarProveedor } = await import("./croma/proveedor.ts");
    for (const nit of sinDatos) if ((await validarProveedor(e, nit, usuario)).ok) validados.push(nit);
    if (validados.length) ant = await leerAntecedentes();
  }
  for (const c of cruces) {
    const a = antecedentes(porId.get(c.id_contrato)!, ant.get(c.proveedor_nit));
    if (a) extra.push(a);
  }

  // Facturas del libro sin validar o sin recibido (no vienen de SECOP: se revisan en cada corrida).
  const facturas = await q<{ id: string; asignacion_id: string; nit: string; numero: string; total: string; estado: string; dias: string }>(
    `SELECT v.id AS id, v.asignacion_id AS asignacion_id, v.nit AS nit, v.numero_factura AS numero, v.total AS total, v.estado AS estado,
            dateDiff('day', f.ts, now64(3)) AS dias
     FROM v_facturas_estado AS v INNER JOIN (SELECT id, min(ts) AS ts FROM facturas WHERE emergencia_id = {e:String} GROUP BY id) AS f ON f.id = v.id
     WHERE v.emergencia_id = {e:String} AND v.estado IN ('CARGADA', 'PENDIENTE_SOPORTE')`, { e });
  extra.push(...facturasPendientes(facturas.map((f) => ({ ...f, total: Number(f.total), dias: Number(f.dias) })), p.sync_factura_dias));

  // 4. Registro, alertas y proveedor en revisión. Una factura pendiente ya alertada no se vuelve a registrar.
  const huellaDe = (c: Cruce) => (c.resultado === "FACTURA_PENDIENTE" ? "" : porId.get(c.id_contrato) ? huella(porId.get(c.id_contrato)!) : "");
  const idAlerta = (c: Cruce) => c.resultado === "FACTURA_PENDIENTE" ? `${e}:SYNC_FACTURA_PENDIENTE:${c.id_contrato}` : `${e}:SYNC_${c.resultado}:${c.id_contrato}:${hash8(huellaDe(c))}`;
  const candidatas = [...cruces, ...extra].filter((c) => c.resultado !== "OK").map(idAlerta);
  const existentes = candidatas.length ? new Set((await q<{ id: string }>(`SELECT id FROM alertas FINAL WHERE emergencia_id = {e:String} AND id IN {i:Array(String)}`,
    { e, i: candidatas })).map((x) => x.id)) : new Set<string>();
  const todos = [...cruces, ...extra].filter((c) => c.resultado !== "FACTURA_PENDIENTE" || !existentes.has(idAlerta(c)));
  const ts = aCH();
  const r = resumen(todos);
  const fuentesTxt = Object.fromEntries(Object.entries(lectura.fuentes).map(([k, v]) => [k, v.ok ? v.n : `error: ${v.error}`]));
  await insertar("sincronizaciones", [
    ...todos.map((c) => ({ corrida_id, emergencia_id: e, origen, resultado: c.resultado, id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit,
      asignacion_id: c.asignacion_id, rubro: c.rubro, detalle: c.detalle, huella: huellaDe(c), usuario, ts })),
    { corrida_id, emergencia_id: e, origen, resultado: "CORRIDA", usuario, ts, detalle: JSON.stringify({
      desde: desde_cambio, fuentes: fuentesTxt, leidos: lectura.filas.length, guardados: guardados.length, evaluados: contratos.length,
      municipios: muni, validados_croma: validados, ...r }) },
  ]);

  let alertas = 0;
  for (const c of todos.filter((x) => x.resultado !== "OK")) {
    const id = idAlerta(c);
    if (existentes.has(id)) continue;
    const k = porId.get(c.id_contrato);
    const tipo = c.resultado === "FACTURA_PENDIENTE" ? "FACTURA" : c.resultado === "NO_REGISTRADO" || c.resultado === "ANTECEDENTES" ? "PROVEEDOR" : "CONTRATO";
    await alerta(e, { id, regla: `SYNC_${c.resultado}`, nivel: "ALERTA", entidad_tipo: tipo,
      entidad_id: tipo === "PROVEEDOR" ? c.proveedor_nit : c.id_contrato, detalle: c.detalle, valor: c.valor, umbral: c.umbral, unidad: c.unidad,
      evidencia: { corrida_id, id_contrato: c.id_contrato, asignacion_id: c.asignacion_id, fuente: k?.fuente ?? "LIBRO", url: k?.url ?? "",
        entidad: k?.entidad ?? "", proveedor: k?.proveedor ?? "", valor_contrato: k?.valor ?? 0 } });
    alertas++;
  }
  // Alertas abiertas que esta corrida reemplaza: las de un contrato reevaluado (cambió en SECOP o se reclasificó) que no
  // salieron otra vez, y las de facturas que ya no están pendientes. Quedan RESUELTA por «sistema» con la corrida.
  const vigentes = todos.filter((x) => x.resultado !== "OK").map(idAlerta);
  const pendientes = facturas.map((f) => f.id);
  const viejas = await q<Record<string, unknown> & { id: string; detalle: string }>(
    `SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND startsWith(regla, 'SYNC_') AND estado = 'ABIERTA' AND id NOT IN {v:Array(String)}
       AND ((regla != 'SYNC_FACTURA_PENDIENTE' AND JSONExtractString(evidencia, 'id_contrato') IN {c:Array(String)})
         OR (regla = 'SYNC_FACTURA_PENDIENTE' AND JSONExtractString(evidencia, 'id_contrato') NOT IN {f:Array(String)}))`,
    { e, v: vigentes, c: contratos.map((c) => c.id_contrato), f: pendientes });
  if (viejas.length) await insertar("alertas", viejas.map((a) => ({ ...a, estado: "RESUELTA", resuelta_por: "sistema", version: Date.now(), ts,
    detalle: `${a.detalle} · Reemplazada por la corrida del ${ts.slice(0, 16)} UTC (${corrida_id.slice(0, 8)}): ${String(a.regla) === "SYNC_FACTURA_PENDIENTE"
      ? "la factura ya no está pendiente" : "el contrato cambió en SECOP o se reclasificó"}` })));
  for (const nit of new Set(cruces.filter((x) => x.resultado === "NO_REGISTRADO").map((x) => x.proveedor_nit))) {
    const [pr] = await q<Record<string, unknown>>(`SELECT * FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
    if (pr && pr.estado !== "NO_VALIDADO" && pr.estado !== "PENDIENTE") await insertar("proveedores", [{ ...pr, estado: "PENDIENTE", version: Date.now(), usuario, ts }]);
  }
  const huellas = await publicarHuellas(e, usuario);
  return { corrida_id, desde: desde_cambio, contratos: contratos.length, leidos: lectura.filas.length, fuentes: lectura.fuentes, resumen: r, alertas,
    reemplazadas: viejas.length, huellas };
}

// Publica la huella de cada día completo (anterior a hoy, UTC) que todavía no esté publicada.
export async function publicarHuellas(e: string, usuario: string): Promise<number> {
  const [{ huellas }, ya] = await Promise.all([cadenaLibro(e), q<{ dia: string }>(`SELECT DISTINCT toString(dia) AS dia FROM huellas_diarias WHERE emergencia_id = {e:String}`, { e })]);
  const hoy = new Date().toISOString().slice(0, 10), publicadas = new Set(ya.map((x) => x.dia));
  const nuevas = huellas.filter((h) => h.dia < hoy && !publicadas.has(h.dia));
  if (nuevas.length) await insertar("huellas_diarias", nuevas.map((h) => ({ emergencia_id: e, dia: h.dia, eventos: h.eventos, ultimo_id: h.ultimo_id, hash: h.hash, usuario })));
  return nuevas.length;
}

// Emergencias cuya última corrida tiene más de SYNC_INTERVALO_HORAS (o que nunca corrieron).
export async function vencidas(): Promise<string[]> {
  const r = await q<{ id: string }>(`SELECT e.id AS id FROM (SELECT id FROM emergencias FINAL WHERE id != 'observacion' AND ${VISIBLES}) AS e
    LEFT JOIN (SELECT emergencia_id, max(ts) AS t FROM sincronizaciones WHERE resultado = 'CORRIDA' GROUP BY emergencia_id) AS s ON s.emergencia_id = e.id
    WHERE s.t < now64(3) - toIntervalHour({h:UInt32}) ORDER BY s.t`, { h: SYNC_INTERVALO_HORAS });
  return r.map((x) => x.id);
}

// Una pasada del programador: corre las emergencias vencidas, una por una, compartiendo las lecturas idénticas.
export async function pasada(): Promise<{ emergencia_id: string; ok: boolean; motivo?: string }[]> {
  const memo = new Map<string, Promise<Record<string, unknown>[]>>();
  const out = [];
  for (const e of await vencidas()) {
    try {
      await sincronizar(e, "sistema", "CRON", memo);
      out.push({ emergencia_id: e, ok: true });
    } catch (err) {
      out.push({ emergencia_id: e, ok: false, motivo: err instanceof Error ? err.message : String(err) });
    }
  }
  return out;
}
