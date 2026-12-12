-- 13 · Chequeo de invariantes (PARAMETROS §2) y de salud del libro. Una fila por chequeo, ok = 1 si se cumple.
-- I0 ids repetidos en el libro (falla la deduplicacion) · I1 comprometido <= tope salvo rubro con evento SOBREGIRO ·
-- I2 causado <= comprometido · I3 pagado <= causado · I4a factura sin asignacion existente ·
-- I4b asignacion a proveedor sin validar · IMV el cuadre materializado coincide con el libro.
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
SELECT 'I4b', 'asignaciones a proveedor sin validar', '', toInt64(count()), 0, count() = 0
FROM eventos_libro AS e
WHERE e.emergencia_id = {emergencia_id:String} AND e.tipo = 'ASIGNACION'
  AND e.proveedor_nit NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = {emergencia_id:String} AND estado IN ('VALIDADO', 'VALIDADO_CON_ALERTA'))
UNION ALL
SELECT 'IMV', 'cuadre materializado = libro', rubro, abs(comprometido - mv_comprometido) + abs(causado - mv_causado) + abs(pagado - mv_pagado), 0,
       comprometido = mv_comprometido AND causado = mv_causado AND pagado = mv_pagado FROM r
)
ORDER BY invariante, entidad
