-- 14 · Score del proveedor desglosado por senal S1-S8, con fuente y as_of de Croma. PARAMETROS §5.
-- Una fila por senal de la evaluacion VIGENTE del proveedor. score_total = Σ puntos (tope 100).
-- decision_calculada aplica score_alerta_min y score_no_validado_min y debe coincidir con proveedores.estado.
-- Parametros: {emergencia_id:String}, {nit:String} ('' = todos)
WITH
prm AS (
    SELECT clave, argMax(valor_num, (emergencia_id != '*', vigente_desde, version)) AS v
    FROM parametros WHERE emergencia_id IN ({emergencia_id:String}, '*') AND clave IN ('score_alerta_min', 'score_no_validado_min')
    GROUP BY clave
),
p AS (
    SELECT nit, razon_social, estado, evaluacion_id FROM proveedores FINAL
    WHERE emergencia_id = {emergencia_id:String} AND ({nit:String} = '' OR nit = {nit:String})
)
SELECT
    p.nit AS nit, p.razon_social AS razon_social, p.estado AS estado_registrado,
    least(sum(s.puntos) OVER (PARTITION BY p.nit), 100) AS score_total,
    multiIf(score_total >= (SELECT v FROM prm WHERE clave = 'score_no_validado_min'), 'NO_VALIDADO',
            score_total >= (SELECT v FROM prm WHERE clave = 'score_alerta_min'), 'VALIDADO_CON_ALERTA', 'VALIDADO') AS decision_calculada,
    s.codigo AS senal, s.disparada AS disparada, s.puntos AS puntos, s.valor AS valor, s.umbral AS umbral,
    s.fuente AS fuente, s.croma_endpoint AS croma_endpoint, s.as_of AS as_of, s.fuente_simulada AS fuente_simulada, s.detalle AS detalle
FROM p
INNER JOIN proveedor_senales AS s ON s.emergencia_id = {emergencia_id:String} AND s.nit = p.nit AND s.evaluacion_id = p.evaluacion_id
ORDER BY p.nit, s.codigo
