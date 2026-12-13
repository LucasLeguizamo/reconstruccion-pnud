-- 20 · Calibracion de umbrales con el historico (docs/HISTORICO.md §7, ADR 0009). Para cada regla de observacion
-- (PARAMETROS §14) y para el sobreprecio (§4): el umbral vigente, el percentil del historico PRE_CRISIS donde cae y la
-- fraccion de casos normales que dispararia. Una regla que alerta sobre la mayoria de los casos normales no informa.
-- Umbrales leidos de parametros_vigentes ('observacion' para C1, C2, C4; 'historico' para el resto). Sin parametros.
WITH
prm AS (SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = 'observacion', a_fecha = now64(3))),
(SELECT v FROM prm WHERE clave = 'oc_monto_multiplo') AS c4_mult,
(SELECT v FROM prm WHERE clave = 'oc_monto_min_n') AS c4_min_n,
(SELECT v FROM prm WHERE clave = 'oc_monto_severidad_alta') AS c4_alta,
(SELECT v FROM prm WHERE clave = 'oc_concentracion') AS c2_conc,
(SELECT v FROM prm WHERE clave = 'oc_concentracion_min_contratos') AS c2_min,
(SELECT v FROM prm WHERE clave = 'oc_fracc_ventana_dias') AS c1_dias,
(SELECT v FROM prm WHERE clave = 'oc_fracc_min_contratos') AS c1_min,
(SELECT v FROM prm WHERE clave = 'sobreprecio_alerta') AS sp_alerta,
(SELECT v FROM prm WHERE clave = 'sobreprecio_bloqueo') AS sp_bloqueo,
(SELECT v FROM prm WHERE clave = 'hist_ref_min_obs') AS min_obs,
b AS (SELECT * FROM v_contratos_std WHERE apto_linea_base AND es_urgencia AND periodo = 'PRE_CRISIS'),
c4 AS (
    SELECT b.valor / k.med AS r
    FROM b INNER JOIN (SELECT unspsc, count() AS n, quantileExact(0.5)(valor) AS med FROM b GROUP BY unspsc) AS k USING unspsc
    WHERE k.n >= c4_min_n
),
c2 AS (
    SELECT t.smax / e.total AS s
    FROM (SELECT nit_entidad_std, toYear(fecha_ref) AS y, sum(valor) AS total, count() AS n FROM b GROUP BY nit_entidad_std, y) AS e
    INNER JOIN (SELECT nit_entidad_std, y, max(s) AS smax
                FROM (SELECT nit_entidad_std, toYear(fecha_ref) AS y, proveedor_id, sum(valor) AS s FROM b GROUP BY nit_entidad_std, y, proveedor_id)
                GROUP BY nit_entidad_std, y) AS t USING (nit_entidad_std, y)
    WHERE e.n >= c2_min
),
c1 AS (
    SELECT a.id_contrato, count() AS k
    FROM b AS a INNER JOIN b AS o ON a.nit_entidad_std = o.nit_entidad_std AND a.proveedor_id = o.proveedor_id
    WHERE o.fecha_ref <= a.fecha_ref AND o.fecha_ref > a.fecha_ref - toIntervalDay(toUInt32(c1_dias))
    GROUP BY a.id_contrato
),
sp AS (
    SELECT precio_unitario / quantileExact(0.5)(precio_unitario) OVER (PARTITION BY item_catalogo, substring(descripcion, 1, 40)) AS r,
           count() OVER (PARTITION BY item_catalogo, substring(descripcion, 1, 40)) AS n
    FROM v_tvec_lineas
    WHERE item_catalogo != '' AND fecha < toDate((SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'))
)
SELECT 'C4 monto atipico' AS regla, 'oc_monto_multiplo' AS clave, c4_mult AS umbral, count() AS casos,
       round(countIf(r > c4_mult) / count(), 4) AS fraccion_que_alerta,
       round(quantileExact(0.90)(r), 2) AS p90, round(quantileExact(0.95)(r), 2) AS p95, round(quantileExact(0.99)(r), 2) AS p99,
       'valor del contrato / mediana de su UNSPSC' AS medida
FROM c4
UNION ALL
SELECT 'C4 severidad alta', 'oc_monto_severidad_alta', c4_alta, count(), round(countIf(r >= c4_alta) / count(), 4),
       round(quantileExact(0.90)(r), 2), round(quantileExact(0.95)(r), 2), round(quantileExact(0.99)(r), 2), 'idem'
FROM c4
UNION ALL
SELECT 'C2 concentracion', 'oc_concentracion', c2_conc, count(), round(countIf(s > c2_conc) / count(), 4),
       round(quantileExact(0.90)(s), 2), round(quantileExact(0.95)(s), 2), round(quantileExact(0.99)(s), 2),
       'participacion del primer proveedor en el valor de urgencia de la entidad en el ano'
FROM c2
UNION ALL
SELECT 'C1 fraccionamiento', 'oc_fracc_min_contratos', c1_min, count(), round(countIf(k >= c1_min) / count(), 4),
       quantileExact(0.90)(k), quantileExact(0.95)(k), quantileExact(0.99)(k),
       'contratos de la misma entidad y proveedor en la ventana oc_fracc_ventana_dias'
FROM c1
UNION ALL
SELECT 'Sobreprecio alerta', 'sobreprecio_alerta', sp_alerta, count(), round(countIf(r > sp_alerta) / count(), 4),
       round(quantileExact(0.90)(r), 2), round(quantileExact(0.95)(r), 2), round(quantileExact(0.99)(r), 2),
       'precio unitario TVEC / mediana del mismo producto (item + descripcion, n >= hist_ref_min_obs)'
FROM sp WHERE n >= min_obs
UNION ALL
SELECT 'Sobreprecio retencion', 'sobreprecio_bloqueo', sp_bloqueo, count(), round(countIf(r > sp_bloqueo) / count(), 4),
       round(quantileExact(0.90)(r), 2), round(quantileExact(0.95)(r), 2), round(quantileExact(0.99)(r), 2), 'idem'
FROM sp WHERE n >= min_obs
