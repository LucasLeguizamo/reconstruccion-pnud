-- 32 · Cumplimiento por regla y periodo (ultima corrida). Para cada regla A1-A17: contratos del periodo, cuantos NO cumplen,
-- % y valor involucrado; con_puntos = los que suman al score (en regimen especial las reglas PROCEDIMIENTO_LEY80 no suman).
-- Universo: todos los contratos de v_score_contrato del periodo (la cobertura de las reglas que dependen de Croma, A1, A11,
-- A12, A15-A17, es menor: ver docs/AUDITORIA_CRISIS.md). Sin parametros.
WITH (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
s AS (SELECT id_contrato, periodo, regimen, valor FROM v_score_contrato),
tot AS (SELECT periodo, count() AS contratos, sum(valor) AS valor_total FROM s GROUP BY periodo)
SELECT h.regla AS regla, any(h.tipo_regla) AS tipo_regla, any(toString(h.severidad)) AS severidad, s.periodo AS periodo,
       any(t.contratos) AS contratos, count() AS no_cumplen, any(t.contratos) - count() AS cumplen,
       round(100 * count() / any(t.contratos), 2) AS pct_no_cumple, countIf(h.puntos > 0) AS con_puntos, sum(s.valor) AS valor_no_cumple
FROM hallazgos_contrato AS h
INNER JOIN s ON s.id_contrato = h.id_contrato
INNER JOIN tot AS t ON t.periodo = s.periodo
WHERE h.corrida_id = ultima
GROUP BY h.regla, s.periodo
ORDER BY toUInt8(substring(h.regla, 2)), s.periodo
