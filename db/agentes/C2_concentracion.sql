-- C2 · Concentracion (ALERTA). PARAMETROS §14.
-- Un proveedor se lleva > oc_concentracion del valor de urgencia manifiesta de una entidad en un ano,
-- si la entidad firmo >= oc_concentracion_min_contratos contratos de urgencia ese ano.
-- Se marca el contrato mas grande del proveedor en esa entidad y ano. valor = participacion.
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, argMax(valor_num, (vigente_desde, version)) AS v FROM parametros
    WHERE emergencia_id = '*' AND clave IN ('oc_concentracion', 'oc_concentracion_min_contratos') GROUP BY clave
),
c AS (SELECT *, toYear(fecha_firma) AS anio FROM v_contratos WHERE fecha_firma IS NOT NULL AND valor > 0),
ent AS (SELECT nit_entidad, anio, sum(valor) AS total, count() AS n FROM c GROUP BY nit_entidad, anio),
prov AS (
    SELECT nit_entidad, anio, proveedor_id, any(proveedor) AS proveedor, any(entidad) AS entidad, sum(valor) AS suma,
           count() AS n_prov, argMax(id_contrato, valor) AS mayor, groupArray(id_contrato) AS ids
    FROM c GROUP BY nit_entidad, anio, proveedor_id
)
SELECT
    'C2' AS regla, 'ALERTA' AS nivel, 'CONTRATO' AS entidad_tipo, p.mayor AS entidad_id,
    round(p.suma / e.total, 4) AS valor, (SELECT v FROM prm WHERE clave = 'oc_concentracion') AS umbral, 'participacion' AS unidad,
    concat(p.proveedor, ' tiene ', toString(round(100 * p.suma / e.total)), ' % de la urgencia manifiesta de ', p.entidad,
           ' en ', toString(p.anio), ': $', cop(p.suma), ' de $', cop(e.total), ' (', toString(p.n_prov), ' de ', toString(e.n), ' contratos)') AS detalle,
    toJSONString(map('contratos', p.ids)) AS evidencia
FROM prov AS p
INNER JOIN ent AS e ON e.nit_entidad = p.nit_entidad AND e.anio = p.anio
WHERE e.n >= (SELECT v FROM prm WHERE clave = 'oc_concentracion_min_contratos')
  AND p.suma > (SELECT v FROM prm WHERE clave = 'oc_concentracion') * e.total
