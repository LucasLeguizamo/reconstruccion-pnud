-- 30 · Criterios de auditoria de contratos A1-A32 (A20, A23-A26 reservadas: PENDIENTE, sin consulta; A14 es por linea de compra, query 41; A29 y A30 son de entidad, queries 36 y 37) (PARAMETROS §21, ADR 0010). Una fila por contrato x regla INCUMPLIDA,
-- con la condicion en texto legible, el numero observado, el umbral, la severidad, el tipo de regla y los puntos.
-- Regimen del contrato: v_contratos_std.regimen (PR #30, NORMATIVA §7): ESPECIAL_DESASTRE (SNGRD, Ley 1523 art. 66, derecho
-- privado), URGENCIA_MANIFIESTA_DL1420 (urgencia del ambito del sismo que el DL 1420 da por comprobada),
-- URGENCIA_MANIFIESTA_ORDINARIA u ORDINARIO. Las reglas PROCEDIMIENTO_LEY80 no suman en ESPECIAL_DESASTRE ni en
-- URGENCIA_MANIFIESTA_DL1420 y se registran con 0 puntos (A18, contratacion directa por encima de la menor cuantia, tampoco
-- suma en urgencia ordinaria: es causal legal de contratacion directa, Ley 1150 art. 2 num. 4 lit. a). Las reglas que miden
-- contra la linea base o los umbrales de C1-C4 (A3, A5-A10) solo miran contratos de urgencia (es_urgencia), la poblacion
-- con que se calibraron (ADR 0009). Las reglas CONDICIONADA son indicadores. (puntos_ordinario dice cuanto sumarian en
-- un analisis ingenuo): el contraste entre score y score_ordinario es el resultado. Sin parametros de entrada:
-- evalua todo contratos_observados (via v_contratos_std) con los parametros vigentes de la pseudo-emergencia 'auditoria'.
-- db/auditoria/correr.sh la envuelve y la guarda en hallazgos_contrato con su corrida_id; la suma de puntos por contrato
-- es el score de v_score_contrato. A14 (precio unitario contra el AMP de CCE) no es por contrato: query 41, tabla hallazgos_precio.
-- A15/A22: senales de Croma si el proveedor tiene perfil; si no, proveedor_historial (datos abiertos, ADR 0015).
-- Las tablas chicas entran como Map escalar y la linea base por JOIN de una sola fila por codigo
-- (clickhouse-best-practices query-join-consider-alternatives, query-join-filter-before).
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
(SELECT CAST((groupArray(clave), groupArray(toFloat64(valor_num))), 'Map(String, Float64)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pn,
(SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
 FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
toDate(pt['aud_fecha_decreto_desastre']) + 1 AS desastre_desde,
addMonths(desastre_desde, toInt32(pn['aud_vigencia_desastre_meses'])) AS vigencia_fin,
addMonths(vigencia_fin, toInt32(pn['aud_prorroga_desastre_meses'])) AS prorroga_fin,
splitByChar(',', pt['aud_objeto_palabras_emergencia']) AS palabras,
splitByChar(',', pt['aud_objeto_palabras_sismo']) AS palabras_sismo,
-- año de renovacion exigible a una fecha (Codigo de Comercio art. 33: se renueva a mas tardar el 31 de marzo)
(f -> if(toMonth(f) > 3, toYear(f), toYear(f) - 1)) AS anio_exig,
c AS (SELECT * FROM v_contratos_std),
cu AS (SELECT * FROM c WHERE es_urgencia),
-- A1: adiciones. added_value de Croma = valor del contrato tras cada modificacion; adicion = final - min reportado (cota inferior).
mods AS (
    SELECT id_contrato, countIf(id_modificacion != '') AS n_mod,
           minIf(valor_reportado, id_modificacion != '' AND valor_reportado > 0) AS v_min,
           maxIf(valor_reportado, id_modificacion != '') AS v_max
    FROM contratos_modificaciones FINAL GROUP BY id_contrato
),
-- A8: concentracion por entidad y ano (misma definicion que C2).
ent AS (SELECT nit_entidad_std, toYear(fecha_ref) AS anio, sum(valor) AS total, count() AS n FROM c WHERE apto_linea_base GROUP BY nit_entidad_std, anio),
prov AS (SELECT nit_entidad_std, toYear(fecha_ref) AS anio, proveedor_nit_std AS proveedor_id, sum(valor) AS suma, count() AS n_prov FROM c WHERE apto_linea_base GROUP BY nit_entidad_std, anio, proveedor_id),
conc AS (
    SELECT p.nit_entidad_std AS nit_entidad_std, p.anio AS anio, p.proveedor_id AS proveedor_id, p.suma / e.total AS part, p.suma AS suma, e.total AS total, p.n_prov AS n_prov, e.n AS n
    FROM prov AS p INNER JOIN ent AS e ON e.nit_entidad_std = p.nit_entidad_std AND e.anio = p.anio
    WHERE e.n >= pn['oc_concentracion_min_contratos'] AND p.suma > pn['oc_concentracion'] * e.total
),
-- A9/A10: linea base PRE_CRISIS nacional (v_linea_base_unspsc). UNSPSC de 8 digitos si alcanza, si no la clase de 6.
lb AS (
    SELECT nivel, codigo, n, p50, p99, multiIf(pn['aud_monto_percentil'] >= 0.99, p99, pn['aud_monto_percentil'] >= 0.95, p95, p90) AS pq
    FROM v_linea_base_unspsc
    WHERE periodo = 'PRE_CRISIS' AND region = 'NAL' AND nivel IN ('UNSPSC', 'CLASE') AND suficiente AND n >= pn['oc_monto_min_n']
),
monto AS (
    SELECT c.id_contrato AS id_contrato, c.valor AS valor,
           if(u.n > 0, 'UNSPSC', 'CLASE') AS nivel, if(u.n > 0, c.unspsc, c.unspsc_clase) AS codigo,
           if(u.n > 0, u.n, k.n) AS n, if(u.n > 0, u.p50, k.p50) AS p50, if(u.n > 0, u.pq, k.pq) AS pq,
           if(u.n > 0, u.p99, k.p99) AS p99, greatest(pn['oc_monto_multiplo'] * p50, toFloat64(p99)) AS corte_a9
    FROM c
    LEFT JOIN (SELECT * FROM lb WHERE nivel = 'UNSPSC') AS u ON u.codigo = c.unspsc
    LEFT JOIN (SELECT * FROM lb WHERE nivel = 'CLASE') AS k ON k.codigo = c.unspsc_clase
    WHERE c.apto_linea_base AND (u.n > 0 OR k.n > 0)
),
-- A11/A12: proveedores auditados con Croma (web/scripts/auditoria.ts, emergencia 'auditoria'), ultima evaluacion.
pa AS (SELECT nit, evaluacion_id, fecha_matricula, toString(estado_rues) AS estado_rues, ultimo_anio_renovado, toDate(ts) AS fecha_eval FROM proveedores FINAL WHERE emergencia_id = 'auditoria'),
sen AS (
    SELECT s.nit AS nit, s.codigo AS codigo, s.detalle AS detalle, s.valor AS valor, s.croma_endpoint AS endpoint
    FROM proveedor_senales AS s INNER JOIN pa ON pa.nit = s.nit AND pa.evaluacion_id = s.evaluacion_id
    WHERE s.emergencia_id = 'auditoria' AND s.disparada = 1
),
san AS (SELECT nit, any(detalle) AS detalle, any(endpoint) AS endpoint FROM sen WHERE codigo = 'S8' GROUP BY nit),
-- A11 de la persona natural de A32 (ADR 0031): ultima consulta de antecedentes por su documento (pn_antecedentes, interna). El
-- texto dice «el contratista»; ni el documento ni el nombre estan en la tabla.
pn_ant AS (SELECT proveedor_id, argMax(antecedentes, ts) AS n, argMax(detalle, ts) AS detalle, argMax(croma_endpoint, ts) AS endpoint
           FROM pn_antecedentes GROUP BY proveedor_id),
-- A17: activos totales del ultimo balance en RUES (croma_cache, rues/entity-by-nit) frente a lo adjudicado en la crisis.
-- RUES: el año de los estados financieros es el de la RENOVACION y reporta el año fiscal anterior. A17/A27 usan el patrimonio.
activos AS (
    SELECT doc, argMax(toInt64(JSONExtractInt(f, 'equity')), JSONExtractString(f, 'year')) AS activos, max(JSONExtractString(f, 'year')) AS anio
    FROM (SELECT JSONExtractString(request_json, 'document_number') AS doc, arrayJoin(JSONExtractArrayRaw(response_json, 'financials')) AS f
          FROM croma_cache FINAL WHERE endpoint = 'rues/entity-by-nit' AND status_code = 200)
    GROUP BY doc
),
cap AS (
    SELECT p.proveedor_id AS nit, p.adjudicado AS adjudicado, a.activos AS activos, a.anio AS anio
    FROM (SELECT proveedor_id, sum(valor) AS adjudicado FROM c WHERE es_crisis AND apto_linea_base GROUP BY proveedor_id) AS p
    INNER JOIN pa ON pa.nit = p.proveedor_id
    INNER JOIN activos AS a ON a.doc = if(match(replaceRegexpAll(p.proveedor_id, '[.\\- ]', ''), '^[89][0-9]{9}$'), substring(replaceRegexpAll(p.proveedor_id, '[.\\- ]', ''), 1, 9), p.proveedor_id)
    WHERE a.activos > 0 AND p.adjudicado > pn['aud_capacidad_multiplo'] * a.activos
),
-- Evidencia vencida (ADR 0025, aud_evidencia_vigencia_meses): el dato de RUES que sostiene A17/A27 o A21 esta lejos en el tiempo del
-- contrato. A17/A27: el patrimonio es el del cierre del año fiscal anterior a la renovacion (31-dic del año de renovacion - 1) y se
-- compara con un contrato firmado mas de N meses despues. A21: el estado de la matricula (CANCELADA, etc.) es el de la consulta a RUES;
-- no dice nada de un contrato firmado mas de N meses antes. El año de la ultima renovacion NO vence: «renovada por ultima vez para 2013»
-- era cierto en 2025 igual que hoy, solo cuenta la fecha de la firma para el año exigible. Una fila por contrato y grupo (CAP o A21).
venc AS (
    SELECT c.id_contrato AS id_contrato, 'CAP' AS grupo, makeDate(toUInt16OrZero(k.anio) - 1, 12, 31) AS fecha_evidencia,
           abs(dateDiff('month', fecha_evidencia, ifNull(toDate(c.fecha_firma), toDate(pt['aud_fecha_decreto_desastre'])))) AS meses
    FROM c INNER JOIN cap AS k ON k.nit = c.proveedor_id
    WHERE c.es_crisis AND meses > pn['aud_evidencia_vigencia_meses']
    UNION ALL
    SELECT c.id_contrato, 'A21', p.fecha_eval, abs(dateDiff('month', ifNull(toDate(c.fecha_firma), today()), p.fecha_eval))
    FROM c INNER JOIN pa AS p ON p.nit = c.proveedor_id
    WHERE p.estado_rues NOT IN ('', 'NO_APLICA') AND NOT startsWith(p.estado_rues, 'ACTIVA')
      AND NOT (p.ultimo_anio_renovado < anio_exig(ifNull(toDate(c.fecha_firma), today())))
      AND abs(dateDiff('month', ifNull(toDate(c.fecha_firma), today()), p.fecha_eval)) > pn['aud_evidencia_vigencia_meses']
),
-- A28: proceso de insolvencia activo (Ley 1116 de 2006) segun Supersociedades (croma_cache).
insol AS (
    SELECT JSONExtractString(r, 'document_number') AS doc, JSONExtractString(r, 'process') AS proceso, JSONExtractString(r, 'admission_date') AS desde,
           JSONExtractString(r, 'stage') AS etapa
    -- con el sobre {data: ...} (cargar_croma.sh) o sin el (consultar(), web/scripts/auditoria.ts reputacion)
    FROM (SELECT arrayJoin(if(JSONHas(response_json, 'data'), JSONExtractArrayRaw(response_json, 'data', 'results'), JSONExtractArrayRaw(response_json, 'results'))) AS r FROM croma_cache FINAL
          WHERE endpoint = 'supersociedades/insolvency-processes-search' AND status_code = 200)
    WHERE JSONExtractBool(r, 'active')
),
-- A15/A22 sin perfil de Croma: historial del proveedor en SECOP I y II con datos abiertos (proveedor_historial, SECOP Integrado
-- rpmr-utcd, db/ingesta_historial_proveedor.sh; ADR 0015). Solo para contratos de la crisis cuyo proveedor no esta en pa.
ph AS (
    SELECT c.id_contrato AS id_contrato, c.url AS url, c.proveedor_id AS proveedor_id, c.valor AS valor,
           match(upper(c.proveedor), '^(UNION|UNIÓN|UT |CONSORCIO)') AS asociativa,
           h.n_previos AS n_previos, h.mayor_previo AS mayor_previo, h.mayor_previo_id AS mayor_previo_id, h.mayor_previo_fecha AS mayor_previo_fecha,
           h.primer_contrato AS primer_contrato, h.n_descartados AS n_descartados, h.max_descartado AS max_descartado, h.fuente AS fuente,
           dateDiff('day', h.primer_contrato, toDate(pt['aud_fecha_decreto_desastre'])) / 365.25 AS anios
    FROM c INNER JOIN (SELECT * FROM proveedor_historial FINAL WHERE corte = toDate(pt['hist_crisis_desde'])) AS h ON h.nit = c.proveedor_nit_std
    WHERE c.es_crisis AND c.persona_natural = 0 AND c.proveedor_id NOT IN (SELECT nit FROM pa) AND c.proveedor_nit_std NOT IN (SELECT nit FROM pa)
),
h AS (
    SELECT 'A1' AS regla, c.id_contrato AS id_contrato, c.url AS url,
           concat('Adiciones por al menos $', cop(greatest(m.v_max, c.valor) - m.v_min), ' sobre un valor inicial de $', cop(m.v_min), ' (',
                  toString(round(100 * (greatest(m.v_max, c.valor) - m.v_min) / m.v_min)), ' %; tope ', toString(round(100 * pn['aud_adicion_max'])),
                  ' %, Ley 80 art. 40) en ', toString(m.n_mod), ' modificaciones de SECOP',
                  if(c.es_crisis AND multiSearchAnyCaseInsensitiveUTF8(c.objeto, palabras_sismo),
                     '. Objeto con conexidad con el sismo: el Decreto 1420 de 2026 permite superar el 50 %; revisar el soporte', '')) AS condicion,
           (greatest(m.v_max, c.valor) - m.v_min) / m.v_min AS valor_observado, pn['aud_adicion_max'] AS umbral, 'ratio' AS unidad,
           'CROMA:secop_modifications_search' AS fuente
    FROM c INNER JOIN mods AS m ON m.id_contrato = c.id_contrato
    WHERE m.v_min > 0 AND (greatest(m.v_max, c.valor) - m.v_min) > pn['aud_adicion_max'] * m.v_min

    UNION ALL
    SELECT 'A2', id_contrato, url,
           concat(if(valor = 0, 'Publicado con valor $0', concat('Contrato por $', cop(valor))), ' con $', cop(valor_facturado), ' facturado y $',
                  cop(valor_pagado), ' pagado: $', cop(greatest(valor_facturado, valor_pagado) - valor), ' por encima de lo contratado'),
           greatest(valor_facturado, valor_pagado) - valor, 0, 'COP', 'SECOP_DATOS_ABIERTOS'
    FROM c LEFT JOIN mods AS m ON m.id_contrato = c.id_contrato
    WHERE (c.valor_facturado > c.valor OR c.valor_pagado > c.valor)
      AND NOT (m.n_mod > 0 AND m.v_max >= greatest(c.valor_facturado, c.valor_pagado))

    UNION ALL
    SELECT 'A3', id_contrato, url,
           concat('Plazo de ', toString(plazo_dias), ' dias para un contrato de urgencia; maximo ', toString(pn['aud_plazo_max_dias']),
                  ' dias (seis meses, termino de la calamidad publica, Ley 1523 art. 64)'),
           plazo_dias, pn['aud_plazo_max_dias'], 'dias', 'SECOP_DATOS_ABIERTOS'
    FROM cu WHERE plazo_dias > pn['aud_plazo_max_dias'] AND (pt['aud_alcance_A3'] != 'CRISIS' OR es_crisis)

    UNION ALL
    SELECT 'A4', id_contrato, url,
           concat('Termina el ', toString(toDate(fecha_fin)), ', despues del fin de la vigencia del desastre (', toString(vigencia_fin),
                  ', 12 meses desde el Decreto 1171 de 2026, Ley 1523 art. 64)',
                  if(toDate(fecha_fin) > prorroga_fin, concat(' y aun despues de la unica prorroga posible (', toString(prorroga_fin), ')'), '')),
           dateDiff('day', vigencia_fin, toDate(fecha_fin)), 0, 'dias despues de la vigencia', 'SECOP_DATOS_ABIERTOS'
    FROM c WHERE es_crisis AND fecha_fin IS NOT NULL AND toDate(fecha_fin) > vigencia_fin

    UNION ALL
    SELECT 'A5', id_contrato, url,
           concat('UNSPSC ', if(unspsc = '', 'sin codigo', unspsc), ' fuera de los rubros de respuesta (rubro sugerido OTRO, tabla unspsc_rubro)'),
           0, 0, '', 'SECOP_DATOS_ABIERTOS'
    FROM cu WHERE rubro_sugerido = 'OTRO' AND tipo_de_contrato IN ('Obra', 'Suministros', 'Compraventa')

    UNION ALL
    SELECT 'A6', id_contrato, url,
           'El objeto no menciona la emergencia: ninguna de las palabras de aud_objeto_palabras_emergencia (sismo, emergencia, calamidad, damnificados...)',
           0, 0, '', 'SECOP_DATOS_ABIERTOS'
    FROM cu WHERE NOT multiSearchAnyCaseInsensitiveUTF8(objeto, palabras) AND (pt['aud_alcance_A6'] != 'CRISIS' OR es_crisis)

    UNION ALL
    SELECT 'A7', a.id_contrato, any(a.url),
           concat(toString(count()), ' contratos de urgencia de la misma entidad al mismo proveedor en ', toString(pn['oc_fracc_ventana_dias']),
                  ' dias, suma $', cop(sum(b.valor)), ' (este: $', cop(any(a.valor)), '); minimo ', toString(pn['oc_fracc_min_contratos'])),
           count(), pn['oc_fracc_min_contratos'], 'contratos en la ventana', 'SECOP_DATOS_ABIERTOS'
    FROM (SELECT * FROM cu WHERE fecha_firma IS NOT NULL AND valor > 0) AS a
    INNER JOIN (SELECT id_contrato, nit_entidad_std, proveedor_nit_std, fecha_firma, valor FROM cu WHERE fecha_firma IS NOT NULL AND valor > 0) AS b
        ON a.nit_entidad_std = b.nit_entidad_std AND a.proveedor_nit_std = b.proveedor_nit_std
    WHERE b.fecha_firma <= a.fecha_firma AND b.fecha_firma > a.fecha_firma - toIntervalDay(toUInt32(pn['oc_fracc_ventana_dias']))
    GROUP BY a.id_contrato
    HAVING count() >= pn['oc_fracc_min_contratos']

    UNION ALL
    SELECT 'A8', c.id_contrato, c.url,
           concat('El proveedor tiene ', toString(round(100 * k.part)), ' % de la urgencia manifiesta de la entidad en ', toString(k.anio), ': $',
                  cop(k.suma), ' de $', cop(k.total), ' (', toString(k.n_prov), ' de ', toString(k.n), ' contratos); umbral ',
                  toString(round(100 * pn['oc_concentracion'])), ' %'),
           k.part, pn['oc_concentracion'], 'participacion', 'SECOP_DATOS_ABIERTOS'
    FROM c INNER JOIN conc AS k ON k.nit_entidad_std = c.nit_entidad_std AND k.anio = toYear(c.fecha_ref) AND k.proveedor_id = c.proveedor_nit_std
    WHERE c.apto_linea_base AND c.es_urgencia

    UNION ALL
    SELECT 'A9', m.id_contrato, c.url,
           concat('Valor $', cop(m.valor), ' = ', toString(round(m.valor / m.p50, 1)), ' veces la mediana pre-crisis ($', cop(m.p50), ') y sobre el percentil 99 ($',
                  cop(m.p99), ') de ', toString(m.n), ' contratos de urgencia con ', m.nivel, ' ', m.codigo, '; corte = mayor entre ', toString(pn['oc_monto_multiplo']),
                  ' veces la mediana y el p99 ($', cop(m.corte_a9), '). Monto total, no precio unitario'),
           m.valor, m.corte_a9, 'COP', 'SECOP_DATOS_ABIERTOS'
    FROM monto AS m INNER JOIN c ON c.id_contrato = m.id_contrato
    WHERE m.p50 > 0 AND m.valor > m.corte_a9 AND c.es_urgencia

    UNION ALL
    SELECT 'A10', m.id_contrato, c.url,
           concat('Valor $', cop(m.valor), ' por encima del percentil ', toString(round(100 * pn['aud_monto_percentil'])), ' pre-crisis ($', cop(m.pq),
                  ') de ', toString(m.n), ' contratos con ', m.nivel, ' ', m.codigo, ' (sin pasar el corte de A9, $', cop(m.corte_a9), ')'),
           m.valor, m.pq, 'COP', 'SECOP_DATOS_ABIERTOS'
    FROM monto AS m INNER JOIN c ON c.id_contrato = m.id_contrato
    WHERE m.pq > 0 AND m.valor > m.pq AND NOT (m.p50 > 0 AND m.valor > m.corte_a9) AND c.es_urgencia

    UNION ALL
    SELECT 'A11', c.id_contrato, c.url, concat('Proveedor ', c.proveedor_id, ': ', s.detalle), 1, 0, 'senal S8',
           concat('CROMA:', if(s.endpoint = '', 'secop_profile', replaceAll(replaceAll(s.endpoint, '/', '_'), '-', '_')))
    FROM c INNER JOIN san AS s ON s.nit = c.proveedor_id

    UNION ALL
    SELECT 'A11', c.id_contrato, c.url, concat('El contratista (persona natural): ', p.detalle), p.n, 0, 'antecedentes',
           concat('CROMA:', replaceAll(replaceAll(p.endpoint, '/', '_'), '-', '_'))
    FROM c INNER JOIN pn_ant AS p ON p.proveedor_id = c.proveedor_id
    WHERE p.n > 0 AND c.persona_natural_efectiva = 1

    UNION ALL
    SELECT 'A12', c.id_contrato, c.url,
           concat('Matricula mercantil del ', toString(p.fecha_matricula), ': ', toString(dateDiff('day', p.fecha_matricula, toDate(c.fecha_firma))),
                  ' dias antes de la firma (', toString(toDate(c.fecha_firma)), '); minimo ', toString(pn['aud_matricula_min_dias']), ' dias'),
           dateDiff('day', p.fecha_matricula, toDate(c.fecha_firma)), pn['aud_matricula_min_dias'], 'dias', 'CROMA:rues_entity_by_nit'
    FROM c INNER JOIN pa AS p ON p.nit = c.proveedor_id
    WHERE p.fecha_matricula IS NOT NULL AND c.fecha_firma IS NOT NULL
      AND dateDiff('day', p.fecha_matricula, toDate(c.fecha_firma)) < pn['aud_matricula_min_dias']

    UNION ALL
    -- ponytail: el multiplo sale del texto de la senal S4 («= 24.9 × su mayor contrato previo»); columna numerica en proveedor_senales si se necesita mas
    SELECT 'A15', c.id_contrato, c.url, concat('Proveedor ', c.proveedor_id, ' sin experiencia proporcional en SECOP: ', s.detalle),
           toFloat64OrZero(extract(s.detalle, '= ([0-9.]+) ×')), pn['aud_experiencia_multiplo'], 'x mayor contrato previo', 'CROMA:secop_profile'
    FROM c INNER JOIN (SELECT nit, any(detalle) AS detalle FROM sen WHERE codigo = 'S4' GROUP BY nit) AS s ON s.nit = c.proveedor_id
    WHERE c.es_crisis

    UNION ALL
    SELECT 'A22', c.id_contrato, c.url, concat('Proveedor ', c.proveedor_id, ' sin historial suficiente en SECOP: ', s.detalle),
           -- años en SECOP al decreto: negativo si su primer contrato es posterior (ya en la crisis)
           round(dateDiff('day', toDate(extract(s.valor, '([0-9]{4}-[0-9]{2}-[0-9]{2})')), toDate(pt['aud_fecha_decreto_desastre'])) / 365.25, 1),
           pn['aud_experiencia_min_anios'], 'años en SECOP', 'CROMA:secop_profile'
    FROM c INNER JOIN (SELECT nit, any(detalle) AS detalle, any(valor) AS valor FROM sen WHERE codigo = 'S3' GROUP BY nit) AS s ON s.nit = c.proveedor_id
    WHERE c.es_crisis

    UNION ALL
    SELECT 'A15', id_contrato, url,
           concat('Proveedor ', proveedor_id, ' sin experiencia proporcional en SECOP: contrato de la crisis por $', cop(valor), ' = ',
                  toString(round(valor / mayor_previo, 1)), ' × su mayor contrato previo ($', cop(mayor_previo), ', ', mayor_previo_id, ' del ',
                  toString(mayor_previo_fecha), '); umbral ', toString(pn['aud_experiencia_multiplo']), ' ×. ', toString(n_previos),
                  ' contratos previos en SECOP I y II desde ', toString(primer_contrato),
                  if(n_descartados > 0, concat('; se descarto un valor atipico de $', cop(max_descartado), ' (>= hist_valor_absurdo_cop)'), ''),
                  ' (SECOP Integrado, datos abiertos)'),
           valor / mayor_previo, pn['aud_experiencia_multiplo'], 'x mayor contrato previo', fuente
    FROM ph WHERE mayor_previo > 0 AND valor > pn['aud_experiencia_multiplo'] * mayor_previo

    UNION ALL
    SELECT 'A22', id_contrato, url,
           concat('Proveedor ', proveedor_id, ' sin historial suficiente en SECOP: ',
                  if(n_previos = 0, concat('ningun contrato en SECOP I ni II antes del ', pt['hist_crisis_desde']),
                     concat(toString(round(anios, 1)), ' años en SECOP al decreto (primer contrato ', toString(primer_contrato), ', ',
                            toString(n_previos), ' contratos previos)')),
                  '; minimo ', toString(pn['aud_experiencia_min_anios']), ' año(s)',
                  if(asociativa, '. Union temporal o consorcio: se constituye para el proceso, la experiencia es la de sus integrantes', ''),
                  ' (SECOP Integrado, datos abiertos)'),
           if(n_previos = 0, 0, round(anios, 1)), pn['aud_experiencia_min_anios'], 'años en SECOP', fuente
    FROM ph WHERE n_previos = 0 OR anios < pn['aud_experiencia_min_anios']

    UNION ALL
    SELECT 'A21', c.id_contrato, c.url,
           concat('Proveedor ', c.proveedor_id, ': matricula mercantil ', p.estado_rues, ', renovada por ultima vez para ', toString(p.ultimo_anio_renovado),
                  '; exigible ', toString(anio_exig(ifNull(toDate(c.fecha_firma), today()))), ' a la fecha de la firma (Codigo de Comercio art. 33)'),
           p.ultimo_anio_renovado, anio_exig(ifNull(toDate(c.fecha_firma), today())), 'anio', 'CROMA:rues_entity_by_nit'
    FROM c INNER JOIN pa AS p ON p.nit = c.proveedor_id
    WHERE p.estado_rues NOT IN ('', 'NO_APLICA') AND (NOT startsWith(p.estado_rues, 'ACTIVA') OR p.ultimo_anio_renovado < anio_exig(ifNull(toDate(c.fecha_firma), today())))

    UNION ALL
    SELECT 'A19', id_contrato, url, concat('El objeto no nombra el sismo (', crisis_motivo, '). El DL 1420 exige conexidad directa con el sismo; ',
                                          'puede estar documentada en los estudios previos: revisarlos'),
           0, 0, '', 'SECOP_DATOS_ABIERTOS'
    FROM c WHERE crisis_estado = 'CANDIDATO' AND regimen = 'URGENCIA_MANIFIESTA_DL1420'

    UNION ALL
    -- A16: una o dos S5 disparadas en la misma evaluacion (reputacion, ADR 0023, y senales_vinculos.sql): se juntan.
    SELECT 'A16', c.id_contrato, c.url, concat('Proveedor ', c.proveedor_id, ': ', s.detalle, '. Compartir representante, socio, telefono o domicilio ',
                                                'no es inhabilidad; sin coincidencia de proceso medida entre los vinculados'),
           length(arrayDistinct(extractAll(s.valor, '[0-9]{9,10}'))), 0, 'proveedores vinculados', 'CROMA:rues_entity_by_nit'
    FROM c INNER JOIN (SELECT nit, arrayStringConcat(arraySort(groupUniqArray(detalle)), '. ') AS detalle, arrayStringConcat(groupUniqArray(valor), ', ') AS valor
                       FROM sen WHERE codigo = 'S5' GROUP BY nit) AS s ON s.nit = c.proveedor_id

    UNION ALL
    SELECT if(k.adjudicado > pn['aud_capacidad_multiplo_grave'] * k.activos, 'A27', 'A17'), c.id_contrato, c.url,
           concat('El proveedor ', c.proveedor_id, ' recibio $', cop(k.adjudicado), ' en contratos de la crisis con un patrimonio de $', cop(k.activos),
                  ' en RUES (renovacion ', k.anio, ', año fiscal ', toString(toUInt16OrZero(k.anio) - 1), '): ', toString(round(k.adjudicado / k.activos, 1)),
                  ' veces; umbral ', toString(if(k.adjudicado > pn['aud_capacidad_multiplo_grave'] * k.activos, pn['aud_capacidad_multiplo_grave'], pn['aud_capacidad_multiplo'])), ' veces'),
           k.adjudicado / k.activos, if(k.adjudicado > pn['aud_capacidad_multiplo_grave'] * k.activos, pn['aud_capacidad_multiplo_grave'], pn['aud_capacidad_multiplo']),
           'x patrimonio', 'CROMA:rues_entity_by_nit'
    FROM c INNER JOIN cap AS k ON k.nit = c.proveedor_id
    WHERE c.es_crisis

    UNION ALL
    SELECT 'A28', c.id_contrato, c.url,
           concat('Proveedor ', c.proveedor_id, ' con proceso de ', i.proceso, ' activo desde ', i.desde, ' (etapa ', i.etapa, ', Ley 1116 de 2006, Supersociedades)'),
           1, 0, '', 'CROMA:supersociedades_insolvency_processes_search'
    FROM c INNER JOIN insol AS i ON i.doc = if(match(replaceRegexpAll(c.proveedor_id, '[.\\- ]', ''), '^[89][0-9]{9}$'), substring(replaceRegexpAll(c.proveedor_id, '[.\\- ]', ''), 1, 9), c.proveedor_id)
    WHERE c.es_crisis

    UNION ALL
    SELECT 'A18', id_contrato, url,
           concat('Contratacion directa por $', cop(valor), ' = ', toString(round(valor / pn['aud_smmlv_cop'])), ' SMMLV, por encima de la mayor menor cuantia (',
                  toString(pn['aud_menor_cuantia_max_smmlv']), ' SMMLV): en regimen ordinario exigiria licitacion publica (Ley 1150 art. 2)'),
           valor / pn['aud_smmlv_cop'], pn['aud_menor_cuantia_max_smmlv'], 'SMMLV', 'SECOP_DATOS_ABIERTOS'
    FROM c WHERE valor > pn['aud_menor_cuantia_max_smmlv'] * pn['aud_smmlv_cop'] AND positionCaseInsensitiveUTF8(toString(modalidad), 'directa') > 0

    UNION ALL
    SELECT 'A13', id_contrato, url,
           concat('Calidad del dato: ', arrayStringConcat(arrayFilter(x -> x != '', [if(fecha_firma IS NULL, 'sin fecha de firma', ''), if(valor <= 0, 'valor $0', '')]), ' y '),
                  ' en SECOP'),
           0, 0, '', 'SECOP_DATOS_ABIERTOS'
    FROM c WHERE (fecha_firma IS NULL OR valor <= 0) AND (pt['aud_alcance_A13'] != 'CRISIS' OR es_crisis)

    UNION ALL
    -- A31 (ADR 0028): el proveedor no trae un identificador usable. Usable = pseudonimo PN- (persona natural, ADR 0024) o un NIT/cedula
    -- de 5 o mas digitos (con o sin puntos, guion o DV) que no sea todo ceros. «No Definido», vacio y ceros no se pueden cruzar con RUES,
    -- sanciones ni historial. El nombre del contratista solo se muestra si no es persona natural (Ley 1581).
    SELECT 'A31', id_contrato, url,
           concat('Contratista sin identificacion: el NIT del proveedor en SECOP es ', if(trim(proveedor_id) = '', 'vacio', concat('«', proveedor_id, '»')),
                  if(persona_natural_efectiva = 0 AND proveedor != '', concat(' (', proveedor, ')'), ''),
                  '. No se puede verificar quien recibio $', cop(valor), ' (sin RUES, sanciones ni historial). Razon para revisar: pedir el NIT del contratista en el contrato firmado'),
           valor, 0, 'COP', 'SECOP_DATOS_ABIERTOS'
    FROM c
    WHERE NOT match(proveedor_id, '^PN-[0-9A-F]{16}$')
      AND (NOT match(replaceRegexpAll(proveedor_id, '[.\\- ]', ''), '^[0-9]{5,}$') OR match(replaceRegexpAll(proveedor_id, '[.\\- ]', ''), '^0+$'))
      AND (pt['aud_alcance_A31'] != 'CRISIS' OR es_crisis)

    UNION ALL
    -- A32 (ADR 0029): persona natural con un contrato de la crisis de cuantia atipica. Persona natural = v_contratos_std.persona_natural_efectiva
    -- (ADR 0024). La persona no se consulta con Croma (Ley 1581): esta es la unica senal que ve su contrato. Ni el texto ni el
    -- detalle llevan el documento ni el nombre: el valor, la entidad y la mediana de las personas naturales bastan.
    SELECT 'A32', id_contrato, url,
           concat('Persona natural con un contrato de $', cop(valor), ' (', toString(round(valor / pn['aud_smmlv_cop'])), ' SMMLV): ',
                  toString(round(valor / pn_med.m)), ' veces la mediana de los contratos de personas naturales en la crisis ($', cop(pn_med.m), ', ', toString(pn_med.n),
                  ' contratos); piso $', cop(pn['aud_pn_cuantia_min_cop']), '. Razon para revisar: pedir en el contrato firmado y en los estudios previos la capacidad tecnica y financiera de quien contrata por si solo esta cuantia',
                  if(proveedor_id IN (SELECT proveedor_id FROM pn_ant),
                     ' (antecedentes en firme consultados con Croma por su documento, sin publicarlo: si los hay, ver A11; Ley 1581, ADR 0031)',
                     ' (antecedentes de la persona sin consultar todavia; Ley 1581, ADR 0031)')),
           valor, pn['aud_pn_cuantia_min_cop'], 'COP', 'SECOP_DATOS_ABIERTOS'
    FROM c CROSS JOIN (SELECT quantileExact(0.5)(valor) AS m, count() AS n FROM c WHERE es_crisis AND persona_natural_efectiva = 1 AND valor > 0) AS pn_med
    WHERE persona_natural_efectiva = 1 AND valor >= pn['aud_pn_cuantia_min_cop']
      AND (pt['aud_alcance_A32'] != 'CRISIS' OR es_crisis)
)
SELECT h.id_contrato AS id_contrato, h.regla AS regla, pt[concat('aud_tipo_', h.regla)] AS tipo_regla,
       if(vencida, 'EVIDENCIA_VENCIDA', pt[concat('aud_aplicacion_', h.regla)]) AS aplicacion,
       r.regimen AS regimen,
       concat(if(aplicacion = 'CONDICIONADA', 'Indicador, no es prueba de un incumplimiento: ', ''), h.condicion,
              if(no_aplica, multiIf(r.regimen = 'ESPECIAL_DESASTRE', '. Regimen especial de desastre (Ley 1523 art. 66): se habria marcado en regimen ordinario; 0 puntos',
                                    r.regimen = 'URGENCIA_MANIFIESTA_DL1420', '. Urgencia del sismo (DL 1420 de 2026) la exceptua: se habria marcado en regimen ordinario; 0 puntos',
                                    '. Urgencia manifiesta: causal legal de contratacion directa (Ley 1150 art. 2 num. 4 lit. a); 0 puntos'), ''),
              if(vencida, concat('. Evidencia vencida (EVIDENCIA_VENCIDA): ',
                                 if(h.regla = 'A21', concat('el estado de la matricula es el de la consulta a RUES del ', toString(v.fecha_evidencia), ', ', toString(v.meses), ' meses de distancia con la firma'),
                                                     concat('el patrimonio es el del balance al ', toString(v.fecha_evidencia), ', ', toString(v.meses), ' meses antes de la firma')),
                                 '; la evidencia vale hasta ', toString(toUInt32(pn['aud_evidencia_vigencia_meses'])), ' meses. No se puntua como hallazgo vigente: razon para revisar con un dato actual'), ''),
              if(mismo_hecho, '. No suma: es el mismo hecho que A19 (0 puntos)', ''),
              if(puntos_ordinario = 0 AND NOT mismo_hecho, '. Informativa: 0 puntos', '')) AS condicion,
       toDecimal64(round(h.valor_observado, 4), 4) AS valor_observado, toDecimal64(round(h.umbral, 4), 4) AS umbral, h.unidad AS unidad,
       h.regla IN ('A17', 'A27', 'A21') AND v.grupo != '' AS vencida,
       h.regla = 'A6' AND h.id_contrato IN (SELECT id_contrato FROM c WHERE crisis_estado = 'CANDIDATO' AND regimen = 'URGENCIA_MANIFIESTA_DL1420') AS mismo_hecho,
       pt[concat('aud_severidad_', h.regla)] AS severidad, toUInt8(if(mismo_hecho, 0, if(vencida, pn['aud_puntos_evidencia_vencida'], pn[concat('aud_puntos_', h.regla)]))) AS puntos_ordinario,
       (tipo_regla = 'PROCEDIMIENTO_LEY80' AND r.regimen IN ('ESPECIAL_DESASTRE', 'URGENCIA_MANIFIESTA_DL1420')) OR (h.regla = 'A18' AND r.regimen != 'ORDINARIO') AS no_aplica,
       toUInt8(if(no_aplica, 0, puntos_ordinario)) AS puntos, h.fuente AS fuente, h.url AS url
FROM h INNER JOIN (SELECT id_contrato, regimen FROM c) AS r ON r.id_contrato = h.id_contrato
     LEFT JOIN venc AS v ON v.id_contrato = h.id_contrato AND v.grupo = if(h.regla = 'A21', 'A21', 'CAP')
ORDER BY h.id_contrato, h.regla
