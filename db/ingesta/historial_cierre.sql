-- Experiencia previa de los contratistas, paso 3 de 3: los NIT consultados ({nits:Array(String)}, todos los lotes) sin
-- ningun contrato previo quedan con n_previos = 0 (consultado, sin historial), con la misma {version:UInt64}.
INSERT INTO proveedor_historial (nit, corte, n_previos, n_secop_i, n_secop_ii, valor_previo_total, mayor_previo, version)
SELECT arrayJoin({nits:Array(String)}) AS nit, toDate((SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde')), 0, 0, 0, 0, 0, {version:UInt64}
WHERE nit NOT IN (SELECT nit FROM proveedor_historial WHERE version = {version:UInt64});

SELECT concat('OK: ', toString(count()), ' NIT en proveedor_historial (corte ', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'), '): ', toString(countIf(n_previos > 0)),
  ' con contratos previos, ', toString(countIf(n_previos = 0)), ' sin historial, ', toString(countIf(n_descartados > 0)),
  ' con valores atipicos descartados')
FROM proveedor_historial FINAL WHERE version = {version:UInt64};
