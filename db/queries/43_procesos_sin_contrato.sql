-- 43 · A23, proceso sin contrato publicado, POR PROCESO (PARAMETROS §21 ampliacion, ADR 0016, HISTORICO §12). Habilitada sin
-- creditos: un proceso de la crisis (v_procesos_std, desde hist_crisis_desde) de una entidad del SNGRD o del fondo del sismo,
-- que espera contrato (compra o convenio; no transferencia, no solicitud de informacion, no cancelado ni borrador), publicado
-- hace al menos aud_proceso_sin_contrato_dias, sin contrato en SECOP II (contratos_observados, cruce exacto
-- id_portafolio = proceso_de_compra). CONDICIONADA: es una razon para revisar la publicidad (Ley 1150 art. 13 inc. 2; Decreto
-- 1082 art. 2.2.1.1.1.7.1, publicar dentro de los 3 dias de expedido), no prueba que el contrato no exista: puede estar como
-- documento del proceso o no haberse firmado. No suma al score de ningun contrato (un proceso sin contrato no tiene fila en
-- contratos_observados): la vista por entidad es A29 (query 36). relacion_sismo dice si el proceso es del sismo, de otra
-- emergencia (p. ej. Frente Frio) o no lo dice. Una fila por proceso, de mayor a menor precio base. Sin parametros de entrada.
WITH
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
toInt32(pn['aud_proceso_sin_contrato_dias']) AS dias_min
SELECT 'A23' AS regla, id_proceso, id_portafolio, nit_entidad, entidad, unidad_contratacion, regimen, clase_gasto, relacion_sismo,
       toDate(fecha_publicacion) AS publicado, dias_publicado, estado_procedimiento, precio_base, url,
       left(descripcion, 300) AS descripcion,
       concat('Razon para revisar (publicidad): proceso «', estado_procedimiento, '» publicado el ', toString(toDate(fecha_publicacion)),
              ' (hace ', toString(dias_publicado), ' dias, umbral ', toString(dias_min), ') por $', cop(precio_base),
              ' de precio base, sin contrato en SECOP II (', clase_gasto, ', ', relacion_sismo,
              '). No encontramos el contrato electronico; puede estar como documento del proceso') AS condicion
FROM v_procesos_std
WHERE ambito_proceso IN ('SNGRD', 'FONDO_SISMO') AND es_crisis AND sin_contrato AND dias_publicado >= dias_min
ORDER BY precio_base DESC
