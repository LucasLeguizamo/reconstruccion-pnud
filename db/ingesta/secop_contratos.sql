-- Ingesta en contratos_observados (SECOP II, datos abiertos jbjy-vk9h, sin creditos de Croma). La corren db/ingesta_secop.sh
-- y el cron de Vercel (web/lib/ciclo, ADR 0032); ClickHouse lee la URL directo (url()). Cuatro recortes, todos en un INSERT:
--   1. todos los contratos de urgencia manifiesta;
--   2. los del Sistema Nacional de Gestion del Riesgo que contratan por otro regimen (NORMATIVA §7, Ley 1523 art. 66):
--      entidades con NIT en hist_sngrd_nits (FNGRD, UNGRD, Fiduprevisora como vocera del FNGRD) o con «gestion del
--      riesgo» en el nombre (fondos, unidades y secretarias territoriales), firmados desde hist_linea_base_desde o sin fecha.
--      La vista v_contratos_std les pone el regimen (PARAMETROS §20). Tambien el fondo del sismo por nombre
--      (hist_fondo_sismo_patron: Patrimonio Autonomo Fondo Milagro, DL 1379, cuyo NIT es el de Fiducoldex; ADR 0018);
--   3. los de regimen especial (modalidad «Contratacion regimen especial», con o sin ofertas) de cualquier entidad, firmados
--      desde hist_crisis_desde, cuyo objeto menciona el sismo (hist_crisis_patron): gobernaciones, alcaldias y empresas de
--      desarrollo del ambito que contratan por el art. 66 sin llamarse «gestion del riesgo» (HISTORICO §12, ADR 0016).
--      Es un superconjunto: la vista decide si es art. 66 (ESPECIAL_DESASTRE) o el regimen propio de la entidad.
--      SoQL no tiene regex: LIKE por cada raiz de hist_crisis_patron (la vista aplica el patron exacto);
--   4. los de los operadores de pago de los FIC del FNGRD (operadores_fngrd, que carga antes db/ingesta/fngrd_operadores.sql), ADR 0018.
-- ponytail: el filtro por nombre en SoQL es un superconjunto; la regla exacta es hist_sngrd_entidad_patron en la vista.
-- El proveedor que SECOP llama persona natural (tipo de documento distinto de NIT) se guarda como PN-<hash> salvo que pn_entidad_motivo
-- pruebe que es una entidad (ADR 0029): entonces conserva NIT y razon social y va por la ruta de empresa.
-- Valores en pesos (ADR 0030): SECOP los publica con decimales; toInt64OrZero daba 0 con ellos. Se leen como Decimal128 y se
-- redondean al peso.
-- {solo_ids:String} = 'id1,id2' trae solo esos contratos y corre el control (prueba de db/test/verificar.sh); '' = los cuatro recortes.
-- Idempotente: ReplacingMergeTree por id_contrato, reingestar no duplica (un contrato que cae en varios recortes queda una vez).
-- ponytail: relee todo el indice (~9.300 filas, segundos). Incremental por fecha con solape (SPEC 1.2) cuando pase de ~100.000.

-- Los filtros salen de parametros_vigentes('historico'); sin ellos no se ingesta (aplicar db/schema.sql).
SELECT concat('filtros: linea base desde ', d, ', crisis desde ', c, ', NIT del SNGRD ', n, ', fondo del sismo ', f)
FROM (SELECT
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_linea_base_desde') AS d,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS c,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits') AS n,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron') AS f)
WHERE throwIf(d = '' OR c = '' OR n = '' OR f = '', 'faltan hist_linea_base_desde / hist_crisis_desde / hist_sngrd_nits / hist_fondo_sismo_patron: aplicar db/schema.sql') = 0;

SELECT if(count() = 0, 'AVISO: operadores_fngrd vacia; no se traen contratos de operadores de pago (consulta 23 los vera como sin contrato)',
  concat(toString(count()), ' portafolios de operadores de pago del FNGRD'))
FROM (SELECT DISTINCT id_portafolio FROM operadores_fngrd FINAL WHERE id_portafolio != '');

INSERT INTO contratos_observados (id_contrato, proceso_de_compra, nit_entidad, entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion, unspsc, objeto, fecha_firma, fecha_fin, persona_natural, proveedor_id, proveedor,
  valor, valor_facturado, valor_pagado, url, modalidad, fecha_inicio, dias_adicionados, orden_entidad, sector, origen_recursos,
  destino_gasto, es_pyme, valor_pendiente_ejecucion, duracion, localizacion, ultima_actualizacion,
  tipo_doc_proveedor, es_grupo, proveedor_entidad_motivo)
