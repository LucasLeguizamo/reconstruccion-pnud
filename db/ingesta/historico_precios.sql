-- Precios unitarios de la TVEC (docs/HISTORICO.md): lineas de v_tvec_lineas reconocidas por precio_item_regla ->
-- precios_referencia, fuente 'TVEC', fuente_id = TVEC:orden:linea. 0 creditos de Croma. Idempotente (ReplacingMergeTree).
-- La corren db/historico.sh y el cron de Vercel (web/lib/ciclo, ADR 0032), despues de la ingesta de la TVEC.
INSERT INTO precios_referencia (item_catalogo, region, fecha, fuente_id, precio_unitario, unspsc_code, fuente, as_of)
SELECT l.item_catalogo, l.region, l.fecha, concat('TVEC:', l.orden_id, ':', toString(l.linea)), l.precio_unitario,
       c.unspsc_code, 'TVEC', now64(3)
FROM v_tvec_lineas AS l
LEFT JOIN (SELECT codigo, unspsc_code FROM catalogo_items FINAL) AS c ON c.codigo = l.item_catalogo
WHERE l.item_catalogo != '';

SELECT concat('OK: ', toString(count()), ' precios unitarios de la TVEC en precios_referencia') FROM precios_referencia FINAL WHERE fuente = 'TVEC';
