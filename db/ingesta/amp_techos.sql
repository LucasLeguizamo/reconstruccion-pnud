-- Referencia de precio unitario del Acuerdo Marco de Ayudas Humanitarias 2026 de Colombia Compra Eficiente (A14, ADR 0015):
-- los 108 techos (27 productos x 4 regiones; minimo de los precios 2026 sin IVA de la region) en precios_referencia, fuente
-- 'CCE_AMP_2026', una fila por producto y departamento de la region (amp_region_departamento): region = codigo DANE.
-- {json:String} = contenido de db/precios/cce_amp_ayudas_2026_techos.json (lo pasan db/ingesta_amp.sh y web/lib/ciclo).
-- Producto del catalogo CCE -> amp_producto por nombre normalizado (minusculas, sin tildes). Un producto sin regla = error.
-- 0 creditos de Croma. Idempotente: precios_referencia es ReplacingMergeTree por su clave natural.
INSERT INTO precios_referencia (item_catalogo, region, fecha, fuente_id, precio_unitario, unspsc_code, fuente, as_of)
WITH (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '\\s+', ' '))) AS norm
SELECT p.codigo, d.departamento, toDate('2026-01-01'), concat('CCE_AMP_2026:', t.region, ':', t.presentacion), t.min, '', 'CCE_AMP_2026', now64(3)
FROM (SELECT arrayJoin(techos) AS t FROM format(JSONEachRow,
  'techos Array(Tuple(region String, producto String, presentacion String, n_prov UInt8, min Int64, mediana Int64, max Int64))', {json:String})) AS x
INNER JOIN (SELECT codigo, nombre FROM amp_producto FINAL) AS p ON norm(p.nombre) = norm(x.t.producto)
INNER JOIN (SELECT region, departamento FROM amp_region_departamento FINAL WHERE acuerdo = 'CCE_AMP_2026') AS d ON d.region = x.t.region
SETTINGS input_format_skip_unknown_fields = 1;

SELECT concat('OK: ', toString(n), ' techos del AMP de Ayudas Humanitarias 2026 en precios_referencia (', toString(f), ' filas por departamento)')
FROM (SELECT uniqExact(item_catalogo, fuente_id) AS n, count() AS f FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026')
WHERE throwIf(n != 108, 'se esperaban 108 techos (producto x region): revisar amp_producto.nombre') = 0;