SELECT id_contrato, proceso_de_compra, nit_entidad, nombre_entidad, departamento, ciudad, estado_contrato,
  tipo_de_contrato, justificacion_modalidad_de, replaceRegexpOne(codigo_de_categoria_principal, '^V1\\.', ''),
  objeto_del_contrato, parseDateTime64BestEffortOrNull(fecha_de_firma, 3, 'UTC'), parseDateTime64BestEffortOrNull(fecha_de_fin_del_contrato, 3, 'UTC'),
  tipodocproveedor != 'NIT' AND motivo = '' AS pn,
  if(pn, concat('PN-', substring(hex(SHA256(documento_proveedor)), 1, 16)), documento_proveedor),
  if(pn, 'Persona natural', proveedor_adjudicado),
  toInt64(round(toDecimal128OrZero(valor_del_contrato, 4))), toInt64(round(toDecimal128OrZero(valor_facturado, 4))),
  toInt64(round(toDecimal128OrZero(valor_pagado, 4))), urlproceso,
  modalidad_de_contratacion, parseDateTime64BestEffortOrNull(fecha_de_inicio_del_contrato, 3, 'UTC'), toInt32OrZero(dias_adicionados),
  orden, sector, origen_de_los_recursos, destino_gasto, es_pyme, toInt64(round(toDecimal128OrZero(valor_pendiente_de_ejecucion, 4))),
  duraci_n_del_contrato, trimBoth(replaceRegexpAll(localizaci_n, '\\s+', ' ')), parseDateTime64BestEffortOrNull(ultima_actualizacion, 3, 'UTC'),
  tipodocproveedor, toUInt8(es_grupo = 'Si'),
  -- ADR 0029: SECOP llama persona natural a todo proveedor sin tipo NIT. pn_entidad_motivo (db/schema.sql) devuelve la senal de
  -- que es una entidad (grupo, forma de sociedad, NIT de sociedad, convenio del Decreto 092); con senal queda como empresa.
  if(tipodocproveedor != 'NIT', pn_entidad_motivo(tipodocproveedor, documento_proveedor, proveedor_adjudicado, toUInt8(es_grupo = 'Si'),
    tipo_de_contrato, justificacion_modalidad_de,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron'),
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_sociedad_patron'),
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion')), '') AS motivo
FROM (
  SELECT * FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$order=id_contrato&$select=id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion&$where=',
      encodeURLComponent(if({solo_ids:String} != '', concat('id_contrato in (''', replaceAll({solo_ids:String}, ',', ''','''), ''')'),
        'justificacion_modalidad_de=''Urgencia manifiesta'''))), CSVWithNames, 'id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String, estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String, objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String, documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_facturado String, valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String, dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String, valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
  UNION ALL
  SELECT * FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$order=id_contrato&$select=id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion&$where=',
      encodeURLComponent(if({solo_ids:String} != '', concat('id_contrato in (''', replaceAll({solo_ids:String}, ',', ''','''), ''')'),
        concat('justificacion_modalidad_de != ''Urgencia manifiesta'' AND (nit_entidad in (',
        (SELECT arrayStringConcat(arrayMap(x -> concat('''', x, ''''), extractAll(valor_txt, '[0-9]+')), ',')
         FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits'),
        ') OR upper(nombre_entidad) like ''%GESTION DEL RIESGO%'' OR upper(nombre_entidad) like ''%GESTIÓN DEL RIESGO%''',
        ' OR upper(nombre_entidad) like ''%GESTIÓN DE RIESGOS%'' OR upper(nombre_entidad) like ''%GESTION DE RIESGOS%'' OR ',
        (SELECT arrayStringConcat(arrayMap(a -> concat('upper(nombre_entidad) like ''%', upper(a), '%'''), splitByChar('|', valor_txt)), ' OR ')
         FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron'),
        ') AND (fecha_de_firma >= ''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_linea_base_desde'),
        ''' OR (fecha_de_firma IS NULL AND (fecha_de_inicio_del_contrato >= ''',
        (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_linea_base_desde'),
        ''' OR fecha_de_inicio_del_contrato IS NULL)))')))), CSVWithNames, 'id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String, estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String, objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String, documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_facturado String, valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String, dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String, valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
  UNION ALL
  SELECT * FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$order=id_contrato&$select=id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion&$where=',
      encodeURLComponent(if({solo_ids:String} != '', concat('id_contrato in (''', replaceAll({solo_ids:String}, ',', ''','''), ''')'),
        concat('justificacion_modalidad_de != ''Urgencia manifiesta'' AND modalidad_de_contratacion like ''Contratación régimen especial%''',
        ' AND fecha_de_firma >= ''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'),
        ''' AND (upper(objeto_del_contrato) like ''%SISMO%'' OR upper(objeto_del_contrato) like ''%TERREMOTO%'' OR upper(objeto_del_contrato) like ''%SÍSMIC%''',
        ' OR upper(objeto_del_contrato) like ''%SISMIC%'' OR upper(objeto_del_contrato) like ''%TELÚRIC%'' OR upper(objeto_del_contrato) like ''%TELURIC%''',
        ' OR upper(objeto_del_contrato) like ''%10 DE AGOSTO DE 2026%'')')))), CSVWithNames, 'id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String, estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String, objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String, documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_facturado String, valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String, dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String, valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
  UNION ALL
  SELECT * FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$order=id_contrato&$select=id_contrato,proceso_de_compra,nit_entidad,nombre_entidad,departamento,ciudad,estado_contrato,tipo_de_contrato,justificacion_modalidad_de,codigo_de_categoria_principal,objeto_del_contrato,fecha_de_firma,fecha_de_fin_del_contrato,tipodocproveedor,documento_proveedor,proveedor_adjudicado,es_grupo,valor_del_contrato,valor_facturado,valor_pagado,urlproceso,modalidad_de_contratacion,fecha_de_inicio_del_contrato,dias_adicionados,orden,sector,origen_de_los_recursos,destino_gasto,es_pyme,valor_pendiente_de_ejecucion,duraci_n_del_contrato,localizaci_n,ultima_actualizacion&$where=',
      encodeURLComponent(if({solo_ids:String} != '', concat('id_contrato in (''', replaceAll({solo_ids:String}, ',', ''','''), ''')'),
        concat('proceso_de_compra in (''',
        (SELECT arrayStringConcat(groupUniqArray(id_portafolio), ''',''') FROM operadores_fngrd FINAL WHERE id_portafolio != ''),
        ''')')))), CSVWithNames, 'id_contrato String, proceso_de_compra String, nit_entidad String, nombre_entidad String, departamento String, ciudad String, estado_contrato String, tipo_de_contrato String, justificacion_modalidad_de String, codigo_de_categoria_principal String, objeto_del_contrato String, fecha_de_firma String, fecha_de_fin_del_contrato String, tipodocproveedor String, documento_proveedor String, proveedor_adjudicado String, es_grupo String, valor_del_contrato String, valor_facturado String, valor_pagado String, urlproceso String, modalidad_de_contratacion String, fecha_de_inicio_del_contrato String, dias_adicionados String, orden String, sector String, origen_de_los_recursos String, destino_gasto String, es_pyme String, valor_pendiente_de_ejecucion String, duraci_n_del_contrato String, localizaci_n String, ultima_actualizacion String')
);

-- Control (ADR 0030): ningun contrato con valor crudo >= $1 queda guardado como 0. Relee de SECOP solo los guardados en 0
-- (unos cientos) y lee su valor con toFloat64, no con la expresion de la ingesta, para que el control no repita el error que busca.
SELECT concat('OK: ', toString((SELECT count() FROM contratos_observados FINAL WHERE valor >= 1 AND ({solo_ids:String} = '' OR has(splitByChar(',', {solo_ids:String}), id_contrato)))),
  ' contratos con valor crudo >= $1, 0 guardados como 0')
FROM (SELECT count() AS malos
  FROM url(concat('https://www.datos.gov.co/resource/jbjy-vk9h.csv?$limit=200000&$select=id_contrato,valor_del_contrato&$where=',
      encodeURLComponent(concat('id_contrato in (''', (SELECT arrayStringConcat(groupArray(id_contrato), ''',''')
        FROM contratos_observados FINAL WHERE valor = 0 AND ({solo_ids:String} = '' OR has(splitByChar(',', {solo_ids:String}), id_contrato))), ''')'))),
    CSVWithNames, 'id_contrato String, valor_del_contrato String')
  WHERE toFloat64OrZero(valor_del_contrato) >= 0.5)
WHERE throwIf(malos > 0, 'ERROR: hay contratos con valor crudo >= $1 guardados como 0 (ADR 0030): revisar la lectura de valores') = 0;

SELECT concat('OK: ', toString(count()), ' contratos en contratos_observados') FROM contratos_observados FINAL WHERE ({solo_ids:String} = '' OR has(splitByChar(',', {solo_ids:String}), id_contrato));
