-- 03 · Disponible de UN rubro: lo que la compuerta consulta antes de aceptar una ASIGNACION.
-- Devuelve una fila con tope, comprometido, disponible, estado, firmas exigidas y los dos
-- montos maximos por asignacion (temprano / tardio, PARAMETROS §5). La decision y la
-- serializacion (una cola por emergencia) son de la app: esto solo hace barata la lectura.
-- Lectura fuerte: ejecutar con select_sequential_consistency=1 si hay mas de una replica (ver docs/SCHEMA.md).
-- Parametros: {emergencia_id:String}, {rubro:String}
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v, argMax(valor_txt, (emergencia_id != '*', vigente_desde, version)) AS t
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*')
    GROUP BY clave
),
total AS (SELECT sum(total_delta) AS t FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String}),
peso AS (
    SELECT argMax(pesos[{rubro:String}], (ts, id)) AS ppm
    FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'REPROGRAMACION'
),
mv AS (
    SELECT sum(comprometido) AS comprometido, sum(causado) AS causado, sum(pagado) AS pagado
    FROM cuadre_rubro WHERE emergencia_id = {emergencia_id:String} AND rubro = {rubro:String}
),
x AS (
    SELECT (SELECT t FROM total) AS total_vigente, (SELECT ppm FROM peso) AS peso_ppm,
           toInt64(intDiv(toInt128((SELECT t FROM total)) * (SELECT ppm FROM peso), 1000000)) AS tope,
           comprometido, causado, pagado
    FROM mv
)
SELECT
    {rubro:String} AS rubro,
    total_vigente, peso_ppm, tope, comprometido, causado, pagado,
    tope - comprometido AS disponible,
    round(100 * if(tope = 0, 1, comprometido / tope), 2) AS uso_pct,
    multiIf(
        comprometido > tope, 'SOBREGIRADO',
        if(tope = 0, 1, comprometido / tope) >= (SELECT v FROM prm WHERE clave = 'umbral_bloqueo'), 'BLOQUEADO',
        if(tope = 0, 1, comprometido / tope) >= (SELECT v FROM prm WHERE clave = 'umbral_critico'), 'CRITICO',
        if(tope = 0, 1, comprometido / tope) >= (SELECT v FROM prm WHERE clave = 'umbral_alerta'), 'ALERTA',
        'ABIERTO') AS estado,
    {rubro:String} = (SELECT t FROM prm WHERE clave = 'rubro_reserva') AS es_reserva,
    multiIf({rubro:String} = (SELECT t FROM prm WHERE clave = 'rubro_reserva'), toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_reserva')),
            if(tope = 0, 1, comprometido / tope) >= (SELECT v FROM prm WHERE clave = 'umbral_critico'), toUInt8((SELECT v FROM prm WHERE clave = 'aprobaciones_critico')),
            toUInt8(1)) AS firmas_requeridas,
    toInt64(tope * (SELECT v FROM prm WHERE clave = 'monto_max_temprano')) AS max_asignacion_temprana,
    toInt64(tope * (SELECT v FROM prm WHERE clave = 'monto_max_tardio')) AS max_asignacion_tardia
FROM x
