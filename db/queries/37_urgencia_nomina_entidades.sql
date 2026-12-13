-- 37 · A30, POR ENTIDAD (PARAMETROS §21, ADR 0013): uso de la urgencia manifiesta para nomina de prestacion de servicios.
-- Por entidad: el mes de la crisis con mas contratos de urgencia de «Prestacion de servicios» frente a su promedio mensual en
-- los aud_nomina_base_meses meses previos a aud_inicio_crisis (promedio con piso 1, para que una entidad sin historial no
-- divida por cero). Dispara (cumple = 0) si el salto supera aud_nomina_salto_min veces y el mes tiene al menos
-- aud_nomina_min_contratos_mes contratos. No suma al score de ningun contrato. Una fila por entidad con algun contrato de
-- servicios por urgencia en la crisis. Sin parametros.
WITH
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
toStartOfMonth(toDate(pt['aud_inicio_crisis'])) AS mes_crisis,
addMonths(mes_crisis, -toInt32(pn['aud_nomina_base_meses'])) AS base_desde,
m AS (
    SELECT nit_entidad_std, any(entidad_std) AS entidad, toStartOfMonth(fecha_firma) AS mes, count() AS n, countIf(persona_natural = 1) AS n_pn
    FROM v_contratos_std
    WHERE es_urgencia AND tipo_de_contrato = 'Prestación de servicios' AND fecha_firma IS NOT NULL AND toDate(fecha_firma) >= base_desde
    GROUP BY nit_entidad_std, mes
)
SELECT 'A30' AS regla, nit_entidad_std, any(entidad) AS entidad,
       round(sumIf(n, mes < mes_crisis) / pn['aud_nomina_base_meses'], 2) AS promedio_mensual_base,
       maxIf(n, mes >= mes_crisis) AS max_mes_crisis, argMaxIf(mes, n, mes >= mes_crisis) AS mes_max,
       sumIf(n, mes >= mes_crisis) AS contratos_crisis, sumIf(n_pn, mes >= mes_crisis) AS de_personas_naturales,
       round(max_mes_crisis / greatest(promedio_mensual_base, 1), 1) AS salto, pn['aud_nomina_salto_min'] AS umbral,
       NOT (salto > umbral AND max_mes_crisis >= pn['aud_nomina_min_contratos_mes']) AS cumple,
       if(cumple, '', concat('Indicador, no es prueba de un incumplimiento: ', toString(max_mes_crisis), ' contratos de prestacion de servicios por urgencia en ',
          toString(mes_max), ' frente a un promedio de ', toString(promedio_mensual_base), ' por mes en los ', toString(pn['aud_nomina_base_meses']),
          ' meses previos (', toString(salto), ' veces; umbral ', toString(umbral), '); ', toString(de_personas_naturales), ' de ', toString(contratos_crisis),
          ' con personas naturales. La urgencia es para conjurar la crisis (Ley 80 art. 42), no para la nomina de la entidad')) AS condicion
FROM m
GROUP BY nit_entidad_std
HAVING contratos_crisis > 0
ORDER BY cumple, salto DESC
