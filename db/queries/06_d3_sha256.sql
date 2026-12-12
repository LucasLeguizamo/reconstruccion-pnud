-- 06 · D3 archivo identico: mismo SHA-256 del PDF/XML (BLOQUEA). PARAMETROS §3.
-- Usa el indice bloom idx_sha256 de facturas.
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido)
SELECT
    'D3' AS regla, 'BLOQUEA' AS nivel, 'FACTURA' AS entidad_tipo, a.id AS entidad_id,
    count() AS valor, 0 AS umbral, 'copias previas' AS unidad,
    argMin(b.id, (b.ts, b.id)) AS original_id,
    concat('Archivo identico: la factura ', a.numero_factura, ' tiene el mismo SHA-256 (',
           substring(a.sha256, 1, 12), '...) que ', argMin(b.numero_factura, (b.ts, b.id)),
           ' cargada el ', toString(min(b.ts))) AS detalle
FROM facturas AS a
INNER JOIN facturas AS b ON a.sha256 = b.sha256
WHERE a.sha256 != ''
  AND a.emergencia_id = {emergencia_id:String}
  AND ({factura_id:String} = '' OR a.id = {factura_id:String})
  AND b.id != a.id
  AND (b.ts < a.ts OR (b.ts = a.ts AND b.id < a.id))
GROUP BY a.id, a.numero_factura, a.sha256
ORDER BY a.id
