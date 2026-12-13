-- C3 · Posible contrato duplicado (ALERTA). PARAMETROS §3 (dup_tolerancia_total) y §14.
-- Solo contratos de urgencia manifiesta (justificacion = 'Urgencia manifiesta'): la poblacion con que se calibraron sus umbrales (ADR 0009); v_contratos
-- tambien trae los contratos ORDINARIO de las entidades del SNGRD (PR #30).
-- Misma entidad + proveedor, valor dentro de ±dup_tolerancia_total, firmados a <= oc_dup_ventana_dias y
-- objeto casi igual: ngramDistance <= oc_dup_distancia_objeto. Se marca el posterior. valor = distancia del objeto.
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, valor_num AS v
    FROM parametros_vigentes(emergencia_id = 'observacion', a_fecha = now64(3))
    WHERE clave IN ('oc_dup_ventana_dias', 'oc_dup_distancia_objeto', 'dup_tolerancia_total')
),
c AS (SELECT * FROM v_contratos WHERE justificacion = 'Urgencia manifiesta' AND fecha_firma IS NOT NULL AND valor > 0)
SELECT
    'C3' AS regla, 'ALERTA' AS nivel, 'CONTRATO' AS entidad_tipo, a.id_contrato AS entidad_id,
    round(min(ngramDistance(lowerUTF8(a.objeto), lowerUTF8(b.objeto))), 4) AS valor,
    (SELECT v FROM prm WHERE clave = 'oc_dup_distancia_objeto') AS umbral, 'distancia del objeto' AS unidad,
    concat('Mismo proveedor, misma entidad y objeto casi igual que ', argMin(b.id_contrato, b.fecha_firma),
           ' firmado ', toString(min(dateDiff('day', b.fecha_firma, a.fecha_firma))), ' dia(s) antes: $', cop(any(a.valor)),
           ' vs $', cop(argMin(b.valor, b.fecha_firma))) AS detalle,
    toJSONString(map('contratos', groupArray(b.id_contrato))) AS evidencia
FROM c AS a
INNER JOIN c AS b ON a.nit_entidad = b.nit_entidad AND a.proveedor_id = b.proveedor_id
WHERE b.id_contrato != a.id_contrato
  AND (b.fecha_firma < a.fecha_firma OR (b.fecha_firma = a.fecha_firma AND b.id_contrato < a.id_contrato))
  AND dateDiff('day', b.fecha_firma, a.fecha_firma) <= (SELECT v FROM prm WHERE clave = 'oc_dup_ventana_dias')
  AND abs(a.valor - b.valor) <= (SELECT v FROM prm WHERE clave = 'dup_tolerancia_total') * b.valor
  AND ngramDistance(lowerUTF8(a.objeto), lowerUTF8(b.objeto)) <= (SELECT v FROM prm WHERE clave = 'oc_dup_distancia_objeto')
GROUP BY a.id_contrato
