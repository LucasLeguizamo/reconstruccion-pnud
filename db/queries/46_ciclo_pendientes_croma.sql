-- 46 · Contratistas de la crisis que Croma todavia no verifico (NO_AUDITADO; no significa limpios), con su valor. Una fila con
-- el texto del motivo de un paso croma_contratistas OMITIDO. La usan db/ciclo.sh y el cron de Vercel (web/lib/ciclo, ADR 0022 y
-- 0032), con el mismo filtro que lib/auditoria/croma.ts nuevos.
SELECT concat(toString(uniqExact(proveedor_id)), ' contratistas de la crisis por $', toString(round(sum(valor) / 1e6)), ' M') AS pendientes
FROM v_contratos_std
WHERE es_crisis AND persona_natural = 0 AND apto_linea_base
  AND proveedor_id NOT IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria');
