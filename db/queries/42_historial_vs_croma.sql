-- 42 · Validacion de proveedor_historial (SECOP Integrado, datos abiertos) contra los perfiles SECOP de Croma ya pagados
-- (croma_cache, secop/profile) como verdad de referencia (ADR 0015). Una fila por NIT con perfil de Croma de un contratista de
-- la crisis: mayor contrato previo y primer contrato segun cada fuente, y la decision de A15 y A22 con cada una (mismas reglas
-- que web/scripts/auditoria.ts: A15 mira el MAYOR contrato de la crisis del proveedor contra su mayor contrato previo; A22,
-- menos de aud_experiencia_min_anios entre el primer contrato y el decreto, o ninguno). coincide = las dos decisiones iguales.
-- Croma lee los 25 mayores contratos (value_with_additions); los datos abiertos, todos (valor_contrato, sin adiciones).
-- 0 creditos: solo lee la cache. Sin parametros de entrada.
WITH
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
toDate(pt['hist_crisis_desde']) AS corte,
toDate(pt['aud_fecha_decreto_desastre']) AS decreto,
(x -> if(match(x, '^[89][0-9]{9}$'), substring(x, 1, 9), x)) AS sin_dv,
perfil AS (
    SELECT sin_dv(JSONExtractString(response_json, 'document')) AS nit,
           toDate(nullIf(JSONExtractString(response_json, 'as_contractor', 'first_contract_date'), '')) AS croma_primero,
           arrayMax(arrayConcat([toInt64(0)], arrayMap(c -> toInt64(JSONExtractFloat(c, 'value_with_additions')),
               arrayFilter(c -> JSONExtractString(c, 'sign_date') != '' AND toDate(JSONExtractString(c, 'sign_date')) < corte,
                   JSONExtractArrayRaw(response_json, 'as_contractor', 'largest_contracts'))))) AS croma_mayor_previo
    FROM croma_cache FINAL WHERE endpoint = 'secop/profile' AND status_code = 200 AND JSONExtractBool(response_json, 'found')
),
crisis AS (
    SELECT sin_dv(proveedor_id) AS nit, any(proveedor) AS proveedor, max(valor) AS mayor_crisis, sum(valor) AS valor_crisis
    FROM v_contratos_std WHERE es_crisis AND persona_natural = 0 GROUP BY nit
),
h AS (SELECT nit, n_previos, mayor_previo, primer_contrato, n_descartados, max_descartado FROM proveedor_historial FINAL WHERE corte = corte)
SELECT p.nit AS nit, k.proveedor AS proveedor, k.mayor_crisis AS mayor_crisis,
       p.croma_mayor_previo AS croma_mayor_previo, h.mayor_previo AS abiertos_mayor_previo,
       if(p.croma_mayor_previo > 0, round(h.mayor_previo / p.croma_mayor_previo, 2), NULL) AS razon_mayor_previo,
       p.croma_primero AS croma_primer_contrato, h.primer_contrato AS abiertos_primer_contrato, h.n_previos AS abiertos_n_previos,
       h.n_descartados AS abiertos_descartados,
       p.croma_mayor_previo > 0 AND k.mayor_crisis > pn['aud_experiencia_multiplo'] * p.croma_mayor_previo AS croma_a15,
       h.mayor_previo > 0 AND k.mayor_crisis > pn['aud_experiencia_multiplo'] * h.mayor_previo AS abiertos_a15,
       p.croma_primero IS NULL OR dateDiff('day', p.croma_primero, decreto) / 365.25 < pn['aud_experiencia_min_anios'] AS croma_a22,
       h.n_previos = 0 OR dateDiff('day', h.primer_contrato, decreto) / 365.25 < pn['aud_experiencia_min_anios'] AS abiertos_a22,
       croma_a15 = abiertos_a15 AND croma_a22 = abiertos_a22 AS coincide
FROM perfil AS p
INNER JOIN crisis AS k ON k.nit = p.nit
LEFT JOIN h ON h.nit = p.nit
ORDER BY k.valor_crisis DESC
