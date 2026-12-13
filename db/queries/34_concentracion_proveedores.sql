-- 34 · Ranking de concentracion de proveedores en la crisis (v_contratos_std.es_crisis). Solo NIT: las personas naturales
-- se agregan en una fila sin identificar (Ley 1581). Con el score de auditoria de sus contratos y, si se auditaron con
-- Croma (web/scripts/auditoria.ts), su score de proveedor S1-S8. Parametro: {limite:UInt32}.
WITH c AS (SELECT * FROM v_contratos_std WHERE es_crisis AND apto_linea_base),
tot AS (SELECT sum(valor) AS v FROM c),
pa AS (SELECT nit, score, toString(estado) AS estado FROM proveedores FINAL WHERE emergencia_id = 'auditoria'),
sc AS (SELECT proveedor_id, max(score) AS score_max, sum(n_hallazgos) AS hallazgos FROM v_score_contrato WHERE periodo = 'CRISIS' GROUP BY proveedor_id)
SELECT if(c.persona_natural = 1, '(personas naturales)', c.proveedor_id) AS nit, if(c.persona_natural = 1, '', any(c.proveedor)) AS proveedor,
       count() AS contratos, sum(c.valor) AS valor, round(100 * sum(c.valor) / any(tot.v), 2) AS pct_crisis,
       uniqExact(c.nit_entidad_std) AS entidades, groupUniqArray(c.rubro_sugerido) AS rubros, groupUniqArray(c.departamento_std_nombre) AS departamentos,
       any(sc.score_max) AS score_contrato_max, any(pa.score) AS score_proveedor, any(pa.estado) AS estado_proveedor
FROM c CROSS JOIN tot
LEFT JOIN sc ON sc.proveedor_id = c.proveedor_id
LEFT JOIN pa ON pa.nit = c.proveedor_id
GROUP BY nit, c.persona_natural
ORDER BY valor DESC
LIMIT {limite:UInt32}
