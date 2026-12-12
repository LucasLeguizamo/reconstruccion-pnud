-- 05 · D2 mismo NIT + numero de factura (BLOQUEA). PARAMETROS §3.
-- Busqueda por clave primaria de facturas: ORDER BY (nit, numero_factura, id).
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido)
SELECT
    'D2' AS regla, 'BLOQUEA' AS nivel, 'FACTURA' AS entidad_tipo, a.id AS entidad_id,
    count() AS valor, 0 AS umbral, 'copias previas' AS unidad,
    argMin(b.id, (b.ts, b.id)) AS original_id,
    concat('NIT + numero repetido: ', a.nit, ' ya cargo la factura ', a.numero_factura, ' el ',
           toString(min(b.ts)), ' (', toString(count()), ' copia previa)') AS detalle
FROM facturas AS a
INNER JOIN facturas AS b ON a.nit = b.nit AND a.numero_factura = b.numero_factura
WHERE a.emergencia_id = {emergencia_id:String}
  AND ({factura_id:String} = '' OR a.id = {factura_id:String})
  AND b.id != a.id
  AND (b.ts < a.ts OR (b.ts = a.ts AND b.id < a.id))
GROUP BY a.id, a.nit, a.numero_factura
ORDER BY a.id
