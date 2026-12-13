-- 13 · Chequeo de invariantes (PARAMETROS §2) y de salud del libro. Una fila por chequeo, ok = 1 si se cumple.
-- I0 ids repetidos en el libro (falla la deduplicacion) ·
-- I1 ninguna ASIGNACION dejo comprometido > tope EN SU MOMENTO (total y pesos a su ts; sin las revertidas por
--    concurrencia, ADR 0031). Antes se eximia para
--    siempre a todo rubro con un SOBREGIRO historico, lo que tapaba asignaciones nuevas sobre un rubro sobregirado ·
-- I2/I3 por rubro (causado <= comprometido, pagado <= causado) e I2b/I3b por asignacion y por factura, porque
--    el agregado del rubro esconde una asignacion sobre-facturada compensada por otra ·
-- I4a factura sin asignacion existente · I4b asignacion a proveedor no validado al momento de asignar ·
-- I4c factura de un NIT distinto al proveedor de su asignacion ·
-- I5 firmas: reserva (aprobaciones_reserva), rubro CRITICO tras asignar (aprobaciones_critico) o proveedor
--    VALIDADO_CON_ALERTA al asignar (aprobaciones_proveedor_alerta), o S9 capacidad o S10 historial en SECOP disparada
--    en esa asignacion (aprobaciones_proveedor_alerta, ADR 0014 y 0026). Firmas = usuario + aprobaciones, distintos ·
-- I6 PAGO de una factura con alerta BLOQUEA no resuelta (ABIERTA o DESCARTADA; ADR 0007) · IMV el cuadre materializado coincide con el libro.
-- Parametros: {emergencia_id:String}
WITH
prm AS (
    SELECT clave, valor_num AS v, valor_txt AS txt
    FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = now64(3))
    WHERE clave IN ('umbral_critico', 'aprobaciones_critico', 'aprobaciones_reserva', 'aprobaciones_proveedor_alerta',
                    'rubro_reserva', 'score_alerta_min', 'score_no_validado_min')
),
-- series del libro agregadas por ts: varios eventos con el mismo ts (una operacion) cuentan juntos
serie_total AS (
    SELECT 1 AS k, ts, sum(sum(multiIf(tipo = 'ADICION', monto, -monto))) OVER (ORDER BY ts ROWS UNBOUNDED PRECEDING) AS total
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo IN ('ADICION', 'REDUCCION') GROUP BY ts
),
serie_pesos AS (
    SELECT kv.1 AS rubro, ts, kv.2 AS peso_ppm
    FROM (SELECT ts, arrayJoin(arrayZip(mapKeys(m), mapValues(m))) AS kv
          FROM (SELECT ts, argMax(pesos, id) AS m FROM eventos_libro
                WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION' GROUP BY ts))
),
-- Asignaciones revertidas por la compuerta al ver, tras escribir, que otra instancia comprometio el mismo cupo
-- (ADR 0031): la ASIGNACION y su LIBERACION regla CONCURRENCIA salen juntas de la serie, como si no hubieran
-- existido; queda el RECHAZO CONCURRENCIA. Ninguna otra LIBERACION se excluye.
revertidas AS (
    SELECT asignacion_id FROM eventos_libro
    WHERE emergencia_id = {emergencia_id:String} AND tipo = 'LIBERACION' AND regla = 'CONCURRENCIA'
),
asig AS (
    SELECT * FROM (
        SELECT 1 AS k, id, rubro, ts, tipo, usuario, aprobaciones, proveedor_nit,
               sum(multiIf(tipo = 'ASIGNACION', monto, -monto)) OVER (PARTITION BY rubro ORDER BY ts, id ROWS UNBOUNDED PRECEDING) AS comp
        FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo IN ('ASIGNACION', 'LIBERACION')
          AND NOT (tipo = 'ASIGNACION' AND id IN (SELECT asignacion_id FROM revertidas))
          AND NOT (tipo = 'LIBERACION' AND regla = 'CONCURRENCIA'))
    WHERE tipo = 'ASIGNACION'
),
-- score del proveedor a la fecha de cada asignacion (historial en proveedor_senales, ver I4b). S9 y S10 no son una
-- evaluacion del proveedor: se registran por asignacion (evaluacion_id = id de la asignacion) y entran aparte en I5 (s9).
eval AS (
    SELECT nit, evaluacion_id, min(ts) AS ts, least(sum(puntos), 100) AS score
    FROM proveedor_senales WHERE emergencia_id = {emergencia_id:String} AND codigo NOT IN ('S9', 'S10') GROUP BY nit, evaluacion_id
),
s9 AS (
    SELECT DISTINCT evaluacion_id AS id FROM proveedor_senales
    WHERE emergencia_id = {emergencia_id:String} AND codigo IN ('S9', 'S10') AND disparada = 1
),
asig_t AS (
    SELECT a.id AS id, a.rubro AS rubro, a.comp AS comp, a.proveedor_nit AS nit,
           length(arrayDistinct(arrayPushBack(a.aprobaciones, a.usuario))) AS firmas,
           toInt64(intDiv(toInt128(t.total) * p.peso_ppm, 1000000)) AS tope
    FROM asig AS a
    ASOF LEFT JOIN serie_total AS t ON t.k = a.k AND a.ts >= t.ts
    ASOF LEFT JOIN serie_pesos AS p ON p.rubro = a.rubro AND a.ts >= p.ts
),
asig_score AS (
    SELECT a.id AS id, countIf(e.evaluacion_id != '' AND e.ts <= a.ts) AS n_eval,
           argMaxIf(e.score, e.ts, e.evaluacion_id != '' AND e.ts <= a.ts) AS score
    FROM asig AS a LEFT JOIN eval AS e ON e.nit = a.proveedor_nit
    GROUP BY a.id
),
firmas AS (
    SELECT t.id AS id, t.firmas AS firmas,
           greatest(
               if(t.rubro = (SELECT txt FROM prm WHERE clave = 'rubro_reserva'), toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_reserva')), 1),
               if(t.tope = 0 OR t.comp / t.tope >= (SELECT v FROM prm WHERE clave = 'umbral_critico'), toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_critico')), 1),
               if(s.n_eval > 0 AND s.score >= (SELECT v FROM prm WHERE clave = 'score_alerta_min')
                  AND s.score < (SELECT v FROM prm WHERE clave = 'score_no_validado_min'),
                  toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_proveedor_alerta')), 1),
               if(t.id IN (SELECT id FROM s9), toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_proveedor_alerta')), 1)) AS requeridas
    FROM asig_t AS t LEFT JOIN asig_score AS s ON s.id = t.id
),
total AS (SELECT sum(total_delta) AS t FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String}),
pesos AS (SELECT argMax(pesos, (ts, id)) AS m FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION'),
mv AS (
    SELECT rubro, sum(comprometido) AS comprometido, sum(causado) AS causado, sum(pagado) AS pagado
    FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String} AND rubro != 'GLOBAL' GROUP BY rubro
),
lib AS (
    SELECT rubro,
           sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS comprometido,
           sumIf(monto, tipo = 'RECIBIDO') AS causado, sumIf(monto, tipo = 'PAGO') AS pagado
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND rubro != 'GLOBAL' GROUP BY rubro
),
r AS (
    SELECT l.rubro AS rubro, l.comprometido AS comprometido, l.causado AS causado, l.pagado AS pagado,
           toInt64(intDiv(toInt128((SELECT t FROM total)) * (SELECT m FROM pesos)[l.rubro], 1000000)) AS tope,
           mv.comprometido AS mv_comprometido, mv.causado AS mv_causado, mv.pagado AS mv_pagado
    FROM lib AS l LEFT JOIN mv ON mv.rubro = l.rubro
)
SELECT * FROM
(
SELECT 'I0' AS invariante, 'ids de evento repetidos' AS chequeo, '' AS entidad, toInt64(count()) AS valor, 0 AS esperado, valor = 0 AS ok
FROM (SELECT id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} GROUP BY id HAVING count() > 1)
UNION ALL
SELECT 'I1', 'asignaciones que dejaron comprometido > tope en su momento', arrayStringConcat(groupArray(id), ','), toInt64(count()), 0, count() = 0
FROM asig_t WHERE comp > tope
UNION ALL
SELECT 'I2', 'causado <= comprometido', rubro, causado - comprometido, 0, causado <= comprometido FROM r
UNION ALL
SELECT 'I3', 'pagado <= causado', rubro, pagado - causado, 0, pagado <= causado FROM r
UNION ALL
SELECT 'I2b', 'asignaciones con causado > monto asignado - liberado', arrayStringConcat(groupArray(asignacion_id), ','), toInt64(count()), 0, count() = 0
FROM (SELECT asignacion_id, sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS comp, sumIf(monto, tipo = 'RECIBIDO') AS caus
      FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND asignacion_id != '' GROUP BY asignacion_id)
WHERE caus > comp
UNION ALL
SELECT 'I3b', 'facturas con pagado > causado', arrayStringConcat(groupArray(factura_id), ','), toInt64(count()), 0, count() = 0
FROM (SELECT factura_id, sumIf(monto, tipo = 'RECIBIDO') AS caus, sumIf(monto, tipo = 'PAGO') AS pag
      FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND factura_id != '' GROUP BY factura_id)
WHERE pag > caus
UNION ALL
SELECT 'I4c', 'facturas de un NIT distinto al proveedor de su asignacion', arrayStringConcat(groupArray(f.id), ','), toInt64(count()), 0, count() = 0
FROM facturas AS f
INNER JOIN (SELECT id, proveedor_nit FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'ASIGNACION') AS a ON a.id = f.asignacion_id
WHERE f.emergencia_id = {emergencia_id:String} AND f.nit != a.proveedor_nit
UNION ALL
SELECT 'I5', 'asignaciones con menos firmas de las exigidas', arrayStringConcat(groupArray(id), ','), toInt64(count()), 0, count() = 0
FROM firmas WHERE firmas < requeridas
UNION ALL
SELECT 'I6', 'pagos de facturas con alerta BLOQUEA abierta', arrayStringConcat(groupArray(factura_id), ','), toInt64(count()), 0, count() = 0
FROM eventos_libro
WHERE emergencia_id = {emergencia_id:String} AND tipo = 'PAGO'
  AND factura_id IN (SELECT entidad_id FROM alertas FINAL WHERE emergencia_id = {emergencia_id:String}
                     AND entidad_tipo = 'FACTURA' AND nivel = 'BLOQUEA' AND estado != 'RESUELTA')
UNION ALL
SELECT 'I4a', 'facturas sin asignacion existente', '', toInt64(count()), 0, count() = 0
FROM facturas WHERE emergencia_id = {emergencia_id:String}
  AND asignacion_id NOT IN (SELECT id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'ASIGNACION')
UNION ALL
-- I4b mira el estado del proveedor AL MOMENTO de cada asignacion, no el de hoy: un proveedor que se
-- valido, recibio una asignacion y despues cayo a NO_VALIDADO no rompe el libro. El historial sale de
-- proveedor_senales (MergeTree, nunca se compacta); proveedores es ReplacingMergeTree y pierde versiones
-- viejas al hacer merge. Sin evaluaciones con senales, cae al estado actual de proveedores.
SELECT 'I4b', 'asignaciones a proveedor no validado al momento de asignar', arrayStringConcat(groupArray(a.id), ','), toInt64(count()), 0, count() = 0
FROM asig AS a LEFT JOIN asig_score AS s ON s.id = a.id
WHERE if(s.n_eval > 0,
         s.score >= (SELECT v FROM prm WHERE clave = 'score_no_validado_min'),
         a.proveedor_nit NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = {emergencia_id:String} AND estado IN ('VALIDADO', 'VALIDADO_CON_ALERTA')))
UNION ALL
SELECT 'IMV', 'cuadre materializado = libro', rubro, abs(comprometido - mv_comprometido) + abs(causado - mv_causado) + abs(pagado - mv_pagado), 0,
       comprometido = mv_comprometido AND causado = mv_causado AND pagado = mv_pagado FROM r
)
ORDER BY invariante, entidad
