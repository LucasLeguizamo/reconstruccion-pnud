-- 44 · Resumen del delta entre la ultima corrida de auditoria y la anterior (v_auditoria_delta, ADR 0022). Una fila, tambien
-- sin corrida anterior (hay_anterior = 0, conteos en 0). La usan db/ciclo.sh (resumen del run), /auditoria y
-- /api/v1/contratos/auditoria/delta. contratistas_sin_auditar: contratistas con NIT de la crisis que Croma no verifico
-- (cobertura NO_AUDITADO; no significa limpios), con el mismo filtro que web/scripts/auditoria.ts nuevos.
WITH
    (SELECT max(ts) FROM auditoria_corridas) AS ts_act,
    (SELECT count() FROM auditoria_corridas WHERE ts < ts_act) > 0 AS hay
SELECT
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS corrida_actual,
    ts_act AS ts_actual,
    if(hay, (SELECT argMax(corrida_id, ts) FROM auditoria_corridas WHERE ts < ts_act), '') AS corrida_anterior,
    if(hay, toString((SELECT max(ts) FROM auditoria_corridas WHERE ts < ts_act)), '') AS ts_anterior,
    toUInt8(hay) AS hay_anterior,
    countIf(tipo = 'ENTRA_MEDIO_O_MAS') AS entran_medio_o_mas,
    countIf(tipo = 'SALE_MEDIO_O_MAS') AS salen_medio_o_mas,
    countIf(tipo IN ('ENTRA_MEDIO_O_MAS', 'SALE_MEDIO_O_MAS', 'CAMBIO_NIVEL')) AS cambios_nivel,
    countIf(critico_nuevo) AS criticos_nuevos,
    countIf(tipo = 'HALLAZGO_NUEVO') AS hallazgos_nuevos,
    countIf(tipo = 'HALLAZGO_DESAPARECIDO') AS hallazgos_desaparecidos,
    countIf(tipo = 'CONTRATISTA_AUDITADO') AS contratistas_auditados,
    (SELECT uniqExact(proveedor_id) FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND apto_linea_base
       AND proveedor_id NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')) AS contratistas_sin_auditar,
    (SELECT sum(valor) FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND apto_linea_base
       AND proveedor_id NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')) AS valor_sin_auditar
FROM v_auditoria_delta
