-- 22 · La plata del FNGRD para el sismo (ADR 0018, docs/HISTORICO.md §11). El FNGRD no contrata el sismo en SECOP:
-- transfiere a un FIC por territorio. Por FIC: actos, valor transferido (suma de actos), lo que la ultima resolucion
-- declara que suma el FIC y el control (CUADRA si la diferencia es 0), actos cargados al rubro de la subcuenta SISMO 2026
-- y actos sin rubro citado. La fila TOTAL trae ademas los contratos del FNGRD, Fiduprevisora
-- como su vocera y la UNGRD (hist_sngrd_nits) marcados del sismo en SECOP II.
SELECT
    if(grouping(territorio) = 1, 'TOTAL', territorio) AS territorio_o_total,
    if(grouping(territorio) = 1, '', any(fic)) AS fic,
    count() AS actos,
    sum(valor) AS transferido_cop,
    if(grouping(territorio) = 1, NULL, argMaxIf(acumulado_declarado, fecha, acumulado_declarado IS NOT NULL)) AS declarado_cop,
    transferido_cop - declarado_cop AS diferencia_cop,
    multiIf(grouping(territorio) = 1, '', diferencia_cop = 0, 'CUADRA', 'NO CUADRA') AS control,
    countIf(rubro ILIKE '%SISMO%') AS actos_subcuenta_sismo,
    countIf(rubro = '') AS actos_sin_rubro_citado,
    min(fecha) AS primer_acto,
    max(fecha) AS ultimo_acto,
    if(grouping(territorio) = 1, (
        SELECT count() FROM v_contratos_std
        WHERE match(toString(nit_entidad_std), (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits'))
          AND crisis_estado IN ('CONFIRMADO', 'CANDIDATO')), NULL) AS contratos_sngrd_sismo_secop
FROM transferencias_fngrd FINAL
GROUP BY territorio WITH ROLLUP
ORDER BY grouping(territorio), transferido_cop DESC
