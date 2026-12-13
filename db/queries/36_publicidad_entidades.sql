-- 36 · A29, principio de publicidad POR ENTIDAD (PARAMETROS §21, ADR 0010): entidades que contratan por el regimen especial
-- (v_contratos_std.regimen = ESPECIAL_DESASTRE, Ley 1523 art. 66) y no tienen en SECOP II ningun contrato del sismo con
-- fecha: firmado desde aud_inicio_crisis o con un objeto que menciona el sismo (aud_objeto_palabras_sismo). El regimen
-- especial tambien esta obligado a publicar (Ley 1150 art. 13 inc. 2, mod. Ley 2195 art. 53). No suma al score de ningun
-- contrato: es un hallazgo de la entidad. Una fila por entidad, incumpla o no (cumple = 0 es el hallazgo). Sin parametros.
WITH
(SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
splitByChar(',', pt['aud_objeto_palabras_sismo']) AS palabras_sismo
SELECT 'A29' AS regla, nit_entidad_std, any(entidad_std) AS entidad, count() AS contratos, countIf(fecha_firma IS NULL) AS sin_fecha,
       countIf(fecha_firma IS NOT NULL AND toDate(fecha_firma) >= toDate(pt['aud_inicio_crisis'])) AS firmados_en_la_crisis,
       countIf(multiSearchAnyCaseInsensitiveUTF8(objeto, palabras_sismo)) AS mencionan_sismo,
       countIf(fecha_firma IS NOT NULL AND (toDate(fecha_firma) >= toDate(pt['aud_inicio_crisis']) OR multiSearchAnyCaseInsensitiveUTF8(objeto, palabras_sismo))) AS del_sismo_con_fecha,
       toDate(max(fecha_firma)) AS ultimo_firmado, del_sismo_con_fecha > 0 AS cumple,
       if(cumple, '', concat('Ningun contrato del sismo publicado con fecha en SECOP II: ', toString(contratos), ' contratos del regimen especial, ',
          toString(sin_fecha), ' sin fecha, ultimo firmado ', ifNull(toString(ultimo_firmado), 'nunca'),
          '. Ley 1150 art. 13 inc. 2 (mod. Ley 2195 art. 53): el regimen especial tambien publica en SECOP II')) AS condicion
FROM v_contratos_std
WHERE regimen = 'ESPECIAL_DESASTRE'
GROUP BY nit_entidad_std
ORDER BY cumple, contratos DESC
