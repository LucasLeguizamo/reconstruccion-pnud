-- 23 · Cada FIC del FNGRD contra el operador de pago que contrato su territorio (ADR 0018, docs/HISTORICO.md §11).
-- transferencias_fngrd (lo que giro la UNGRD) x operadores_fngrd (procesos del operador en SECOP II, estado del dia)
-- x contratos_observados (contratos de esos procesos: proceso_de_compra = id_portafolio).
-- El contrato del operador paga el servicio de dispersion, no la plata de los hogares: un valor 0 puede ser legitimo
-- (servicio gratuito o por comision). Lo que se mide es cuanto de la plata girada queda escrito en SECOP, y donde.
-- trazabilidad, primera regla que se cumple:
--   CONTRATO             hay contrato y la suma de sus valores es > 0 (contratos_sin_valor dice si alguno va en 0)
--   CONTRATO_SIN_VALOR   hay contrato y todos valen 0
--   PROCESO_CON_PRECIO   no hay contrato; el proceso publica un precio base > 0
--   PROCESO_SIN_PRECIO   no hay contrato; el proceso publica precio base 0
--   SIN_PROCESO_HALLADO  ningun proceso del operador vinculado (ver el patron de busqueda en db/ingesta_fngrd.sh)
-- visible_cop = min(transferido, max(precio base, contratado)); sin_valor_en_secop_cop = transferido - visible_cop.
WITH
    o AS (SELECT fic, operador, id_proceso, id_portafolio, estado, precio_base FROM operadores_fngrd FINAL),
    -- cada portafolio cuenta una vez por FIC: dos procesos con el mismo portafolio no duplican sus contratos
    cf AS (
        SELECT p.fic AS fic, sum(c.n) AS contratos, sum(c.n0) AS contratos_sin_valor, sum(c.v) AS contratado, sum(c.vp) AS pagado
        FROM (SELECT DISTINCT fic, id_portafolio FROM o WHERE id_portafolio != '') AS p
        INNER JOIN (SELECT proceso_de_compra, count() AS n, countIf(valor = 0) AS n0, sum(valor) AS v, sum(valor_pagado) AS vp
                    FROM contratos_observados FINAL WHERE proceso_de_compra IN (SELECT id_portafolio FROM o WHERE id_portafolio != '')
                    GROUP BY proceso_de_compra) AS c ON c.proceso_de_compra = p.id_portafolio
        GROUP BY p.fic),
    of AS (
        SELECT fic, arrayStringConcat(arraySort(groupUniqArray(operador)), ', ') AS operadores, count() AS procesos,
               sum(precio_base) AS precio_base,
               arrayStringConcat(arraySort(groupArray(concat(id_proceso, ' ', toString(estado)))), '; ') AS estados
        FROM o GROUP BY fic),
    f AS (
        SELECT t.territorio AS territorio, t.transferido AS transferido, of.operadores AS operadores, of.procesos AS procesos,
               of.precio_base AS precio_base, of.estados AS estados, cf.contratos AS contratos,
               cf.contratos_sin_valor AS contratos_sin_valor, cf.contratado AS contratado, cf.pagado AS pagado,
               least(t.transferido, toDecimal128(greatest(of.precio_base, cf.contratado), 2)) AS visible
        FROM (SELECT territorio, fic, sum(valor) AS transferido FROM transferencias_fngrd FINAL GROUP BY territorio, fic) AS t
        LEFT JOIN of ON of.fic = t.fic
        LEFT JOIN cf ON cf.fic = t.fic)
SELECT
    if(grouping(territorio) = 1, 'TOTAL', territorio) AS territorio_o_total,
    sum(transferido) AS transferido_cop,
    if(grouping(territorio) = 1, '', any(operadores)) AS operadores,
    sum(procesos) AS procesos,
    sum(precio_base) AS precio_base_cop,
    sum(contratos) AS contratos,
    sum(contratos_sin_valor) AS contratos_sin_valor,
    sum(contratado) AS contratado_cop,
    sum(pagado) AS pagado_secop_cop,
    sum(visible) AS visible_cop,
    transferido_cop - visible_cop AS sin_valor_en_secop_cop,
    if(grouping(territorio) = 1, '', multiIf(contratos > 0 AND contratado_cop > 0, 'CONTRATO', contratos > 0, 'CONTRATO_SIN_VALOR',
        procesos > 0 AND precio_base_cop > 0, 'PROCESO_CON_PRECIO', procesos > 0, 'PROCESO_SIN_PRECIO', 'SIN_PROCESO_HALLADO')) AS trazabilidad,
    if(grouping(territorio) = 1, '', any(estados)) AS procesos_estado
FROM f
GROUP BY territorio WITH ROLLUP
ORDER BY grouping(territorio), transferido_cop DESC
