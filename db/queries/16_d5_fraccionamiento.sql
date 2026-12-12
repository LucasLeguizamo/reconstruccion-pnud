-- 16 · D5 fraccionamiento de facturas (ALERTA). PARAMETROS §3.
-- >= fracc_min_facturas facturas del mismo NIT en fracc_ventana_dias, cada una "justo por debajo" del umbral de un
-- proceso mas exigente (en [fracc_umbral_cop x (1 - fracc_banda_debajo), fracc_umbral_cop)) y cuya suma lo supera.
-- Se marca la factura que completa el grupo. Sin las rechazadas. valor = facturas en la ventana.
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido)
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, toFloat64(argMax(valor_num, (emergencia_id != '*', vigente_desde, version))) AS v
    FROM parametros WHERE emergencia_id IN ({emergencia_id:String}, '*')
      AND clave IN ('fracc_ventana_dias', 'fracc_min_facturas', 'fracc_umbral_cop', 'fracc_banda_debajo')
    GROUP BY clave
),
f AS (
    SELECT * FROM facturas
    WHERE emergencia_id = {emergencia_id:String}
      AND id NOT IN (SELECT factura_id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'RECHAZO' AND factura_id != '')
      AND total < (SELECT v FROM prm WHERE clave = 'fracc_umbral_cop')
      AND total >= (SELECT v FROM prm WHERE clave = 'fracc_umbral_cop') * (1 - (SELECT v FROM prm WHERE clave = 'fracc_banda_debajo'))
)
SELECT
    'D5' AS regla, 'ALERTA' AS nivel, 'FACTURA' AS entidad_tipo, a.id AS entidad_id,
    count() AS valor, (SELECT v FROM prm WHERE clave = 'fracc_min_facturas') AS umbral, 'facturas en la ventana' AS unidad,
    groupArray(b.id) AS facturas,
    concat(toString(count()), ' facturas del NIT ', a.nit, ' en ', toString((SELECT v FROM prm WHERE clave = 'fracc_ventana_dias')),
           ' dias, cada una por debajo de $', cop((SELECT v FROM prm WHERE clave = 'fracc_umbral_cop')), ' y suman $', cop(sum(b.total))) AS detalle
FROM f AS a
INNER JOIN f AS b ON a.nit = b.nit
WHERE ({factura_id:String} = '' OR a.id = {factura_id:String})
  AND (b.ts < a.ts OR (b.ts = a.ts AND b.id <= a.id))
  AND b.fecha_emision > a.fecha_emision - toIntervalDay(toUInt32((SELECT v FROM prm WHERE clave = 'fracc_ventana_dias')))
GROUP BY a.id, a.nit
HAVING count() >= (SELECT v FROM prm WHERE clave = 'fracc_min_facturas')
   AND sum(b.total) > (SELECT v FROM prm WHERE clave = 'fracc_umbral_cop')
ORDER BY a.id
