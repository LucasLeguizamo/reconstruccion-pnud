-- 36 · A29, principio de publicidad POR ENTIDAD: procesos publicados contra contratos publicados (PARAMETROS §21 ampliacion,
-- ADR 0016, HISTORICO §12). Antes decia «el fondo no aparece contratando»; los procesos de SECOP II (p6dx-8zbt) muestran que
-- si publica procesos: lo que no aparece son los contratos. Por entidad del SNGRD o fondo del sismo (v_procesos_std,
-- ambito_proceso SNGRD o FONDO_SISMO; las unidades AJENO de la fiduciaria quedan fuera):
--   vencidos      procesos de la crisis (desde hist_crisis_desde) que esperan contrato (compra o convenio, no cancelados) y se
--                 publicaron hace al menos aud_proceso_sin_contrato_dias (p95 del rezago proceso -> firma en el historico: 23)
--   n_sin_contrato de esos, los que no tienen contrato en contratos_observados (cruce exacto id_portafolio = proceso_de_compra)
--   tasa_pre      la misma tasa antes de la crisis (desde hist_linea_base_desde): dice si la brecha es de la crisis o de siempre
-- Las transferencias (giro de recursos o bienes a otra entidad, hist_proceso_transferencia_patron) se cuentan aparte y no
-- entran al denominador: no terminan en un contrato con un particular. Su monto por territorio lo audita PR #38 (resoluciones
-- de la UNGRD); aqui solo se separan. cumple = 0 si tasa_crisis > aud_publicidad_max_sin_contrato: es una razon para revisar
-- (NORMATIVA §7.8), no prueba que el contrato no exista. El contrato puede estar como documento del proceso y no como contrato
-- electronico: la muestra de Croma (HISTORICO §12) lo verifica. Ley 1150 art. 13 inc. 2 (mod. Ley 2195 art. 53): el regimen
-- especial publica la actividad contractual pre, contractual y poscontractual. No suma al score de ningun contrato.
-- Una fila por entidad con algun proceso en la crisis, cumpla o no. Sin parametros de entrada.
WITH
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
toInt32(pn['aud_proceso_sin_contrato_dias']) AS dias_min
SELECT 'A29' AS regla, nit_entidad, any(entidad) AS entidad,
       countIf(es_crisis) AS procesos_crisis,
       countIf(es_crisis AND espera_contrato AND dias_publicado >= dias_min) AS vencidos,
       countIf(es_crisis AND sin_contrato AND dias_publicado >= dias_min) AS n_sin_contrato,
       sumIf(precio_base, es_crisis AND sin_contrato AND dias_publicado >= dias_min) AS precio_base_sin_contrato,
       countIf(es_crisis AND espera_contrato AND dias_publicado < dias_min) AS en_plazo,
       countIf(es_crisis AND clase_gasto = 'TRANSFERENCIA') AS transferencias,
       sumIf(precio_base, es_crisis AND clase_gasto = 'TRANSFERENCIA') AS precio_base_transferencias,
       countIf(es_crisis AND relacion_sismo IN ('SISMO', 'FONDO_SISMO')) AS procesos_sismo,
       countIf(NOT es_crisis AND espera_contrato) AS vencidos_pre,
       countIf(NOT es_crisis AND sin_contrato) AS n_sin_contrato_pre,
       if(vencidos = 0, NULL, round(n_sin_contrato / vencidos, 4)) AS tasa_crisis,
       if(vencidos_pre = 0, NULL, round(n_sin_contrato_pre / vencidos_pre, 4)) AS tasa_pre,
       pn['aud_publicidad_max_sin_contrato'] AS umbral,
       vencidos = 0 OR tasa_crisis <= umbral AS cumple,
       if(cumple, '', concat('Razon para revisar (publicidad, Ley 1150 art. 13 inc. 2): de ', toString(vencidos),
          ' procesos de compra o convenio publicados desde el inicio de la crisis hace ', toString(dias_min), ' dias o mas, ',
          toString(n_sin_contrato), ' (', toString(round(tasa_crisis * 100, 1)), ' %) no tienen contrato en SECOP II, por $',
          cop(precio_base_sin_contrato), ' de precio base. ',
          if(vencidos_pre = 0, 'Sin procesos antes de la crisis para comparar',
             concat('Antes de la crisis la tasa era ', toString(round(tasa_pre * 100, 1)), ' % (', toString(n_sin_contrato_pre), ' de ', toString(vencidos_pre), ')',
                    if(tasa_pre > umbral, ': la brecha es de siempre, no de la crisis', ''))),
          '. Transferencias aparte: ', toString(transferencias), ' por $', cop(precio_base_transferencias),
          '. No encontramos el contrato electronico; puede estar como documento del proceso')) AS condicion
FROM v_procesos_std
WHERE ambito_proceso IN ('SNGRD', 'FONDO_SISMO')
GROUP BY nit_entidad
HAVING procesos_crisis > 0
ORDER BY cumple, n_sin_contrato DESC, procesos_crisis DESC
