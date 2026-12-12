-- 09 · S5 vinculos compartidos entre proveedores de la emergencia. PARAMETROS §5 (25 puntos).
-- Compara los hashes salados guardados en proveedores.vinculos (direccion, telefono, email,
-- representante legal, socios), asi no se tocan datos personales. Una fila por proveedor con los
-- vinculos y con quien los comparte. valor = proveedores distintos vinculados, puntos = s5_puntos (una vez).
-- Parametros: {emergencia_id:String}, {nit:String} ('' = todos)
WITH
puntos AS (
    SELECT argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros WHERE emergencia_id IN ({emergencia_id:String}, '*') AND clave = 's5_puntos'
),
v AS (
    SELECT nit, x.tipo AS tipo, x.hash AS h
    FROM (SELECT nit, vinculos FROM proveedores FINAL WHERE emergencia_id = {emergencia_id:String}) AS p
    ARRAY JOIN p.vinculos AS x
    WHERE x.hash != ''
),
g AS (
    SELECT tipo, h, groupUniqArray(nit) AS nits FROM v GROUP BY tipo, h HAVING length(nits) > 1
),
porprov AS (
    SELECT n AS nit, tipo, arrayFilter(o -> o != n, nits) AS otros
    FROM g ARRAY JOIN nits AS n
)
SELECT
    'S5' AS regla, 'ALERTA' AS nivel, 'PROVEEDOR' AS entidad_tipo, nit AS entidad_id,
    length(arrayDistinct(arrayFlatten(groupArray(otros)))) AS valor,
    1 AS umbral, 'proveedores vinculados' AS unidad,
    (SELECT v FROM puntos) AS puntos,
    arraySort(arrayDistinct(arrayFlatten(groupArray(otros)))) AS vinculado_con,
    concat('Comparte ', arrayStringConcat(arrayMap(t -> concat(t.1, ' con ', arrayStringConcat(t.2, ', ')),
           arraySort(groupArray((tipo, otros)))), '; ')) AS detalle
FROM porprov
WHERE {nit:String} = '' OR nit = {nit:String}
GROUP BY nit
ORDER BY nit
