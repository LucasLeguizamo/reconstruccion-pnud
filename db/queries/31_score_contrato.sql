-- 31 · Score de auditoria por contrato con su desglose (v_score_contrato, ultima corrida; ADR 0010, PARAMETROS §21).
-- score = least(Σ desglose.puntos, aud_score_tope); score_ordinario = lo mismo con la Ley 80 aplicada tambien al regimen
-- especial (analisis ingenuo). Parametros: {id_contrato:String} ('' = todos), {periodo:String} ('' = todos; CRISIS,
-- PRE_CRISIS, OTRO), {limite:UInt32}. Orden: score, luego valor.
SELECT id_contrato, url, entidad, departamento, proveedor_id, proveedor, tipo_de_contrato, rubro_sugerido, toDate(fecha_firma) AS fecha_firma,
       valor, periodo, crisis_estado, regimen, score, nivel, score_ordinario, nivel_ordinario, puntos_brutos, n_hallazgos, reglas, desglose
FROM v_score_contrato
WHERE ({id_contrato:String} = '' OR id_contrato = {id_contrato:String})
  AND ({periodo:String} = '' OR periodo = {periodo:String})
ORDER BY score DESC, valor DESC
LIMIT {limite:UInt32}
