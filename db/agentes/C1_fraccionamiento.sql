-- C1 · Fraccionamiento en contratos observados (ALERTA). PARAMETROS §14.
-- Solo contratos de urgencia manifiesta (justificacion = 'Urgencia manifiesta'): la poblacion con que se calibraron sus umbrales (ADR 0009); v_contratos
-- tambien trae los contratos ORDINARIO de las entidades del SNGRD (PR #30).
-- Misma entidad + mismo proveedor, >= oc_fracc_min_contratos contratos de urgencia firmados en oc_fracc_ventana_dias.
-- Se marca el contrato que completa el grupo. valor = contratos en la ventana, umbral = minimo.
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, valor_num AS v
    FROM parametros_vigentes(emergencia_id = 'observacion', a_fecha = now64(3))
    WHERE clave IN ('oc_fracc_ventana_dias', 'oc_fracc_min_contratos')
),
c AS (SELECT * FROM v_contratos WHERE justificacion = 'Urgencia manifiesta' AND fecha_firma IS NOT NULL AND valor > 0)
SELECT
    'C1' AS regla, 'ALERTA' AS nivel, 'CONTRATO' AS entidad_tipo, a.id_contrato AS entidad_id,
    count() AS valor, (SELECT v FROM prm WHERE clave = 'oc_fracc_min_contratos') AS umbral, 'contratos en la ventana' AS unidad,
    concat(toString(count()), ' contratos de urgencia de ', any(a.entidad), ' al mismo proveedor en ',
           toString((SELECT v FROM prm WHERE clave = 'oc_fracc_ventana_dias')), ' dias, suma $', cop(sum(b.valor)),
           ' (este: $', cop(any(a.valor)), ')') AS detalle,
    toJSONString(map('contratos', groupArray(b.id_contrato))) AS evidencia
FROM c AS a
INNER JOIN c AS b ON a.nit_entidad = b.nit_entidad AND a.proveedor_id = b.proveedor_id
WHERE b.fecha_firma <= a.fecha_firma
  AND b.fecha_firma > a.fecha_firma - toIntervalDay(toUInt32((SELECT v FROM prm WHERE clave = 'oc_fracc_ventana_dias')))
GROUP BY a.id_contrato
HAVING count() >= (SELECT v FROM prm WHERE clave = 'oc_fracc_min_contratos')
