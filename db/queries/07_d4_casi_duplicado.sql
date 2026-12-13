-- 07 · D4 casi duplicado (ALERTA). PARAMETROS §3, misma regla que la compuerta (web/lib/compuerta.ts, ADR 0008).
-- Mismo NIT, total dentro de ±dup_tolerancia_total, fecha dentro de ±dup_ventana_dias y al menos
-- dup_similitud_items de items iguales. Cada factura se agrega por item (Σ cantidad, precio medio = Σ subtotal / Σ cantidad):
-- partir una compra en dos lineas del mismo item no la esconde. Item igual = mismo item con cantidad dentro de
-- ±dup_tolerancia_cantidad y precio medio dentro de ±dup_tolerancia_precio (relativos al mayor de los dos).
-- similitud = items iguales / max(items distintos de A, de B). valor = similitud, umbral = dup_similitud_items.
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido)
WITH
prm AS (
    SELECT
        anyIf(toFloat64(valor_num), clave = 'dup_tolerancia_total') AS tol_total,
        anyIf(toFloat64(valor_num), clave = 'dup_ventana_dias') AS ventana,
        anyIf(toFloat64(valor_num), clave = 'dup_similitud_items') AS similitud_min,
        anyIf(toFloat64(valor_num), clave = 'dup_tolerancia_cantidad') AS tol_cant,
        anyIf(toFloat64(valor_num), clave = 'dup_tolerancia_precio') AS tol_precio
    FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
),
-- Una fila por (factura, item); factura_items puede traer la misma linea repetida (reintento): LIMIT 1 BY la descarta.
por_item AS (
    SELECT factura_id, item_catalogo AS item, sum(toFloat64(cantidad)) AS q, sum(subtotal) / greatest(sum(toFloat64(cantidad)), 1e-9) AS p
    FROM
    (
        SELECT factura_id, linea, item_catalogo, cantidad, subtotal
        FROM factura_items WHERE emergencia_id = {emergencia_id:String}
        LIMIT 1 BY factura_id, linea
    )
    GROUP BY factura_id, item
),
lineas AS (
    SELECT factura_id, groupArray(item) AS its, groupArray(q) AS qs, groupArray(p) AS ps
    FROM por_item GROUP BY factura_id
),
pares AS (
    SELECT
        a.id AS a_id, b.id AS b_id, b.numero_factura AS b_numero, a.total AS a_total, b.total AS b_total,
        abs(dateDiff('day', a.fecha_emision, b.fecha_emision)) AS dif_dias,
        arrayCount((k, q, p) -> has(lb.its, k)
            AND abs(q - lb.qs[indexOf(lb.its, k)]) <= prm.tol_cant * greatest(q, lb.qs[indexOf(lb.its, k)])
            AND abs(p - lb.ps[indexOf(lb.its, k)]) <= prm.tol_precio * greatest(p, lb.ps[indexOf(lb.its, k)]),
            la.its, la.qs, la.ps) / greatest(length(la.its), length(lb.its), 1) AS sim,
        prm.tol_total AS tol_total, prm.ventana AS ventana, prm.similitud_min AS similitud_min
    FROM facturas AS a
    INNER JOIN facturas AS b ON a.nit = b.nit
    LEFT JOIN lineas AS la ON la.factura_id = a.id
    LEFT JOIN lineas AS lb ON lb.factura_id = b.id
    CROSS JOIN prm
    WHERE a.emergencia_id = {emergencia_id:String}
      AND ({factura_id:String} = '' OR a.id = {factura_id:String})
      AND b.id != a.id
      AND (b.ts < a.ts OR (b.ts = a.ts AND b.id < a.id))
)
SELECT
    'D4' AS regla, 'ALERTA' AS nivel, 'FACTURA' AS entidad_tipo, a_id AS entidad_id,
    round(sim, 4) AS valor, similitud_min AS umbral, 'similitud de items' AS unidad,
    b_id AS original_id,
    concat('Casi duplicado de ', b_numero, ': total ', toString(a_total), ' vs ', toString(b_total),
           ' (', toString(round(100 * abs(a_total - b_total) / greatest(b_total, 1), 2)), ' %), ',
           toString(dif_dias), ' dia(s) de diferencia, ', toString(round(100 * sim)), ' % de items iguales') AS detalle
FROM pares
WHERE abs(a_total - b_total) <= tol_total * b_total
  AND dif_dias <= ventana
  AND sim >= similitud_min
ORDER BY entidad_id, original_id
