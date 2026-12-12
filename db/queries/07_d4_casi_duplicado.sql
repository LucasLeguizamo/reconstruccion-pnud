-- 07 · D4 casi duplicado (ALERTA). PARAMETROS §3.
-- Mismo NIT, total dentro de ±dup_tolerancia_total, fecha dentro de ±dup_ventana_dias y al menos
-- dup_similitud_items de lineas iguales. Linea igual = mismo (item, cantidad, precio unitario).
-- similitud = |A ∩ B| / max(|A|, |B|). valor = similitud, umbral = dup_similitud_items.
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido)
WITH
prm AS (
    SELECT clave, valor_num AS v
    FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
    WHERE clave IN ('dup_tolerancia_total', 'dup_ventana_dias', 'dup_similitud_items')
),
lineas AS (
    SELECT factura_id, groupArray(concat(item_catalogo, '|', toString(cantidad), '|', toString(precio_unitario))) AS ls
    FROM factura_items WHERE emergencia_id = {emergencia_id:String}
    GROUP BY factura_id
)
SELECT
    'D4' AS regla, 'ALERTA' AS nivel, 'FACTURA' AS entidad_tipo, a.id AS entidad_id,
    round(length(arrayIntersect(la.ls, lb.ls)) / greatest(length(la.ls), length(lb.ls), 1), 4) AS valor,
    (SELECT v FROM prm WHERE clave = 'dup_similitud_items') AS umbral, 'similitud de items' AS unidad,
    b.id AS original_id,
    concat('Casi duplicado de ', b.numero_factura, ': total ', toString(a.total), ' vs ', toString(b.total),
           ' (', toString(round(100 * abs(a.total - b.total) / greatest(b.total, 1), 2)), ' %), ',
           toString(abs(dateDiff('day', a.fecha_emision, b.fecha_emision))), ' dia(s) de diferencia, ',
           toString(round(100 * length(arrayIntersect(la.ls, lb.ls)) / greatest(length(la.ls), length(lb.ls), 1))),
           ' % de items iguales') AS detalle
FROM facturas AS a
INNER JOIN facturas AS b ON a.nit = b.nit
LEFT JOIN lineas AS la ON la.factura_id = a.id
LEFT JOIN lineas AS lb ON lb.factura_id = b.id
WHERE a.emergencia_id = {emergencia_id:String}
  AND ({factura_id:String} = '' OR a.id = {factura_id:String})
  AND b.id != a.id
  AND (b.ts < a.ts OR (b.ts = a.ts AND b.id < a.id))
  AND abs(a.total - b.total) <= (SELECT v FROM prm WHERE clave = 'dup_tolerancia_total') * b.total
  AND abs(dateDiff('day', a.fecha_emision, b.fecha_emision)) <= (SELECT v FROM prm WHERE clave = 'dup_ventana_dias')
  AND length(arrayIntersect(la.ls, lb.ls)) / greatest(length(la.ls), length(lb.ls), 1) >= (SELECT v FROM prm WHERE clave = 'dup_similitud_items')
ORDER BY a.id, b.id
