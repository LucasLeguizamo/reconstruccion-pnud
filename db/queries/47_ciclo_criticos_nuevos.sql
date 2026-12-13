-- 47 · Contratos que pasan a CRITICO desde la corrida anterior (v_auditoria_delta, ADR 0022), de mayor a menor valor, para el
-- resumen del ciclo. Lo usan db/ciclo.sh y el cron de Vercel (web/lib/ciclo, ADR 0032). La vista ya redacta a la persona
-- natural (NIT vacio y «Persona natural», Ley 1581, ADR 0024).
SELECT id_contrato, entidad, proveedor, nit_proveedor, toString(round(valor / 1e6, 1)) AS valor_millones,
       nivel_anterior, toString(score_anterior) AS score_anterior, nivel_actual, toString(score_actual) AS score_actual
FROM v_auditoria_delta WHERE critico_nuevo ORDER BY valor DESC LIMIT 50;
