-- Ingesta de ordenes de la Tienda Virtual del Estado Colombiano (datos abiertos rgxm-mmea, 0 creditos de Croma) en
-- tvec_ordenes. La corren db/ingesta_tvec.sh y el cron de Vercel (web/lib/ciclo, ADR 0032); ClickHouse lee la URL directo.
--   {amp:UInt8} = 0: las que mencionan un item del catalogo de emergencia (palabras de precio_item_regla.filtro_fuente)
--     desde el ano {desde:String} ('' = 2022). docs/HISTORICO.md §3.
--   {amp:UInt8} = 1: las ordenes desde hist_crisis_desde que mencionan un producto del Acuerdo Marco de Ayudas
--     Humanitarias 2026 (palabras de amp_producto.filtro_fuente): son las lineas que evalua A14 (ADR 0015).
-- Filtro del lado del servidor (SoQL): un LIKE por palabra. Idempotente: ReplacingMergeTree por orden.
SELECT concat('filtro: ', if({amp:UInt8} = 1, concat('AMP desde ', c), concat('catalogo desde ', if({desde:String} = '', '2022', {desde:String}))),
  ', ', toString(length(p)), ' palabras')
FROM (SELECT
    if({amp:UInt8} = 1, (SELECT groupUniqArray(arrayJoin(filtro_fuente)) FROM amp_producto FINAL WHERE activo = 1),
       (SELECT groupUniqArray(arrayJoin(filtro_fuente)) FROM precio_item_regla FINAL WHERE activo = 1)) AS p,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS c)
WHERE throwIf(empty(p), 'reglas de precio vacias: aplicar db/schema.sql') = 0
  AND throwIf({amp:UInt8} = 1 AND NOT match(c, '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'), 'falta hist_crisis_desde: aplicar db/schema.sql') = 0;

INSERT INTO tvec_ordenes (orden_id, fecha, anio, entidad, nit_entidad, departamento, ciudad, proveedor, nit_proveedor, estado,
  agregacion, items_inicial, total, total_inicial)
SELECT identificador_de_la_orden, toDate(parseDateTime64BestEffort(fecha)), toUInt16OrZero(a_o), entidad, nit_entidad, departamento, ciudad,
  proveedor, nit_proveedor, estado, agregacion, items_solicitud_inicial, toInt64(toFloat64OrZero(total)), toInt64(toFloat64OrZero(total_solicitud_inicial))
FROM url(concat('https://www.datos.gov.co/resource/rgxm-mmea.csv?$limit=200000&$order=identificador_de_la_orden&$select=identificador_de_la_orden,fecha,a_o,entidad,nit_entidad,departamento,ciudad,proveedor,nit_proveedor,estado,agregacion,items_solicitud_inicial,total,total_solicitud_inicial&$where=',
    encodeURLComponent(concat(
      if({amp:UInt8} = 1, concat('fecha>=''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'), ''''),
         concat('a_o>=''', if({desde:String} = '', '2022', {desde:String}), '''')),
      ' AND (',
      arrayStringConcat(arrayMap(w -> concat('lower(items_solicitud_inicial) like ''%', w, '%'''),
        if({amp:UInt8} = 1, (SELECT groupUniqArray(arrayJoin(filtro_fuente)) FROM amp_producto FINAL WHERE activo = 1),
           (SELECT groupUniqArray(arrayJoin(filtro_fuente)) FROM precio_item_regla FINAL WHERE activo = 1))), ' OR '),
      ')'))),
  CSVWithNames, 'identificador_de_la_orden String, fecha String, a_o String, entidad String, nit_entidad String, departamento String, ciudad String, proveedor String, nit_proveedor String, estado String, agregacion String, items_solicitud_inicial String, total String, total_solicitud_inicial String');

SELECT concat('OK: ', toString(count()), ' ordenes en tvec_ordenes') FROM tvec_ordenes FINAL;
