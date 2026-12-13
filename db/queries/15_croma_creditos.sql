-- 15 · Creditos de Croma: gastados, ahorrados por cache y avance contra croma_creditos_tope_demo.
-- Ahorrado = lo que habria costado cada cache_hit (creditos de la entrada en croma_cache).
-- Parametros: {emergencia_id:String} ('' = todas), {cuenta:String} (huella de la clave; '' = todas las cuentas)
WITH
tope AS (SELECT valor_num AS v FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
         WHERE clave = 'croma_creditos_tope_demo'),
cache AS (SELECT endpoint, request_hash, creditos FROM croma_cache FINAL)
SELECT
    if(grouping(l.endpoint) = 1, '(total)', toString(l.endpoint)) AS endpoint,
    count() AS llamadas,
    countIf(l.cache_hit = 1) AS aciertos_cache,
    sum(l.creditos) AS creditos_gastados,
    sumIf(c.creditos, l.cache_hit = 1) AS creditos_ahorrados,
    countIf(l.fuente_simulada = 1) AS simuladas,
    if(grouping(l.endpoint) = 1, round(100 * sum(l.creditos) / (SELECT v FROM tope), 2), NULL) AS pct_del_tope_demo
FROM croma_llamadas AS l
LEFT JOIN cache AS c ON c.endpoint = l.endpoint AND c.request_hash = l.request_hash
WHERE ({emergencia_id:String} = '' OR l.emergencia_id = {emergencia_id:String})
  AND ({cuenta:String} = '' OR l.cuenta = {cuenta:String})
GROUP BY ROLLUP(l.endpoint)
ORDER BY grouping(l.endpoint), l.endpoint
