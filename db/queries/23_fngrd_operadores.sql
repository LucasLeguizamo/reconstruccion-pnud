-- 23 · Cada FIC del FNGRD contra el operador de pago que contrato su territorio (ADR 0018, docs/HISTORICO.md §11).
-- transferencias_fngrd (lo que giro la UNGRD) x operadores_fngrd (procesos del operador en SECOP II, estado del dia)
-- x contratos_observados (contratos de esos procesos: proceso_de_compra = id_portafolio). Regla de trazabilidad, en orden:
--   CONTRATO_SIN_VALOR    hay contrato y su valor es 0: lo que se paga a los hogares no se ve en SECOP
--   CONTRATO              hay contrato con valor
--   PROCESO_SIN_CONTRATO  hay proceso del operador pero ningun contrato publicado
--   SIN_RASTRO            ni proceso ni contrato del operador en SECOP II
-- sin_rastro_cop = transferido - contratado: la parte del FIC que SECOP no muestra. La fila TOTAL las suma.
WITH
    o AS (SELECT fic, operador, id_proceso, id_portafolio, estado FROM operadores_fngrd FINAL),
    c AS (SELECT proceso_de_compra, count() AS contratos, sum(valor) AS valor, sum(valor_pagado) AS pagado
          FROM contratos_observados FINAL WHERE proceso_de_compra IN (SELECT id_portafolio FROM o) GROUP BY proceso_de_compra),
    f AS (
        SELECT t.territorio AS territorio, t.fic AS fic, t.transferido AS transferido,
               arrayStringConcat(arraySort(groupUniqArrayIf(o.operador, o.operador != '')), ', ') AS operadores,
               countIf(o.id_proceso != '') AS procesos,
               arrayStringConcat(arraySort(groupArrayIf(concat(o.id_proceso, ' ', toString(o.estado)), o.id_proceso != '')), '; ') AS estados,
               sum(c.contratos) AS contratos, sum(c.valor) AS contratado, sum(c.pagado) AS pagado
        FROM (SELECT territorio, fic, sum(valor) AS transferido FROM transferencias_fngrd FINAL GROUP BY territorio, fic) AS t
        LEFT JOIN o ON o.fic = t.fic
        LEFT JOIN c ON c.proceso_de_compra = o.id_portafolio AND o.id_portafolio != ''
        GROUP BY t.territorio, t.fic, t.transferido
    )
SELECT
    if(grouping(territorio) = 1, 'TOTAL', territorio) AS territorio_o_total,
    sum(transferido) AS transferido_cop,
    if(grouping(territorio) = 1, '', any(operadores)) AS operadores,
    sum(procesos) AS procesos,
    sum(contratos) AS contratos,
    sum(contratado) AS contratado_cop,
    sum(pagado) AS pagado_secop_cop,
    transferido_cop - contratado_cop AS sin_rastro_cop,
    if(grouping(territorio) = 1, '', multiIf(contratos > 0 AND contratado_cop = 0, 'CONTRATO_SIN_VALOR', contratos > 0, 'CONTRATO',
        procesos > 0, 'PROCESO_SIN_CONTRATO', 'SIN_RASTRO')) AS trazabilidad,
    if(grouping(territorio) = 1, '', any(estados)) AS procesos_estado
FROM f
GROUP BY territorio WITH ROLLUP
ORDER BY grouping(territorio), transferido_cop DESC
