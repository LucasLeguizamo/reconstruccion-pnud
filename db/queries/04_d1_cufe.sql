-- 04 · D1 CUFE repetido (BLOQUEA). PARAMETROS §3.
-- Una factura es D1 si existe otra, cargada antes, con el mismo CUFE (el CUFE es unico en toda la DIAN,
-- por eso la busqueda no se limita a la emergencia). {factura_id} vacio = barrido de toda la emergencia.
-- Salida lista para insertar en alertas (regla, nivel, entidad, valor, umbral, detalle).
-- Parametros: {emergencia_id:String}, {factura_id:String}
SELECT
    'D1' AS regla, 'BLOQUEA' AS nivel, 'FACTURA' AS entidad_tipo, a.id AS entidad_id,
    count() AS valor, 0 AS umbral, 'copias previas' AS unidad,
    argMin(b.id, (b.ts, b.id)) AS original_id,
    concat('CUFE repetido: la factura ', a.numero_factura, ' (NIT ', a.nit, ') repite el CUFE de ',
           argMin(b.numero_factura, (b.ts, b.id)), ' cargada el ', toString(min(b.ts)),
           ' (', toString(count()), ' copia previa)') AS detalle
FROM facturas AS a
INNER JOIN facturas AS b ON a.cufe = b.cufe
WHERE a.cufe != ''
  AND a.emergencia_id = {emergencia_id:String}
  AND ({factura_id:String} = '' OR a.id = {factura_id:String})
  AND b.id != a.id
  AND (b.ts < a.ts OR (b.ts = a.ts AND b.id < a.id))
GROUP BY a.id, a.numero_factura, a.nit
ORDER BY a.id
