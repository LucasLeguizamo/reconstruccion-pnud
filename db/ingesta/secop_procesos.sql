-- Ingesta en procesos_observados (SECOP II, datos abiertos p6dx-8zbt, sin creditos de Croma; HISTORICO §12, ADR 0016). La corren
-- db/ingesta_procesos_secop.sh y el cron de Vercel (web/lib/ciclo, ADR 0032); ClickHouse lee la URL directo (url()).
-- Procesos publicados desde hist_linea_base_desde (linea base pre-crisis + crisis) por:
--   - las entidades del SNGRD: NIT en hist_sngrd_nits (FNGRD, Fiduprevisora como vocera del FNGRD, UNGRD) o con
--     «gestion del riesgo» en el nombre (fondos, unidades, secretarias e institutos territoriales);
--   - el fondo del sismo por nombre (hist_fondo_sismo_patron, Patrimonio Autonomo Fondo Milagro del DL 1379: su NIT
--     830054060 es el de Fiducoldex y lo comparten otros patrimonios, por eso va por nombre; en SoQL, LIKE por cada nombre).
-- Un proceso no es un contrato: el contrato que sale de el esta en contratos_observados (secop_contratos.sql) y se cruza
-- por id_portafolio = proceso_de_compra. La clase de gasto (transferencia, convenio, compra) la pone v_procesos_std.
-- Persona natural (Ley 1581): el documento del adjudicatario no es un NIT de empresa (9 digitos que empiezan por 8 o 9,
-- o 10 con el digito de verificacion). Se guarda PN-<hash> y 'Persona natural'.
-- Valores en pesos (ADR 0030): con decimales en SECOP; se leen como Decimal128 y se redondean al peso.
-- Idempotente: ReplacingMergeTree por id_proceso, reingestar no duplica.
-- ponytail: relee todo el recorte (~18.000 filas, segundos). Incremental por fecha_de_ultima_publicaci cuando pase de ~100.000.
-- ponytail: el filtro por nombre en SoQL es un superconjunto; la regla exacta (hist_sngrd_entidad_patron sin tildes) esta en v_procesos_std.
SELECT concat('filtros: desde ', d, ', NIT del SNGRD ', n, ', fondo del sismo ', f)
FROM (SELECT (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_linea_base_desde') AS d, (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits') AS n, (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron') AS f)
WHERE throwIf(d = '' OR n = '' OR f = '', 'faltan hist_linea_base_desde / hist_sngrd_nits / hist_fondo_sismo_patron: aplicar db/schema.sql') = 0;

INSERT INTO procesos_observados (id_proceso, id_portafolio, referencia, nit_entidad, entidad, departamento_entidad, ciudad_entidad,
  orden_entidad, unidad_contratacion, descripcion, fase, fecha_publicacion, fecha_ultima_publicacion, id_contrato, precio_base, modalidad,
  justificacion, duracion, unidad_duracion, proveedores_invitados, respuestas, estado_procedimiento, estado_apertura, estado_resumen,
  adjudicado, id_adjudicacion, persona_natural, proveedor_id, proveedor, valor_adjudicado, unspsc, tipo_de_contrato, url)
SELECT id_del_proceso, id_del_portafolio, referencia_del_proceso, nit_entidad, entidad, departamento_entidad, ciudad_entidad, ordenentidad,
  nombre_de_la_unidad_de, descripci_n_del_procedimiento, fase,
  parseDateTime64BestEffortOrNull(fecha_de_publicacion_del, 3, 'UTC'), parseDateTime64BestEffortOrNull(fecha_de_ultima_publicaci, 3, 'UTC'),
  id_contrato, toInt64(round(toDecimal128OrZero(precio_base, 4))), modalidad_de_contratacion, justificaci_n_modalidad_de, duracion, unidad_de_duracion,
  toUInt32OrZero(proveedores_invitados), toUInt32OrZero(respuestas_al_procedimiento), estado_del_procedimiento,
  estado_de_apertura_del_proceso, estado_resumen, adjudicado = 'Si', id_adjudicacion,
  match(nit_del_proveedor_adjudicado, '^[0-9]+$') AND NOT match(nit_del_proveedor_adjudicado, '^[89][0-9]{8}[0-9]?$') AS pn,
  multiIf(pn, concat('PN-', substring(hex(SHA256(nit_del_proveedor_adjudicado)), 1, 16)),
          nit_del_proveedor_adjudicado IN ('No Definido', 'No definido', 'No Adjudicado'), '', nit_del_proveedor_adjudicado),
  multiIf(pn, 'Persona natural', nombre_del_proveedor IN ('No Definido', 'No definido', 'No Adjudicado'), '', nombre_del_proveedor),
  toInt64(round(toDecimal128OrZero(valor_total_adjudicacion, 4))), replaceRegexpOne(codigo_principal_de_categoria, '^V1\\.', ''), tipo_de_contrato, urlproceso
FROM url(concat('https://www.datos.gov.co/resource/p6dx-8zbt.csv?$limit=200000&$order=id_del_proceso&$select=id_del_proceso,id_del_portafolio,referencia_del_proceso,nit_entidad,entidad,departamento_entidad,ciudad_entidad,ordenentidad,nombre_de_la_unidad_de,descripci_n_del_procedimiento,fase,fecha_de_publicacion_del,fecha_de_ultima_publicaci,id_contrato,precio_base,modalidad_de_contratacion,justificaci_n_modalidad_de,duracion,unidad_de_duracion,proveedores_invitados,respuestas_al_procedimiento,estado_del_procedimiento,estado_de_apertura_del_proceso,estado_resumen,adjudicado,id_adjudicacion,nit_del_proveedor_adjudicado,nombre_del_proveedor,valor_total_adjudicacion,codigo_principal_de_categoria,tipo_de_contrato,urlproceso&$where=',
    encodeURLComponent(concat('fecha_de_publicacion_del >= ''', (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_linea_base_desde'), ''' AND (nit_entidad in (',
      (SELECT arrayStringConcat(arrayMap(x -> concat('''', x, ''''), extractAll(valor_txt, '[0-9]+')), ',')
       FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits'),
      ') OR upper(entidad) like ''%GESTION DEL RIESGO%'' OR upper(entidad) like ''%GESTIÓN DEL RIESGO%''',
      ' OR upper(entidad) like ''%GESTIÓN DE RIESGOS%'' OR upper(entidad) like ''%GESTION DE RIESGOS%'' OR ',
      (SELECT arrayStringConcat(arrayMap(a -> concat('upper(entidad) like ''%', upper(a), '%'''), splitByChar('|', valor_txt)), ' OR ')
       FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron'), ')'))),
  CSVWithNames, 'id_del_proceso String, id_del_portafolio String, referencia_del_proceso String, nit_entidad String, entidad String, departamento_entidad String, ciudad_entidad String, ordenentidad String, nombre_de_la_unidad_de String, descripci_n_del_procedimiento String, fase String, fecha_de_publicacion_del String, fecha_de_ultima_publicaci String, id_contrato String, precio_base String, modalidad_de_contratacion String, justificaci_n_modalidad_de String, duracion String, unidad_de_duracion String, proveedores_invitados String, respuestas_al_procedimiento String, estado_del_procedimiento String, estado_de_apertura_del_proceso String, estado_resumen String, adjudicado String, id_adjudicacion String, nit_del_proveedor_adjudicado String, nombre_del_proveedor String, valor_total_adjudicacion String, codigo_principal_de_categoria String, tipo_de_contrato String, urlproceso String');

SELECT concat('OK: ', toString(count()), ' procesos en procesos_observados') FROM procesos_observados FINAL;
