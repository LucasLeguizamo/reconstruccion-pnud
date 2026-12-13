-- 21 · Referencia de precio unitario por item del catalogo (docs/HISTORICO.md §5): mediana TVEC nacional o regional,
-- dispersion y razon contra el precio techo del catalogo. {region:String} = codigo DANE o 'NAL'; {periodo:String} =
-- 'PRE_CRISIS' | 'CRISIS'. Una razon_p50_techo > 1 dice que el techo esta por debajo del mercado observado: con ese techo,
-- la retencion de pago por SOBREPRECIO (PARAMETROS §4) frenaria compras a precio normal.
SELECT item_catalogo, n, proveedores, entidades, participacion_max_proveedor, p10, p25, p50, p75, p90, mad,
       razon_p90_p50, precio_techo, razon_p50_techo, suficiente, desde, hasta
FROM v_precio_referencia_item
WHERE region = {region:String} AND periodo = {periodo:String}
ORDER BY item_catalogo
