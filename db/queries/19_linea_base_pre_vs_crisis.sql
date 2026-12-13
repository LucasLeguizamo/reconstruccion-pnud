-- 19 · Linea base pre-crisis contra crisis por tipo de contrato o rubro sugerido (docs/HISTORICO.md §6).
-- Lee v_linea_base_unspsc (valor TOTAL por contrato, no precio unitario). {nivel:String} = 'TIPO' | 'RUBRO' | 'CLASE' | 'UNSPSC';
-- {region:String} = codigo DANE o 'NAL'. razon_p50 = mediana en crisis / mediana pre-crisis.
SELECT
    codigo,
    anyIf(n, periodo = 'PRE_CRISIS') AS n_pre, anyIf(n, periodo = 'CRISIS') AS n_crisis,
    anyIf(p50, periodo = 'PRE_CRISIS') AS p50_pre, anyIf(p50, periodo = 'CRISIS') AS p50_crisis,
    if(p50_pre > 0 AND n_crisis > 0, round(p50_crisis / p50_pre, 2), NULL) AS razon_p50,
    anyIf(p90, periodo = 'PRE_CRISIS') AS p90_pre, anyIf(p90, periodo = 'CRISIS') AS p90_crisis,
    anyIf(plazo_p50_dias, periodo = 'PRE_CRISIS') AS plazo_p50_pre, anyIf(plazo_p50_dias, periodo = 'CRISIS') AS plazo_p50_crisis,
    anyIf(suficiente, periodo = 'CRISIS') AS crisis_suficiente
FROM v_linea_base_unspsc
WHERE nivel = {nivel:String} AND region = {region:String}
GROUP BY codigo
ORDER BY n_pre DESC
