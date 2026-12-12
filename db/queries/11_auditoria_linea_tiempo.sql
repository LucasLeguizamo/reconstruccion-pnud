-- 11 · Linea de tiempo de auditoria: cada evento del libro (incluidos RECHAZO y DESBLOQUEO), cada cambio de
-- parametro (version > 1) y cada alerta, con quien, por que y el total vigente DESPUES del evento.
-- El total corrido se calcula sobre todo el libro y luego se filtra al rango pedido.
-- Parametros: {emergencia_id:String}, {desde:DateTime64(3, 'UTC')}, {hasta:DateTime64(3, 'UTC')}
SELECT * FROM
(
    SELECT ts, 'LIBRO' AS origen, toString(tipo) AS tipo, rubro, monto, usuario, actor_id, motivo, regla,
           id AS ref, total_vigente_despues,
           multiIf(tipo = 'RECHAZO', concat('RECHAZADO ', tipo_intentado, ' por ', regla, ': ', motivo),
                   tipo = 'REPROGRAMACION', concat('pesos: ', toString(pesos)),
                   motivo) AS detalle
    FROM
    (
        SELECT *,
            sum(multiIf(tipo = 'ADICION', monto, tipo = 'REDUCCION', -monto, 0))
                OVER (ORDER BY ts, id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW) AS total_vigente_despues
        FROM eventos_libro WHERE emergencia_id = {emergencia_id:String}
    )
    UNION ALL
    SELECT vigente_desde AS ts, 'PARAMETRO', 'CAMBIO_PARAMETRO', '', 0, usuario, '', motivo, clave,
           concat(clave, ' v', toString(version)), 0,
           concat(clave, ' = ', if(valor_txt != '', valor_txt, toString(valor_num)), ' ', unidad) AS detalle
    FROM parametros WHERE emergencia_id IN ({emergencia_id:String}, '*') AND version > 1
    UNION ALL
    SELECT ts, 'ALERTA', concat(toString(nivel), ' ', regla), '', 0, '', '', '', regla, id, 0, detalle
    FROM alertas FINAL WHERE emergencia_id = {emergencia_id:String}
)
WHERE ts >= {desde:DateTime64(3, 'UTC')} AND ts <= {hasta:DateTime64(3, 'UTC')}
ORDER BY ts, ref
