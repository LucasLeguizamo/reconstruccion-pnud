-- 13 · Chequeo de invariantes (PARAMETROS §2) y de salud del libro. Una fila por chequeo, ok = 1 si se cumple.
-- I0 ids repetidos en el libro (falla la deduplicacion) · I1 comprometido <= tope salvo rubro con evento SOBREGIRO ·
-- I2 causado <= comprometido · I3 pagado <= causado · I4a factura sin asignacion existente ·
-- I4b asignacion a proveedor no validado al momento de asignar · IMV el cuadre materializado coincide con el libro.
-- Parametros: {emergencia_id:String}
WITH
total AS (SELECT sum(total_delta) AS t FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String}),
pesos AS (SELECT argMax(pesos, (ts, id)) AS m FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION'),
mv AS (
    SELECT rubro, sum(comprometido) AS comprometido, sum(causado) AS causado, sum(pagado) AS pagado
    FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String} AND rubro != 'GLOBAL' GROUP BY rubro
),
lib AS (
    SELECT rubro,
           sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS comprometido,
           sumIf(monto, tipo = 'RECIBIDO') AS causado, sumIf(monto, tipo = 'PAGO') AS pagado,
           countIf(tipo = 'SOBREGIRO') AS n_sobregiro
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND rubro != 'GLOBAL' GROUP BY rubro
),
r AS (
    SELECT l.rubro AS rubro, l.comprometido AS comprometido, l.causado AS causado, l.pagado AS pagado, l.n_sobregiro AS n_sobregiro,
           toInt64(intDiv(toInt128((SELECT t FROM total)) * (SELECT m FROM pesos)[l.rubro], 1000000)) AS tope,
           mv.comprometido AS mv_comprometido, mv.causado AS mv_causado, mv.pagado AS mv_pagado
    FROM lib AS l LEFT JOIN mv ON mv.rubro = l.rubro
)
SELECT * FROM
(
SELECT 'I0' AS invariante, 'ids de evento repetidos' AS chequeo, '' AS entidad, toInt64(count()) AS valor, 0 AS esperado, valor = 0 AS ok
FROM (SELECT id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} GROUP BY id HAVING count() > 1)
UNION ALL
SELECT 'I1', 'comprometido <= tope (o rubro marcado SOBREGIRO)', rubro, comprometido - tope, 0, comprometido <= tope OR n_sobregiro > 0 FROM r
UNION ALL
SELECT 'I2', 'causado <= comprometido', rubro, causado - comprometido, 0, causado <= comprometido FROM r
UNION ALL
SELECT 'I3', 'pagado <= causado', rubro, pagado - causado, 0, pagado <= causado FROM r
UNION ALL
SELECT 'I4a', 'facturas sin asignacion existente', '', toInt64(count()), 0, count() = 0
FROM facturas WHERE emergencia_id = {emergencia_id:String}
  AND asignacion_id NOT IN (SELECT id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'ASIGNACION')
UNION ALL
-- I4b mira el estado del proveedor AL MOMENTO de cada asignacion, no el de hoy: un proveedor que se
-- valido, recibio una asignacion y despues cayo a NO_VALIDADO no rompe el libro. El historial sale de
-- proveedor_senales (MergeTree, nunca se compacta); proveedores es ReplacingMergeTree y pierde versiones
-- viejas al hacer merge. Sin evaluaciones con senales, cae al estado actual de proveedores.
SELECT 'I4b', 'asignaciones a proveedor no validado al momento de asignar', '', toInt64(count()), 0, count() = 0
FROM (
    SELECT e.id AS id, e.proveedor_nit AS nit,
           countIf(ev.evaluacion_id != '' AND ev.ts <= e.ts) AS n_eval,
           argMaxIf(ev.score, ev.ts, ev.evaluacion_id != '' AND ev.ts <= e.ts) AS score_al_asignar
    FROM eventos_libro AS e
    LEFT JOIN (
        SELECT nit, evaluacion_id, min(ts) AS ts, least(sum(puntos), 100) AS score
        FROM proveedor_senales WHERE emergencia_id = {emergencia_id:String}
        GROUP BY nit, evaluacion_id
    ) AS ev ON ev.nit = e.proveedor_nit
    WHERE e.emergencia_id = {emergencia_id:String} AND e.tipo = 'ASIGNACION'
    GROUP BY e.id, e.proveedor_nit
)
WHERE if(n_eval > 0,
         score_al_asignar >= (SELECT argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) FROM parametros
                              WHERE emergencia_id IN ({emergencia_id:String}, '*') AND clave = 'score_no_validado_min'),
         nit NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = {emergencia_id:String} AND estado IN ('VALIDADO', 'VALIDADO_CON_ALERTA')))
UNION ALL
SELECT 'IMV', 'cuadre materializado = libro', rubro, abs(comprometido - mv_comprometido) + abs(causado - mv_causado) + abs(pagado - mv_pagado), 0,
       comprometido = mv_comprometido AND causado = mv_causado AND pagado = mv_pagado FROM r
)
ORDER BY invariante, entidad
