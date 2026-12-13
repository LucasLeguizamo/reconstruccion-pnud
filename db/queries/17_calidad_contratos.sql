-- 17 · Calidad del indice de contratos de urgencia (docs/HISTORICO.md §2). Una fila por marca de v_contratos_std.calidad,
-- con cuantos contratos la tienen, su valor y un ejemplo. No corrige nada: la tabla contratos_observados queda como la
-- publica SECOP y la estandarizacion vive en la vista.
-- Sin parametros.
SELECT * FROM (
SELECT
    marca,
    count() AS contratos,
    round(100 * count() / (SELECT count() FROM contratos_observados FINAL), 2) AS pct,
    sum(valor) AS valor_cop,
    any(id_contrato) AS ejemplo
FROM v_contratos_std
ARRAY JOIN calidad AS marca
GROUP BY marca
UNION ALL
SELECT 'APTO_LINEA_BASE', countIf(apto_linea_base), round(100 * countIf(apto_linea_base) / count(), 2), sumIf(valor, apto_linea_base), anyIf(id_contrato, apto_linea_base)
FROM v_contratos_std
)
ORDER BY contratos DESC
