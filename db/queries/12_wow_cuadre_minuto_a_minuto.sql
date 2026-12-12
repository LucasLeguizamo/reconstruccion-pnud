-- 12 · WOW: el cuadre reconstruido instante a instante durante el recorte.
-- Para cada paso de tiempo y cada rubro: total vigente, tope, comprometido, uso y semaforo, todo
-- derivado del libro (ASOF JOIN contra series acumuladas). cambio = 1 cuando el semaforo cambia
-- respecto al paso anterior: con {solo_cambios} = 1 solo salen las filas donde el recorte (o la adicion) movio el semaforo.
-- Umbrales: los vigentes a {hasta}.
-- Parametros: {emergencia_id:String}, {desde:DateTime64(3, 'UTC')}, {hasta:DateTime64(3, 'UTC')}, {paso_s:UInt32}, {solo_cambios:UInt8}
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*') AND vigente_desde <= {hasta:DateTime64(3, 'UTC')}
      AND clave IN ('umbral_alerta', 'umbral_critico', 'umbral_bloqueo')
    GROUP BY clave
),
pasos AS (
    SELECT {desde:DateTime64(3, 'UTC')} + toIntervalSecond(number * {paso_s:UInt32}) AS t
    FROM numbers(intDiv(toUInt32(dateDiff('second', {desde:DateTime64(3, 'UTC')}, {hasta:DateTime64(3, 'UTC')})), {paso_s:UInt32}) + 1)
),
-- Series agregadas por ts: si dos eventos comparten ts (una misma operacion), el ASOF JOIN tomaba una fila
-- cualquiera de ese ts y el acumulado quedaba a medias.
serie_total AS (
    SELECT 1 AS k, ts, sum(sum(multiIf(tipo = 'ADICION', monto, -monto))) OVER (ORDER BY ts ROWS UNBOUNDED PRECEDING) AS total_vigente
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo IN ('ADICION', 'REDUCCION')
    GROUP BY ts
),
serie_pesos AS (
    SELECT ts, kv.1 AS rubro, kv.2 AS peso_ppm
    FROM (SELECT ts, arrayJoin(arrayZip(mapKeys(m), mapValues(m))) AS kv
          FROM (SELECT ts, argMax(pesos, id) AS m FROM eventos_libro
                WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION' GROUP BY ts))
),
serie_comp AS (
    SELECT ts, rubro, sum(sum(multiIf(tipo = 'ASIGNACION', monto, -monto))) OVER (PARTITION BY rubro ORDER BY ts ROWS UNBOUNDED PRECEDING) AS comprometido
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo IN ('ASIGNACION', 'LIBERACION')
    GROUP BY rubro, ts
),
rejilla AS (
    SELECT 1 AS k, t, rubro FROM pasos CROSS JOIN (SELECT DISTINCT rubro FROM serie_pesos) AS r
),
est AS (
    SELECT g.t AS t, g.rubro AS rubro, tt.total_vigente AS total_vigente, pe.peso_ppm AS peso_ppm, co.comprometido AS comprometido,
           toInt64(intDiv(toInt128(tt.total_vigente) * pe.peso_ppm, 1000000)) AS tope
    FROM rejilla AS g
    ASOF LEFT JOIN serie_total AS tt ON g.k = tt.k AND g.t >= tt.ts
    ASOF LEFT JOIN serie_pesos AS pe ON g.rubro = pe.rubro AND g.t >= pe.ts
    ASOF LEFT JOIN serie_comp AS co ON g.rubro = co.rubro AND g.t >= co.ts
),
sem AS (
    SELECT *, tope - comprometido AS disponible,
        if(tope = 0, 1, comprometido / tope) AS uso,
        multiIf(comprometido > tope, 'SOBREGIRADO',
                uso >= (SELECT v FROM prm WHERE clave = 'umbral_bloqueo'), 'BLOQUEADO',
                uso >= (SELECT v FROM prm WHERE clave = 'umbral_critico'), 'CRITICO',
                uso >= (SELECT v FROM prm WHERE clave = 'umbral_alerta'), 'ALERTA', 'ABIERTO') AS estado
    FROM est
)
SELECT * FROM
(
    SELECT t, rubro, total_vigente, tope, comprometido, disponible, round(100 * uso, 2) AS uso_pct, estado,
           lagInFrame(estado, 1, estado) OVER (PARTITION BY rubro ORDER BY t ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS estado_anterior,
           estado != estado_anterior AS cambio
    FROM sem
)
WHERE {solo_cambios:UInt8} = 0 OR cambio
ORDER BY t, rubro
