-- Experiencia previa de los contratistas (A15 y A22, ADR 0015), paso 1 de 3: los NIT de los contratos de la crisis
-- (v_contratos_std.es_crisis, proveedores con NIT), en lotes de {lote:UInt32}. Una fila por lote: el Array de NIT que se
-- pasa a historial_lote.sql. NIT sin DV: un NIT de persona juridica publicado con 10 digitos (8 o 9 + 8 digitos + DV) pierde
-- el ultimo. Con {solo_nuevos:UInt8} = 1 solo los NIT que todavia no tienen fila para el corte (db/ciclo.sh y el cron, ADR
-- 0022): los contratos previos a la crisis no cambian, asi que un NIT ya leido no se vuelve a pedir.
-- La corren db/ingesta_historial_proveedor.sh y el cron de Vercel (web/lib/ciclo, ADR 0032).
SELECT groupArray(nit)
FROM (
  SELECT nit, row_number() OVER (ORDER BY nit) - 1 AS i
  FROM (SELECT DISTINCT if(match(proveedor_id, '^[89][0-9]{9}$'), substring(proveedor_id, 1, 9), proveedor_id) AS nit
        FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 AND match(proveedor_id, '^[0-9]{5,10}$'))
  WHERE NOT {solo_nuevos:UInt8} OR nit NOT IN (SELECT nit FROM proveedor_historial FINAL WHERE corte = toDate((SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde')))
)
WHERE throwIf(NOT match((SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'), '^[0-9]{4}-[0-9]{2}-[0-9]{2}$')
           OR (SELECT count() FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_valor_absurdo_cop') = 0
           OR (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_estados_sin_experiencia') = '', 'faltan parametros de §20: aplicar db/schema.sql') = 0
GROUP BY intDiv(i, {lote:UInt32})
ORDER BY intDiv(i, {lote:UInt32});
