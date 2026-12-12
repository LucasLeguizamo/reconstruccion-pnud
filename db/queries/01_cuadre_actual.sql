-- 01 · Cuadre por rubro AHORA (lo que lee el tablero).
-- Lee cuadre_rubro (SummingMergeTree) con sum() + GROUP BY: no depende de que el merge ya ocurriera.
-- tope = total_vigente x peso (ultima REPROGRAMACION). Semaforo con los umbrales de PARAMETROS §2.
-- Parametros: {emergencia_id:String}
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*')
      AND clave IN ('umbral_alerta', 'umbral_critico', 'umbral_bloqueo')
    GROUP BY clave
),
total AS (
    SELECT sum(total_delta) AS total_vigente
    FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String}
),
pesos AS (
    SELECT argMax(pesos, (ts, id)) AS m
    FROM eventos_libro
    WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION'
),
mv AS (
    SELECT rubro, sum(comprometido) AS comprometido, sum(causado) AS causado, sum(pagado) AS pagado
    FROM cuadre_rubro
    WHERE emergencia_id = {emergencia_id:String} AND rubro != 'GLOBAL'
    GROUP BY rubro
),
base AS (
    SELECT
        arrayJoin(mapKeys(m)) AS rubro,
        m[rubro] AS peso_ppm,
        (SELECT total_vigente FROM total) AS total_vigente
    FROM pesos
),
calc AS (
    SELECT
        b.rubro AS rubro, b.peso_ppm AS peso_ppm, b.total_vigente AS total_vigente,
        toInt64(intDiv(toInt128(b.total_vigente) * b.peso_ppm, 1000000)) AS tope,
        mv.comprometido AS comprometido, mv.causado AS causado, mv.pagado AS pagado
    FROM base AS b LEFT JOIN mv ON mv.rubro = b.rubro
)
SELECT
    c.rubro AS rubro,
    r.nombre AS nombre,
    c.peso_ppm / 10000 AS peso_pct,
    c.total_vigente AS total_vigente,
    c.tope AS tope,
    c.comprometido AS comprometido,
    c.causado AS causado,
    c.pagado AS pagado,
    c.tope - c.comprometido AS disponible,
    greatest(c.comprometido - c.tope, 0) AS sobregiro,
    round(100 * if(c.tope = 0, 1, c.comprometido / c.tope), 2) AS uso_pct,
    multiIf(
        c.comprometido > c.tope, 'SOBREGIRADO',
        if(c.tope = 0, 1, c.comprometido / c.tope) >= (SELECT v FROM prm WHERE clave = 'umbral_bloqueo'), 'BLOQUEADO',
        if(c.tope = 0, 1, c.comprometido / c.tope) >= (SELECT v FROM prm WHERE clave = 'umbral_critico'), 'CRITICO',
        if(c.tope = 0, 1, c.comprometido / c.tope) >= (SELECT v FROM prm WHERE clave = 'umbral_alerta'), 'ALERTA',
        'ABIERTO') AS estado
FROM calc AS c
LEFT JOIN (SELECT codigo, nombre, orden FROM rubros FINAL WHERE emergencia_id = {emergencia_id:String}) AS r ON r.codigo = c.rubro
ORDER BY r.orden, c.rubro
