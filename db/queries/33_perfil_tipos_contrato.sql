-- 33 · Perfil de lo contratado por urgencia: crisis del sismo frente a la linea base pre-crisis (v_contratos_std, PR #30).
-- Por periodo y tipo de contrato: contratos, valor, mediana, % del valor del periodo, persona natural, rubro OTRO, ejecucion
-- (facturado y pagado sobre valor) y estado. Bandas de cuantia en SMMLV (aud_smmlv_cop, aud_menor_cuantia_max_smmlv §21).
-- Parametro: {dimension:String} = tipo | rubro | departamento | estado.
WITH (SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
      FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn
SELECT periodo,
       multiIf({dimension:String} = 'rubro', rubro_sugerido, {dimension:String} = 'departamento', departamento_std_nombre,
               {dimension:String} = 'estado', estado_grupo, tipo_de_contrato) AS categoria,
       count() AS contratos, sum(valor) AS valor_total, toInt64(quantileExact(0.5)(valor)) AS mediana,
       round(100 * sum(valor) / sum(sum(valor)) OVER (PARTITION BY periodo), 1) AS pct_valor_periodo,
       round(100 * avg(persona_natural), 1) AS pct_persona_natural,
       round(100 * countIf(rubro_sugerido = 'OTRO') / count(), 1) AS pct_rubro_otro,
       round(100 * sum(valor_facturado) / greatest(sum(valor), 1), 1) AS pct_facturado,
       round(100 * sum(valor_pagado) / greatest(sum(valor), 1), 1) AS pct_pagado,
       countIf(valor > pn['aud_menor_cuantia_max_smmlv'] * pn['aud_smmlv_cop']) AS sobre_menor_cuantia
FROM v_contratos_std
WHERE periodo IN ('CRISIS', 'PRE_CRISIS') AND apto_linea_base AND es_urgencia
GROUP BY periodo, categoria
ORDER BY periodo, valor_total DESC
