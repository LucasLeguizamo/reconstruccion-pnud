-- 02 · Cuadre por rubro RECONSTRUIDO a una fecha: agregacion del libro con ts <= {as_of}.
-- Pesos = ultima REPROGRAMACION hasta esa fecha, total = Σ ADICION - Σ REDUCCION hasta esa fecha,
-- umbrales vigentes a esa fecha. Misma forma de salida que 01_cuadre_actual.
-- Parametros: {emergencia_id:String}, {as_of:DateTime64(3, 'UTC')}
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*') AND vigente_desde <= {as_of:DateTime64(3, 'UTC')}
      AND clave IN ('umbral_alerta', 'umbral_critico', 'umbral_bloqueo')
    GROUP BY clave
),
lib AS (
    SELECT
        sumIf(monto, tipo = 'ADICION') - sumIf(monto, tipo = 'REDUCCION') AS total_vigente,
        argMaxIf(pesos, (ts, id), tipo = 'REPROGRAMACION') AS m
    FROM eventos_libro
    WHERE emergencia_id = {emergencia_id:String} AND ts <= {as_of:DateTime64(3, 'UTC')}
),
por_rubro AS (
    SELECT rubro,
           sumIf(monto, tipo = 'ASIGNACION') - sumIf(monto, tipo = 'LIBERACION') AS comprometido,
           sumIf(monto, tipo = 'RECIBIDO') AS causado,
           sumIf(monto, tipo = 'PAGO') AS pagado
    FROM eventos_libro
    WHERE emergencia_id = {emergencia_id:String} AND ts <= {as_of:DateTime64(3, 'UTC')} AND rubro != 'GLOBAL'
    GROUP BY rubro
),
base AS (
    SELECT arrayJoin(mapKeys(m)) AS rubro, m[rubro] AS peso_ppm, total_vigente FROM lib
),
calc AS (
    SELECT b.rubro AS rubro, b.peso_ppm AS peso_ppm, b.total_vigente AS total_vigente,
           toInt64(intDiv(toInt128(b.total_vigente) * b.peso_ppm, 1000000)) AS tope,
           p.comprometido AS comprometido, p.causado AS causado, p.pagado AS pagado
    FROM base AS b LEFT JOIN por_rubro AS p ON p.rubro = b.rubro
)
SELECT
    {as_of:DateTime64(3, 'UTC')} AS as_of,
    c.rubro AS rubro,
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
ORDER BY c.rubro
