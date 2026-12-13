-- Experiencia previa de los contratistas, paso 2 de 3: un lote de NIT ({nits:Array(String)}, de historial_nits.sql). Lee de
-- SECOP Integrado (datos.gov.co rpmr-utcd, SECOP I y SECOP II) los contratos firmados ANTES de hist_crisis_desde y deja una
-- fila por NIT en proveedor_historial con {version:UInt64}: contratos previos, acumulado, mayor contrato previo (con su id,
-- fecha y URL) y primer contrato. ClickHouse lee la URL directo (url()), 0 creditos de Croma.
--   - SECOP publica el NIT con y sin digito de verificacion, con guion o con puntos: se piden todas las variantes
--     (nit_variantes.sql) y transform() las devuelve al NIT.
--   - Un contrato con valor >= hist_valor_absurdo_cop no entra al mayor ni al acumulado (n_descartados, max_descartado).
--   - Los estados de hist_estados_sin_experiencia (borrador, cancelado...) no cuentan como experiencia.
-- Idempotente: ReplacingMergeTree(version) por (nit, corte); reingestar reemplaza la lectura anterior.

-- El lote no puede llegar al limite de filas de la consulta (50.000, PARAMETROS §21): se truncaria en silencio. Si llega, bajar el lote.
SELECT concat('lote de ', toString(length({nits:Array(String)})), ' NIT: ', n, ' contratos previos')
FROM url(concat('https://www.datos.gov.co/resource/rpmr-utcd.csv?$select=', encodeURLComponent('count(documento_proveedor) AS n'),
    '&$where=', encodeURLComponent(concat('documento_proveedor in (', (SELECT arrayStringConcat(arrayMap(p -> concat('''', p.1, ''''), pares), ',') FROM (
__INCLUIR(db/ingesta/nit_variantes.sql)__
)), ') AND fecha_de_firma_del_contrato < ''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'), 'T00:00:00'''))), CSVWithNames, 'n String')
WHERE throwIf(toUInt64OrZero(n) >= 50000, 'el lote llega al limite de 50000 filas de rpmr-utcd: bajar el tamano del lote') = 0;

-- Un contrato = (origen, numero o URL); el NIT sale de la variante publicada (transform). Se agrega por NIT en el servidor.
INSERT INTO proveedor_historial (nit, corte, n_previos, n_secop_i, n_secop_ii, valor_previo_total, mayor_previo, mayor_previo_id,
  mayor_previo_fecha, primer_contrato, ultimo_previo, n_descartados, max_descartado, url, version)
SELECT nit, toDate((SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde')), count(), countIf(origen = 'SECOPI'), countIf(origen = 'SECOPII'),
       sumIf(valor, valido), maxIf(valor, valido), argMaxIf(id, valor, valido), argMaxIf(fecha, valor, valido),
       min(fecha), max(fecha), countIf(NOT valido), maxIf(valor, NOT valido), argMaxIf(url, valor, valido), {version:UInt64}
FROM (
  SELECT transform(documento_proveedor, (SELECT arrayMap(p -> p.1, pares) FROM (
__INCLUIR(db/ingesta/nit_variantes.sql)__
)), (SELECT arrayMap(p -> p.2, pares) FROM (
__INCLUIR(db/ingesta/nit_variantes.sql)__
)), '') AS nit,
         origen, if(numero_del_contrato != '', numero_del_contrato, url_contrato) AS id,
         max(toInt64(toFloat64OrZero(valor_contrato))) AS valor, min(toDate(parseDateTime64BestEffort(fecha_de_firma_del_contrato))) AS fecha,
         any(url_contrato) AS url,
         valor < (SELECT toInt64(valor_num) FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_valor_absurdo_cop') AS valido
  FROM url(concat('https://www.datos.gov.co/resource/rpmr-utcd.csv?$limit=50000&$order=documento_proveedor,numero_del_contrato',
      '&$select=documento_proveedor,origen,numero_del_contrato,fecha_de_firma_del_contrato,valor_contrato,url_contrato,estado_del_proceso',
      '&$where=', encodeURLComponent(concat('documento_proveedor in (', (SELECT arrayStringConcat(arrayMap(p -> concat('''', p.1, ''''), pares), ',') FROM (
__INCLUIR(db/ingesta/nit_variantes.sql)__
)), ') AND fecha_de_firma_del_contrato < ''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'), 'T00:00:00'''))),
    CSVWithNames, 'documento_proveedor String, origen String, numero_del_contrato String, fecha_de_firma_del_contrato String,
      valor_contrato String, url_contrato String, estado_del_proceso String')
  WHERE NOT match(estado_del_proceso, (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_estados_sin_experiencia')) AND fecha_de_firma_del_contrato != ''
  GROUP BY nit, origen, id
) WHERE nit != '' GROUP BY nit;
