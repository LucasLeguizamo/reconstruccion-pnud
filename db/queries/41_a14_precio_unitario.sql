-- 41 · A14: precio unitario frente al Acuerdo Marco de Ayudas Humanitarias 2026 de Colombia Compra Eficiente (ADR 0015,
-- PARAMETROS §4, §20 y ampliacion de §21). Una fila por linea de compra con presunto sobreprecio, a revisar:
--   lineas = v_lineas_amp: ordenes de la TVEC desde hist_crisis_desde y lineas de factura del libro (factura_items) que
--            nombran un producto del AMP y dicen su presentacion (medida_ok), con el precio llevado a la presentacion CCE;
--   referencia = MINIMO de la region del AMP en el departamento de la linea (precios_referencia, fuente CCE_AMP_2026),
--            sin IVA; ajustada x (1 + distribucion maxima del departamento, catalogo CCE) x (1 + amp_iva_max) x prima_emergencia;
--   ALERTA si razon > sobreprecio_alerta, RETENCION si razon > sobreprecio_bloqueo (los umbrales de §4).
-- Una linea de un departamento sin region del AMP (region 2) o sin departamento (NAL) no se evalua. Observacion externa:
-- no retiene pagos (eso lo hace la compuerta con el precio techo, §4). db/auditoria/correr.sh la guarda en hallazgos_precio.
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
(x -> replaceOne(toString(x), '.', ',')) AS dec,
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
(SELECT CAST((groupArray(codigo), groupArray(nombre)), 'Map(String, String)') FROM divipola_departamentos FINAL) AS depto,
(SELECT CAST((groupArray(codigo), groupArray(concat(nombre, ' ', presentacion))), 'Map(String, String)') FROM amp_producto FINAL) AS prod,
toDate(pt['hist_crisis_desde']) AS desde,
ref AS (
    SELECT item_catalogo AS producto, region, min(precio_unitario) AS minimo
    FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026' GROUP BY producto, region
),
dist AS (SELECT departamento, region AS region_amp, toFloat64(distribucion_max) AS distribucion FROM amp_region_departamento FINAL WHERE acuerdo = 'CCE_AMP_2026'),
x AS (
    SELECT l.origen AS origen, l.documento_id AS documento_id, l.linea AS linea, l.emergencia_id AS emergencia_id, l.fecha AS fecha,
           l.region AS region, l.nit AS nit, l.descripcion AS descripcion, l.producto AS producto, l.precio_unitario AS precio_unitario,
           l.precio_presentacion AS precio_presentacion, r.minimo AS referencia, d.region_amp AS region_amp, d.distribucion AS distribucion,
           r.minimo * (1 + d.distribucion) * (1 + pn['amp_iva_max']) * pn['prima_emergencia'] AS ajustada,
           l.precio_presentacion / ajustada AS razon
    FROM v_lineas_amp AS l
    INNER JOIN ref AS r ON r.producto = l.producto AND r.region = l.region
    INNER JOIN dist AS d ON d.departamento = l.region
    WHERE l.medida_ok AND (l.origen = 'FACTURA' OR l.fecha >= desde)
)
SELECT 'A14' AS regla, origen, documento_id, linea, emergencia_id, fecha, region, nit, descripcion, producto, precio_unitario, precio_presentacion,
       referencia, toInt64(round(ajustada)) AS referencia_ajustada, toDecimal64(round(razon, 4), 4) AS razon,
       if(razon > pn['sobreprecio_bloqueo'], 'RETENCION', 'ALERTA') AS nivel, pt['aud_severidad_A14'] AS severidad,
       concat('Presunto sobreprecio, a revisar: ', descripcion, ' a $', cop(precio_unitario),
              if(precio_presentacion != precio_unitario, concat(' ($', cop(precio_presentacion), ' por ', prod[producto], ')'), ''),
              '; minimo del Acuerdo Marco de Ayudas Humanitarias 2026 en la ', region_amp, ' (', depto[region], ') $', cop(referencia),
              ' sin IVA; con distribucion maxima ', toString(round(100 * distribucion)), ' %, IVA maximo ', toString(round(100 * pn['amp_iva_max'])),
              ' % y prima ', dec(pn['prima_emergencia']), ' = $', cop(ajustada), ': ', dec(round(razon, 2)), ' veces (alerta sobre ',
              dec(pn['sobreprecio_alerta']), ', retencion sobre ', dec(pn['sobreprecio_bloqueo']), '). No compara marca ni calidad. ',
              if(origen = 'TVEC', concat('Orden de la TVEC ', documento_id), concat('Factura ', documento_id)), ', linea ', toString(linea)) AS condicion,
       'CCE_AMP_2026' AS fuente
FROM x
WHERE razon > pn['sobreprecio_alerta']
ORDER BY razon DESC, origen, documento_id, linea
