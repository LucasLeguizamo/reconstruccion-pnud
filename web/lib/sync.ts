// Corrida de sincronización con SECOP (PARAMETROS §20, ADR 0009). Solo servidor. Lee contratos observados nuevos de las
// entidades de la emergencia (NIT de sus actores públicos) desde el último corte, los cruza con el libro (conciliar(),
// pura) y guarda una fila por contrato más la fila CORRIDA. Un contrato no registrado deja al proveedor en revisión con
// una alerta. Publica además las huellas diarias que falten. Nunca escribe en el libro.
import { q } from "./ch.ts";
import { conciliar, resumen, type Cruce } from "./sincronizacion.ts";
import { aCH, alerta, cadenaLibro, cuadre, insertar, prm } from "./paneles.ts";

export async function sincronizar(e: string, usuario: string, origen: "CRON" | "MANUAL") {
  const corrida_id = crypto.randomUUID();
  const [corte] = await q<{ t: string }>(`SELECT toString(max(ts)) AS t FROM sincronizaciones WHERE emergencia_id = {e:String} AND resultado = 'CORRIDA'`, { e });
  const desde = corte?.t && !corte.t.startsWith("1970") ? corte.t : "1970-01-01 00:00:00";
  const [entidades, contratos, asign, rubros, p] = await Promise.all([
    q<{ nit: string }>(`SELECT DISTINCT nit FROM actores FINAL WHERE emergencia_id = {e:String} AND tipo = 'PUBLICO' AND nit != ''`, { e }),
    q<{ id_contrato: string; nit_entidad: string; proveedor_nit: string; valor: string; unspsc: string; objeto: string; fecha_firma: string; rubro_sugerido: string }>(
      `SELECT c.id_contrato AS id_contrato, c.nit_entidad AS nit_entidad, c.proveedor_id AS proveedor_nit, c.valor AS valor, c.unspsc AS unspsc, c.objeto AS objeto,
              toString(c.fecha_firma) AS fecha_firma, if(r.rubro = '', 'OTRO', toString(r.rubro)) AS rubro_sugerido
       FROM (SELECT * FROM contratos_observados FINAL WHERE ingestado_ts > {desde:DateTime64(3, 'UTC')}) AS c
       LEFT JOIN (
         -- Rubro sugerido por la clase UNSPSC (6 dígitos) según lo que esta emergencia ya compra o convoca.
         SELECT substring(unspsc, 1, 6) AS clase, any(rubro) AS rubro FROM (
           SELECT unspsc, rubro FROM solicitudes_vigentes WHERE emergencia_id = {e:String} AND unspsc != ''
           UNION ALL SELECT unspsc, rubro FROM convocatorias_vigentes WHERE emergencia_id = {e:String} AND unspsc != '')
         GROUP BY clase) AS r ON r.clase = substring(c.unspsc, 1, 6)`, { desde, e }),
    q<{ id: string; id_secop: string; proveedor_nit: string; rubro: string; monto: string }>(
      `SELECT asignacion_id AS id, anyIf(id_secop, tipo = 'ASIGNACION') AS id_secop, anyIf(proveedor_nit, tipo = 'ASIGNACION') AS proveedor_nit,
              anyIf(rubro, tipo = 'ASIGNACION') AS rubro, sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS monto
       FROM eventos_libro WHERE emergencia_id = {e:String} AND asignacion_id != '' AND tipo IN ('ASIGNACION', 'LIBERACION')
       GROUP BY asignacion_id HAVING countIf(tipo = 'ASIGNACION') > 0`, { e }),
    cuadre(e),
    prm(e, ["sync_tolerancia_valor"] as const),
  ]);
  const cruces: Cruce[] = conciliar(contratos.map((c) => ({ ...c, valor: Number(c.valor) })), asign.map((a) => ({ ...a, monto: Number(a.monto) })), {
    entidades: new Set(entidades.map((x) => x.nit)), rubros: new Set(rubros.map((r) => r.rubro)),
    disponible: Object.fromEntries(rubros.map((r) => [r.rubro, Number(r.disponible)])), sync_tolerancia_valor: p.sync_tolerancia_valor,
  });
  const ts = aCH();
  const r = resumen(cruces);
  await insertar("sincronizaciones", [
    ...cruces.map((c) => ({ corrida_id, emergencia_id: e, origen, resultado: c.resultado, id_contrato: c.id_contrato, proveedor_nit: c.proveedor_nit,
      asignacion_id: c.asignacion_id, rubro: c.rubro, detalle: c.detalle, usuario, ts })),
    { corrida_id, emergencia_id: e, origen, resultado: "CORRIDA", detalle: JSON.stringify({ desde, contratos: contratos.length, ...r }), usuario, ts },
  ]);
  for (const c of cruces.filter((x) => x.resultado !== "OK"))
    await alerta(e, { regla: `SYNC_${c.resultado}`, nivel: "ALERTA", entidad_tipo: c.resultado === "NO_REGISTRADO" ? "PROVEEDOR" : "CONTRATO",
      entidad_id: c.resultado === "NO_REGISTRADO" ? c.proveedor_nit : c.id_contrato, detalle: c.detalle, evidencia: { corrida_id, id_contrato: c.id_contrato } });
  // Proveedor de un contrato no registrado: queda en revisión (versión nueva PENDIENTE), nunca se borra nada.
  for (const nit of new Set(cruces.filter((x) => x.resultado === "NO_REGISTRADO").map((x) => x.proveedor_nit))) {
    const [pr] = await q<Record<string, unknown>>(`SELECT * FROM proveedores FINAL WHERE emergencia_id = {e:String} AND nit = {n:String}`, { e, n: nit });
    if (pr && pr.estado !== "NO_VALIDADO") await insertar("proveedores", [{ ...pr, estado: "PENDIENTE", version: Date.now(), usuario, ts }]);
  }
  const huellas = await publicarHuellas(e, usuario);
  return { corrida_id, desde, contratos: contratos.length, resumen: r, huellas };
}

// Publica la huella de cada día completo (anterior a hoy, UTC) que todavía no esté publicada.
export async function publicarHuellas(e: string, usuario: string): Promise<number> {
  const [{ huellas }, ya] = await Promise.all([cadenaLibro(e), q<{ dia: string }>(`SELECT DISTINCT toString(dia) AS dia FROM huellas_diarias WHERE emergencia_id = {e:String}`, { e })]);
  const hoy = new Date().toISOString().slice(0, 10), publicadas = new Set(ya.map((x) => x.dia));
  const nuevas = huellas.filter((h) => h.dia < hoy && !publicadas.has(h.dia));
  if (nuevas.length) await insertar("huellas_diarias", nuevas.map((h) => ({ emergencia_id: e, dia: h.dia, eventos: h.eventos, ultimo_id: h.ultimo_id, hash: h.hash, usuario })));
  return nuevas.length;
}
