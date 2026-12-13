-- 08 · Sobreprecio por linea de factura. PARAMETROS §4.
-- Referencia, en orden: (1) LOCAL = mediana del item en OTRAS facturas de la emergencia (sin las rechazadas) si n >= n_min_mediana_local,
-- (2) EXTERNA = mediana de precios_referencia de los ultimos ventana_referencia_meses (regional si hay, si no nacional); el
--     detalle nombra la fuente de esas filas (TVEC, CCE_AMP_2026, SECOP...): no todas vienen de SECOP (ADR 0015),
-- (3) TECHO = precio_techo del catalogo. La referencia se multiplica por prima_emergencia antes de comparar.
-- z_robusto = (precio - mediana) / (1.4826 x MAD), solo con referencia LOCAL y MAD > 0 (con MAD = 0 no hay z).
-- BLOQUEA si ratio > sobreprecio_bloqueo o z > z_bloqueo. ALERTA si ratio > sobreprecio_alerta o z > z_alerta.
-- valor = ratio contra la referencia ajustada. El detalle muestra tambien el % contra la referencia sin prima.
-- Parametros: {emergencia_id:String}, {factura_id:String} ('' = barrido), {as_of:DateTime64(3, 'UTC')}
WITH
(x -> reverse(arrayStringConcat(extractAll(reverse(toString(toInt64(x))), '\\d{1,3}'), '.'))) AS cop,
prm AS (
    SELECT clave, valor_num AS v
    FROM parametros_vigentes(emergencia_id = {emergencia_id:String}, a_fecha = {as_of:DateTime64(3, 'UTC')})
    WHERE clave IN ('sobreprecio_alerta', 'sobreprecio_bloqueo', 'z_alerta', 'z_bloqueo', 'n_min_mediana_local', 'ventana_referencia_meses', 'prima_emergencia')
),
cand AS (
    SELECT factura_id, linea, item_catalogo AS item, precio_unitario AS precio, cantidad, substring(municipio_dane, 1, 2) AS region
    FROM factura_items
    WHERE emergencia_id = {emergencia_id:String} AND ({factura_id:String} = '' OR factura_id = {factura_id:String})
),
pares AS (
    SELECT c.factura_id AS factura_id, c.linea AS linea, o.precio_unitario AS o_precio
    FROM cand AS c
    INNER JOIN
    (
        SELECT item_catalogo, factura_id, precio_unitario FROM factura_items
        WHERE emergencia_id = {emergencia_id:String}
          AND factura_id NOT IN (SELECT factura_id FROM eventos_libro WHERE emergencia_id = {emergencia_id:String} AND tipo = 'RECHAZO' AND factura_id != '')
          -- solo facturas cargadas hasta as_of: reconstruir una alerta a una fecha no puede mirar el futuro
          AND factura_id IN (SELECT id FROM facturas WHERE emergencia_id = {emergencia_id:String} AND ts <= {as_of:DateTime64(3, 'UTC')})
    ) AS o ON o.item_catalogo = c.item
    WHERE o.factura_id != c.factura_id
),
med AS (
    SELECT factura_id, linea, count() AS n, quantileExact(0.5)(o_precio) AS mediana
    FROM pares GROUP BY factura_id, linea
),
dev AS (
    SELECT p.factura_id AS factura_id, p.linea AS linea, quantileExact(0.5)(abs(p.o_precio - m.mediana)) AS mad
    FROM pares AS p INNER JOIN med AS m ON p.factura_id = m.factura_id AND p.linea = m.linea
    GROUP BY p.factura_id, p.linea
),
secop AS (
    SELECT c.factura_id AS factura_id, c.linea AS linea,
           countIf(r.region = c.region) AS n_reg, quantileExactIf(0.5)(r.precio_unitario, r.region = c.region) AS med_reg,
           count() AS n_nal, quantileExact(0.5)(r.precio_unitario) AS med_nal,
           arrayStringConcat(arraySort(if(n_reg > 0, groupUniqArrayIf(r.fuente, r.region = c.region), groupUniqArray(r.fuente))), '+') AS fuentes
    FROM cand AS c
    INNER JOIN (SELECT item_catalogo, region, precio_unitario, fecha, fuente FROM precios_referencia FINAL) AS r ON r.item_catalogo = c.item
    WHERE r.fecha <= toDate({as_of:DateTime64(3, 'UTC')})
      AND r.fecha >= toDate({as_of:DateTime64(3, 'UTC')}) - toIntervalMonth(toUInt32((SELECT v FROM prm WHERE clave = 'ventana_referencia_meses')))
    GROUP BY c.factura_id, c.linea
),
cat AS (SELECT codigo, nombre, precio_techo FROM catalogo_items FINAL),
x AS (
    SELECT
        c.factura_id AS factura_id, c.linea AS linea, c.item AS item, cat.nombre AS nombre, c.precio AS precio,
        m.n AS n_local, m.mediana AS mediana_local, d.mad AS mad, s.n_reg AS n_reg, s.n_nal AS n_nal, s.fuentes AS fuentes_ext,
        multiIf(m.n >= (SELECT v FROM prm WHERE clave = 'n_min_mediana_local'), 'LOCAL',
                s.n_nal > 0, 'EXTERNA',
                cat.precio_techo IS NOT NULL, 'TECHO', 'SIN_REFERENCIA') AS fuente_ref,
        multiIf(fuente_ref = 'LOCAL', toFloat64(m.mediana),
                fuente_ref = 'EXTERNA', toFloat64(if(s.n_reg > 0, s.med_reg, s.med_nal)),
                fuente_ref = 'TECHO', toFloat64(cat.precio_techo), 0) AS referencia
    FROM cand AS c
    LEFT JOIN med AS m ON m.factura_id = c.factura_id AND m.linea = c.linea
    LEFT JOIN dev AS d ON d.factura_id = c.factura_id AND d.linea = c.linea
    LEFT JOIN secop AS s ON s.factura_id = c.factura_id AND s.linea = c.linea
    LEFT JOIN cat ON cat.codigo = c.item
),
y AS (
    SELECT *,
        referencia * (SELECT v FROM prm WHERE clave = 'prima_emergencia') AS referencia_ajustada,
        precio / referencia_ajustada AS ratio,
        100 * (precio / referencia - 1) AS pct_sobre_referencia,
        if(fuente_ref = 'LOCAL' AND mad > 0, (precio - mediana_local) / (1.4826 * mad), NULL) AS z_robusto,
        multiIf(ratio > (SELECT v FROM prm WHERE clave = 'sobreprecio_bloqueo') OR coalesce(z_robusto, 0) > (SELECT v FROM prm WHERE clave = 'z_bloqueo'), 'BLOQUEA',
                ratio > (SELECT v FROM prm WHERE clave = 'sobreprecio_alerta') OR coalesce(z_robusto, 0) > (SELECT v FROM prm WHERE clave = 'z_alerta'), 'ALERTA',
                'OK') AS nivel
    FROM x WHERE referencia > 0
)
SELECT
    'SOBREPRECIO' AS regla, nivel, 'FACTURA' AS entidad_tipo, factura_id AS entidad_id, linea,
    round(ratio, 4) AS valor,
    if(nivel = 'BLOQUEA', (SELECT v FROM prm WHERE clave = 'sobreprecio_bloqueo'), (SELECT v FROM prm WHERE clave = 'sobreprecio_alerta')) AS umbral,
    'x referencia ajustada' AS unidad,
    fuente_ref, n_local, toInt64(referencia) AS referencia, toInt64(referencia_ajustada) AS referencia_ajustada,
    round(pct_sobre_referencia, 1) AS pct_sobre_referencia, round(z_robusto, 2) AS z_robusto,
    concat(if(nombre = '', item, nombre), ' a $', cop(precio), '; ',
           multiIf(fuente_ref = 'LOCAL', concat('mediana de esta emergencia $', cop(referencia), ' (n=', n_local, ')'),
                   fuente_ref = 'EXTERNA', concat('referencia ', fuentes_ext, if(n_reg > 0, ' regional', ' nacional'), ' $', cop(referencia)),
                   concat('precio techo $', cop(referencia))),
           ' (', if(pct_sobre_referencia >= 0, '+', ''), toString(round(pct_sobre_referencia)), ' %)',
           if(isNull(z_robusto), '', concat(', z robusto ', toString(round(z_robusto, 1)))),
           ', limite con prima ', toString((SELECT v FROM prm WHERE clave = 'prima_emergencia')), ' = $', cop(referencia_ajustada)) AS detalle
FROM y
WHERE nivel != 'OK'
ORDER BY factura_id, linea
