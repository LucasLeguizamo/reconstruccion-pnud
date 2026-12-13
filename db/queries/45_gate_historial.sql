-- 45 · S10 historial en la compuerta (PARAMETROS §5, ADR 0026 y 0033): cuantos contratistas de la crisis pedirian segunda
-- firma si hoy se les asignara en la emergencia, porque algun contrato suyo en SECOP (v_score_contrato, ultima corrida)
-- tiene nivel >= gate_historial_nivel_min o una regla de gate_historial_reglas_firma (A32: persona natural con contrato de
-- cuantia atipica, que pide la firma sin importar el nivel). Una fila. Sin PII (Ley 1581, ADR 0024): solo conteos y, como
-- ejemplo, el contrato, su nivel, su score, sus reglas y su valor; nunca NIT, cedula ni nombre. La usan /auditoria y verificar.sh.
-- Clave del contratista: la misma de web/lib/libro.ts leerHistorial (NIT sin digito de verificacion; PN-hash tal cual).
-- Parametros: {emergencia_id:String} (de donde se leen gate_historial_*; '*' o una emergencia con override).
WITH
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
     WHERE clave = 'gate_historial_nivel_min') AS p_nivel,
    -- misma lectura que reglasFirma() en web/lib/compuerta.ts: codigos separados por coma; vacio = ninguna
    arrayFilter(x -> x != '', splitByRegexp('[,; ]+', upper(ifNull((SELECT valor_txt FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
     WHERE clave = 'gate_historial_reglas_firma'), '')))) AS p_reglas,
    ['SIN_HALLAZGOS', 'BAJO', 'MEDIO', 'ALTO', 'CRITICO'] AS orden,
    -- un nivel que no esta en la lista cuenta como BAJO: falla cerrado, igual que la compuerta
    if(indexOf(orden, p_nivel) = 0, 2, indexOf(orden, p_nivel)) AS p_rango,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))
     WHERE clave = concat('aud_nivel_', lower(p_nivel), '_min')) AS p_corte,
    por_contratista AS (
        SELECT if(startsWith(proveedor_id, 'PN-') OR NOT match(proveedor_id, '^[89][0-9]{9}$'), proveedor_id, substring(proveedor_id, 1, 9)) AS clave,
               max(periodo = 'CRISIS') AS en_crisis, max(persona_natural_efectiva) AS pn,
               argMax(id_contrato, (score, id_contrato)) AS peor_contrato, max(score) AS peor_score,
               argMax(nivel, (score, id_contrato)) AS peor_nivel, argMax(reglas, (score, id_contrato)) AS peor_reglas,
               countIf(indexOf(orden, nivel) >= p_rango) AS por_nivel,
               countIf(hasAny(reglas, p_reglas)) AS por_regla,
               countIf(indexOf(orden, nivel) >= p_rango OR hasAny(reglas, p_reglas)) AS sobre_umbral,
               -- el contrato que la compuerta cita cuando solo dispara por regla (ADR 0033)
               argMaxIf((score, id_contrato, nivel, reglas, toInt64(valor)), (score, id_contrato), hasAny(reglas, p_reglas)) AS regla_contrato
        FROM v_score_contrato WHERE proveedor_id != '' GROUP BY clave
    )
SELECT
    p_nivel AS nivel_min, p_corte AS corte, p_reglas AS reglas_firma, (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS corrida_id,
    countIf(en_crisis) AS contratistas_crisis,
    countIf(en_crisis AND sobre_umbral > 0) AS contratistas_s10,
    countIf(en_crisis AND por_nivel > 0) AS contratistas_s10_nivel,
    -- los que piden la firma solo por una regla de gate_historial_reglas_firma (sin un contrato en el nivel)
    countIf(en_crisis AND por_nivel = 0 AND por_regla > 0) AS contratistas_s10_regla,
    countIf(en_crisis AND sobre_umbral > 0 AND pn = 1) AS personas_naturales_s10,
    sumIf(sobre_umbral, en_crisis) AS contratos_s10,
    arraySlice(arrayMap(x -> concat('historial: ', x.2, ' ', x.3, ' ', toString(x.1), if(empty(x.4), '', concat(' (', arrayStringConcat(x.4, ', '), ')'))),
               arrayReverseSort(groupArrayIf((peor_score, peor_contrato, peor_nivel, peor_reglas), en_crisis AND por_nivel > 0))), 1, 5) AS ejemplos,
    -- contrato, nivel, score, reglas y valor (en millones de COP); nunca el documento ni el nombre
    arraySlice(arrayMap(x -> concat('historial: ', x.2, ' ', x.3, ' ', toString(x.1), ' (', arrayStringConcat(x.4, ', '), '), valor $',
                                    if(intDiv(x.5, 1000000) >= 1000,
                                       concat(toString(intDiv(x.5, 1000000000)), '.', leftPad(toString(intDiv(x.5, 1000000) % 1000), 3, '0')),
                                       toString(intDiv(x.5, 1000000))), ' M'),
               arrayReverseSort(x -> x.5, groupArrayIf(regla_contrato, en_crisis AND por_nivel = 0 AND por_regla > 0))), 1, 5) AS ejemplos_regla
FROM por_contratista
