-- FNGRD, paso 2 (ADR 0018): los procesos de SECOP II del operador de pago de cada FIC, releidos de p6dx-8zbt (datos
-- abiertos, 0 creditos de Croma) para tener su estado del dia. ClickHouse lee la URL directo (url()), sin pasar por el
-- proceso que corre el ciclo. {mapa:String} = contenido de db/fuentes/fngrd_sismo_operadores.csv (fic, territorio,
-- operador, id_proceso). Idempotente: ReplacingMergeTree por (fic, id_proceso).
-- Valores en pesos (ADR 0030): SECOP los publica con decimales; se leen como Decimal128 y se redondean al peso.
INSERT INTO operadores_fngrd (fic, territorio, operador, id_proceso, id_portafolio, nit_entidad, entidad, estado,
  adjudicado, precio_base, valor_adjudicado, fecha_publicacion, url)
WITH (SELECT mapFromArrays(groupArray(id_proceso), groupArray(concat(fic, '|', territorio, '|', operador)))
      FROM format(CSVWithNames, 'fic String, territorio String, operador String, id_proceso String', {mapa:String})) AS m,
     splitByChar('|', m[id_del_proceso]) AS v
SELECT v[1], v[2], v[3], id_del_proceso, id_del_portafolio, nit_entidad, entidad, estado_del_procedimiento, adjudicado,
  toInt64(round(toDecimal128OrZero(precio_base, 4))), toInt64(round(toDecimal128OrZero(valor_total_adjudicacion, 4))),
  parseDateTime64BestEffortOrNull(fecha_de_publicacion_del, 3, 'UTC'), extract(urlproceso, 'https?://[^" ]+')
FROM url(concat('https://www.datos.gov.co/resource/p6dx-8zbt.csv?$limit=1000&$select=',
    'id_del_proceso,id_del_portafolio,nit_entidad,entidad,estado_del_procedimiento,adjudicado,precio_base,valor_total_adjudicacion,fecha_de_publicacion_del,urlproceso',
    '&$where=', encodeURLComponent(concat('id_del_proceso in (',
      (SELECT arrayStringConcat(groupArray(concat('''', id_proceso, '''')), ',')
       FROM format(CSVWithNames, 'fic String, territorio String, operador String, id_proceso String', {mapa:String})), ')'))),
  CSVWithNames, 'id_del_proceso String, id_del_portafolio String, nit_entidad String, entidad String, estado_del_procedimiento String,
    adjudicado String, precio_base String, valor_total_adjudicacion String, fecha_de_publicacion_del String, urlproceso String');

-- Cada proceso del mapa tiene que haber vuelto de p6dx en esta corrida (ingestado en los ultimos 10 minutos; dos ciclos no
-- se pisan, ADR 0032): si no, su estado seria el de una corrida vieja.
SELECT concat('OK: ', toString(n), ' procesos de operadores de pago en operadores_fngrd')
FROM (SELECT count() AS n FROM operadores_fngrd FINAL
      WHERE ingestado_ts >= now64(3) - toIntervalMinute(10)
        AND id_proceso IN (SELECT id_proceso FROM format(CSVWithNames, 'fic String, territorio String, operador String, id_proceso String', {mapa:String})))
WHERE throwIf(n != (SELECT count() FROM format(CSVWithNames, 'fic String, territorio String, operador String, id_proceso String', {mapa:String})),
  'p6dx no devolvio todos los procesos de db/fuentes/fngrd_sismo_operadores.csv') = 0;

-- Aviso: procesos de dispersion del apoyo economico temporal en SECOP II que el CSV no vincula a un FIC.
-- ponytail: el patron de descubrimiento es texto fijo y solo mira SECOP II; pasa a PARAMETROS si hay que ajustarlo por emergencia.
SELECT concat('AVISO: proceso de dispersion del apoyo sin vincular a un FIC en db/fuentes/fngrd_sismo_operadores.csv: ', id_del_proceso, ' ', entidad)
FROM url(concat('https://www.datos.gov.co/resource/p6dx-8zbt.csv?$limit=1000&$select=id_del_proceso,entidad&$where=',
    encodeURLComponent(concat('fecha_de_publicacion_del >= ''',
      (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde'),
      ''' AND upper(descripci_n_del_procedimiento) like ''%DISPERSI%'' AND upper(descripci_n_del_procedimiento) like ''%APOYO ECON_MICO TEMPORAL%''',
      ' AND id_del_proceso not in (',
      (SELECT arrayStringConcat(groupArray(concat('''', id_proceso, '''')), ',')
       FROM format(CSVWithNames, 'fic String, territorio String, operador String, id_proceso String', {mapa:String})), ')'))),
  CSVWithNames, 'id_del_proceso String, entidad String');
