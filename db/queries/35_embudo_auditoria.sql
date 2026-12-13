-- 35 · Embudo de la auditoria (ultima corrida): ingestados -> con fecha y valor validos -> de la crisis -> evaluados ->
-- con al menos un hallazgo que suma puntos -> criticos, y el contraste con el analisis ingenuo (Ley 80 tambien en regimen
-- especial). Una fila por etapa. Sin parametros.
WITH s AS (SELECT * FROM v_score_contrato)
SELECT etapa, contratos FROM
(
    SELECT 1 AS o, 'ingestados' AS etapa, (SELECT count() FROM contratos_observados FINAL) AS contratos
    UNION ALL SELECT 2, 'con fecha y valor validos', (SELECT countIf(apto_linea_base) FROM v_contratos_std)
    UNION ALL SELECT 3, 'de la crisis (v_contratos_std.es_crisis)', (SELECT countIf(es_crisis) FROM v_contratos_std)
    UNION ALL SELECT 4, 'evaluados (crisis)', (SELECT countIf(evaluado AND periodo = 'CRISIS') FROM s)
    UNION ALL SELECT 4.5, 'con contratista verificado en Croma (crisis)', (SELECT countIf(periodo = 'CRISIS' AND cobertura_contratista = 'AUDITADO') FROM s)
    UNION ALL SELECT 5, 'con al menos un hallazgo que suma puntos (crisis)', (SELECT countIf(periodo = 'CRISIS' AND score > 0) FROM s)
    UNION ALL SELECT 6, 'prioridad de revision alta: nivel CRITICO (crisis)', (SELECT countIf(periodo = 'CRISIS' AND nivel = 'CRITICO') FROM s)
    UNION ALL SELECT 7, 'se habria marcado en regimen ordinario: con hallazgo de procedimiento Ley 80 (crisis)',
        (SELECT uniqExact(h.id_contrato) FROM hallazgos_contrato AS h INNER JOIN (SELECT id_contrato FROM s WHERE periodo = 'CRISIS') AS k ON k.id_contrato = h.id_contrato
         WHERE h.corrida_id = (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AND h.tipo_regla = 'PROCEDIMIENTO_LEY80')
    UNION ALL SELECT 7.5, 'de ellos, en un regimen que exceptua el procedimiento (0 puntos)',
        (SELECT uniqExact(h.id_contrato) FROM hallazgos_contrato AS h INNER JOIN (SELECT id_contrato FROM s WHERE periodo = 'CRISIS') AS k ON k.id_contrato = h.id_contrato
         WHERE h.corrida_id = (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AND h.tipo_regla = 'PROCEDIMIENTO_LEY80' AND h.puntos = 0)
    UNION ALL SELECT 8, 'se habria marcado en regimen ordinario: nivel MEDIO o mas (crisis)', (SELECT countIf(periodo = 'CRISIS' AND nivel_ordinario IN ('CRITICO', 'ALTO', 'MEDIO')) FROM s)
    UNION ALL SELECT 9, 'con el regimen correcto: nivel MEDIO o mas (crisis)', (SELECT countIf(periodo = 'CRISIS' AND nivel IN ('CRITICO', 'ALTO', 'MEDIO')) FROM s)
)
ORDER BY o
