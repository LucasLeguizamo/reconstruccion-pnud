-- C4 · Monto atipico para su categoria (ALERTA). PARAMETROS §14.
-- Solo contratos de urgencia manifiesta (justificacion = 'Urgencia manifiesta'): la poblacion con que se calibraron sus umbrales (ADR 0009); v_contratos
-- tambien trae los contratos ORDINARIO de las entidades del SNGRD (PR #30).
-- Valor TOTAL del contrato > oc_monto_multiplo x mediana de los contratos de urgencia del mismo codigo UNSPSC,
-- con >= oc_monto_min_n contratos. No es un precio unitario (SPEC 1.2): senala tamano fuera de lo comun, no sobreprecio.
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, valor_num AS v
    FROM parametros_vigentes(emergencia_id = 'observacion', a_fecha = now64(3))
    WHERE clave IN ('oc_monto_multiplo', 'oc_monto_min_n')
),
c AS (SELECT * FROM v_contratos WHERE justificacion = 'Urgencia manifiesta' AND valor > 0),
cat AS (SELECT unspsc, count() AS n, quantileExact(0.5)(valor) AS mediana FROM c GROUP BY unspsc)
SELECT
    'C4' AS regla, 'ALERTA' AS nivel, 'CONTRATO' AS entidad_tipo, c.id_contrato AS entidad_id,
    round(c.valor / k.mediana, 2) AS valor, (SELECT v FROM prm WHERE clave = 'oc_monto_multiplo') AS umbral, 'x mediana de la categoria' AS unidad,
    concat('Contrato por $', cop(c.valor), ': ', toString(round(c.valor / k.mediana, 1)), ' veces la mediana ($', cop(k.mediana),
           ') de ', toString(k.n), ' contratos de urgencia con UNSPSC ', c.unspsc, '. Monto total, no precio unitario') AS detalle,
    '' AS evidencia
FROM c
INNER JOIN cat AS k ON k.unspsc = c.unspsc
WHERE k.n >= (SELECT v FROM prm WHERE clave = 'oc_monto_min_n')
  AND c.valor > (SELECT v FROM prm WHERE clave = 'oc_monto_multiplo') * k.mediana
