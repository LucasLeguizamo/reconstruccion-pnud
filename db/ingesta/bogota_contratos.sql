-- Ingesta de contratos_bogota (ADR 0038, PARAMETROS §28): todos los contratos firmados por entidades del Distrito en los
-- ultimos bog_ventana_dias, desde SECOP II (datos abiertos jbjy-vk9h, sin creditos de Croma). ClickHouse lee la URL directo.
-- La corren db/ingesta_bogota.sh y el cron de Vercel (web/lib/ciclo, paso 13).
-- SECOP pone departamento = Distrito Capital tambien a la Gobernacion de Cundinamarca y a la Nacion, que solo tienen su sede
-- en Bogota: orden = Territorial saca a la Nacion, y bog_entidad_patron / bog_entidad_excluye_patron, al resto.
-- Persona natural: misma definicion que el resto de la base (pn_entidad_motivo y pn_efectiva, ADR 0024 y 0029), pero aqui no se
-- guarda documento, nombre ni hash. Valores como Decimal128 (ADR 0030).
-- Idempotente: reingestar actualiza la fila del contrato.
SELECT concat('ventana: ', toString(v), ' dias') FROM (
  SELECT (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'bog_ventana_dias') AS v)
WHERE throwIf(ifNull(v, 0) <= 0, 'falta bog_ventana_dias: aplicar db/schema.sql') = 0;

INSERT INTO contratos_bogota (id_contrato, entidad, sector, estado_contrato, tipo_de_contrato, modalidad, objeto, fecha_firma, fecha_fin,
  persona_natural, proveedor, proveedor_nit, valor, valor_pagado, url)
WITH
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'bog_entidad_patron') AS p_si,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'bog_entidad_excluye_patron') AS p_no,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron') AS p_razon,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_sociedad_patron') AS p_soc,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion') AS p_esal,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_documento_patron') AS p_doc,
  (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_empresa_patron') AS p_nit,
  trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(nombre_entidad), '\\p{Mn}', '')), '[^a-z]+', ' ')) AS ent,
  pn_efectiva(
    toUInt8(tipodocproveedor != 'NIT' AND pn_entidad_motivo(tipodocproveedor, documento_proveedor, proveedor_adjudicado, toUInt8(es_grupo = 'Si'),
      tipo_de_contrato, justificacion_modalidad_de, p_razon, p_soc, p_esal) = ''),
    documento_proveedor, proveedor_adjudicado, p_doc, p_nit, p_razon) AS pn
SELECT id_contrato, trimBoth(replaceRegexpAll(nombre_entidad, '[*/]+|\\((oficial|OFICIAL)\\)|^\\(|\\)$', '')), sector, estado_contrato, tipo_de_contrato,
  modalidad_de_contratacion, trimBoth(replaceRegexpAll(objeto_del_contrato, '\\s+', ' ')), firma,
  parseDateTime64BestEffortOrNull(fecha_de_fin_del_contrato, 3, 'UTC'), pn, if(pn = 1, 'Persona natural', proveedor_adjudicado), if(pn = 1, '', documento_proveedor),
  toInt64(round(toDecimal128OrZero(valor_del_contrato, 4))), toInt64(round(toDecimal128OrZero(valor_pagado, 4))), urlproceso
FROM (
  SELECT *, parseDateTime64BestEffortOrNull(fecha_de_firma, 3, 'UTC') AS firma
  FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$select=id_contrato,nombre_entidad,sector,estado_contrato,tipo_de_contrato,modalidad_de_contratacion,justificacion_modalidad_de,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_pagado,urlproceso&$where=',
      encodeURLComponent(concat('departamento=''Distrito Capital de Bogotá'' AND orden=''Territorial'' AND fecha_de_firma >= ''',
        toString(today() - toIntervalDay((SELECT toUInt32(valor_num) FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'bog_ventana_dias'))), ''''))),
    CSVWithNames, 'id_contrato String, nombre_entidad String, sector String, estado_contrato String, tipo_de_contrato String, modalidad_de_contratacion String, justificacion_modalidad_de String, objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String, documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_pagado String, urlproceso String')
)
WHERE firma IS NOT NULL AND match(ent, p_si) AND NOT match(ent, p_no);

-- Control: ninguna persona natural quedo con documento o nombre, y hay contratos en la ventana.
SELECT concat('OK: ', toString(count()), ' contratos de Bogota, el mas reciente del ', toString(toDate(max(fecha_firma))))
FROM v_contratos_bogota
HAVING throwIf(count() = 0, 'ERROR: ningun contrato de Bogota en la ventana') = 0
   AND throwIf(countIf(persona_natural = 1 AND (proveedor_nit != '' OR proveedor != 'Persona natural')) > 0, 'ERROR: persona natural identificada (Ley 1581)') = 0;
