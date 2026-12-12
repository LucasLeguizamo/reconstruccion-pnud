-- 10 · D6 misma necesidad atendida por dos actores (ALERTA). PARAMETROS §9.
-- Mismo municipio_dane + rubro + item asignado por actores distintos dentro de d6_ventana_dias
-- (hasta {as_of}) y Σ cantidad > necesidad registrada x d6_tolerancia_necesidad.
-- Solo se compara contra necesidades registradas (> 0): sin necesidad declarada no hay con que comparar.
-- valor = Σ asignado / necesidad, umbral = d6_tolerancia_necesidad.
-- Parametros: {emergencia_id:String}, {as_of:DateTime64(3, 'UTC')}
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*') AND vigente_desde <= {as_of:DateTime64(3, 'UTC')}
      AND clave IN ('d6_ventana_dias', 'd6_tolerancia_necesidad')
    GROUP BY clave
),
asig AS (
    SELECT municipio_dane, rubro, item_catalogo,
           groupUniqArray(actor_id) AS actores, uniqExact(actor_id) AS n_actores,
           sum(cantidad) AS asignado, groupArray(id) AS asignaciones
    FROM eventos_libro
    WHERE emergencia_id = {emergencia_id:String} AND tipo = 'ASIGNACION'
      AND municipio_dane != '' AND item_catalogo != ''
      AND ts <= {as_of:DateTime64(3, 'UTC')}
      AND ts > {as_of:DateTime64(3, 'UTC')} - toIntervalDay(toUInt32((SELECT v FROM prm WHERE clave = 'd6_ventana_dias')))
    GROUP BY municipio_dane, rubro, item_catalogo
    HAVING n_actores > 1
),
nec AS (
    SELECT municipio_dane, rubro, item_catalogo, sum(cantidad) AS necesidad
    FROM necesidades FINAL WHERE emergencia_id = {emergencia_id:String}
    GROUP BY municipio_dane, rubro, item_catalogo
)
SELECT
    'D6' AS regla, 'ALERTA' AS nivel, 'MUNICIPIO_RUBRO_ITEM' AS entidad_tipo,
    concat(a.municipio_dane, '/', a.rubro, '/', a.item_catalogo) AS entidad_id,
    round(toFloat64(a.asignado) / toFloat64(n.necesidad), 4) AS valor,
    (SELECT v FROM prm WHERE clave = 'd6_tolerancia_necesidad') AS umbral, 'x necesidad' AS unidad,
    a.actores AS actores, a.asignaciones AS asignaciones, a.asignado AS asignado, n.necesidad AS necesidad,
    concat(toString(a.n_actores), ' actores asignan ', toString(a.asignado), ' de ', a.item_catalogo, ' en ', a.municipio_dane,
           ' (', a.rubro, ') y la necesidad registrada es ', toString(n.necesidad), ': ',
           toString(round(100 * toFloat64(a.asignado) / toFloat64(n.necesidad))), ' %, tolerancia ',
           toString(round(100 * (SELECT v FROM prm WHERE clave = 'd6_tolerancia_necesidad'))), ' %') AS detalle
FROM asig AS a
INNER JOIN nec AS n ON n.municipio_dane = a.municipio_dane AND n.rubro = a.rubro AND n.item_catalogo = a.item_catalogo
WHERE n.necesidad > 0 AND a.asignado > n.necesidad * (SELECT v FROM prm WHERE clave = 'd6_tolerancia_necesidad')
ORDER BY valor DESC
