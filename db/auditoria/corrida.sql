-- Corrida completa de la auditoria de contratos (ADR 0010, PARAMETROS §21): evalua TODOS los contratos de contratos_observados
-- con db/queries/30_auditoria_reglas.sql y guarda una fila por contrato x regla incumplida en hallazgos_contrato; A14 (precio
-- unitario contra el AMP de CCE, db/queries/41) va a hallazgos_precio con el mismo corrida_id (su grano es la linea de compra,
-- ADR 0015); y la ficha de la corrida en auditoria_corridas. {corrida:String} = id de la corrida.
-- La corren db/auditoria/correr.sh y el cron de Vercel (web/lib/ciclo, ADR 0032), con insert_deduplication_token =
-- <corrida>-<n> por sentencia: reintentar la misma corrida no duplica. Append-only: nunca borra ni actualiza.
-- version_parametros: hash de las claves aud_*, oc_*, hist_*, amp_*, sobreprecio_* y prima_emergencia vigentes para la
-- pseudo-emergencia 'auditoria' (la misma expresion en las tres sentencias).
INSERT INTO hallazgos_contrato (corrida_id, ts, id_contrato, regla, tipo_regla, aplicacion, regimen, condicion, valor_observado, umbral, unidad,
  severidad, puntos, puntos_ordinario, fuente, url, version_parametros)
SELECT {corrida:String}, now64(3), id_contrato, regla, tipo_regla, aplicacion, regimen, condicion, valor_observado, umbral, unidad, severidad,
  puntos, puntos_ordinario, fuente, url,
  (SELECT lower(hex(cityHash64(arrayStringConcat(arraySort(groupArray(concat(clave, '=', toString(valor_num), '/', valor_txt, '@v', toString(version)))), ';'))))
   FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE match(clave, '^(aud|oc|hist|amp|sobreprecio)_|^prima_emergencia$'))
FROM (
__INCLUIR(db/queries/30_auditoria_reglas.sql)__
) AS r;

INSERT INTO hallazgos_precio (corrida_id, ts, regla, origen, documento_id, linea, emergencia_id, fecha, region, nit, descripcion, producto,
  precio_unitario, precio_presentacion, referencia, referencia_ajustada, razon, nivel, severidad, condicion, fuente, version_parametros)
SELECT {corrida:String}, now64(3), regla, origen, documento_id, linea, emergencia_id, fecha, region, nit, descripcion, producto, precio_unitario,
  precio_presentacion, referencia, referencia_ajustada, razon, nivel, severidad, condicion, fuente,
  (SELECT lower(hex(cityHash64(arrayStringConcat(arraySort(groupArray(concat(clave, '=', toString(valor_num), '/', valor_txt, '@v', toString(version)))), ';'))))
   FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE match(clave, '^(aud|oc|hist|amp|sobreprecio)_|^prima_emergencia$'))
FROM (
__INCLUIR(db/queries/41_a14_precio_unitario.sql)__
) AS r;

INSERT INTO auditoria_corridas (corrida_id, ts, contratos, hallazgos, version_parametros)
SELECT {corrida:String}, now64(3), (SELECT count() FROM contratos_observados FINAL),
  (SELECT count() FROM hallazgos_contrato WHERE corrida_id = {corrida:String}),
  (SELECT lower(hex(cityHash64(arrayStringConcat(arraySort(groupArray(concat(clave, '=', toString(valor_num), '/', valor_txt, '@v', toString(version)))), ';'))))
   FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE match(clave, '^(aud|oc|hist|amp|sobreprecio)_|^prima_emergencia$'));

SELECT concat('corrida ', {corrida:String}, ' (parametros ', any(version_parametros), '): ', toString(any(hallazgos)), ' hallazgos en ', toString(any(contratos)), ' contratos')
FROM auditoria_corridas WHERE corrida_id = {corrida:String};

SELECT concat(nivel, ': ', toString(count())) FROM v_score_contrato GROUP BY nivel ORDER BY min(score) DESC;

SELECT concat('A14 (lineas de compra): ', toString(count()), ' (', toString(countIf(nivel = 'RETENCION')), ' sobre el umbral de retencion)')
FROM hallazgos_precio WHERE corrida_id = {corrida:String};
