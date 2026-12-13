-- 18 · Contratos de la crisis del sismo (docs/HISTORICO.md §4, PARAMETROS §20). Cuantos contratos y cuanto valor cae en
-- cada estado de la marca (CONFIRMADO, CANDIDATO, DESCARTADO, PRE_CRISIS, SIN_FECHA) por departamento estandarizado,
-- con el motivo de la regla. {departamento:String} = codigo DANE de 2 digitos, '' = todos.
SELECT
    departamento_std AS departamento,
    any(departamento_std_nombre) AS nombre,
    crisis_estado,
    any(en_ambito) AS en_ambito,
    count() AS contratos,
    sum(valor) AS valor_cop,
    uniqExact(nit_entidad_std) AS entidades,
    uniqExact(proveedor_id) AS proveedores,
    any(crisis_motivo) AS motivo_ejemplo
FROM v_contratos_std
WHERE crisis_estado NOT IN ('PRE_CRISIS', 'SIN_FECHA')
  AND ({departamento:String} = '' OR departamento_std = {departamento:String})
GROUP BY departamento_std, crisis_estado
ORDER BY contratos DESC
