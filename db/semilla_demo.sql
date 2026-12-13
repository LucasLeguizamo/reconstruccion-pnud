-- Semilla de la emergencia de demo para la pantalla de cuadre (web/app/cuadre). Datos sinteticos.
-- Idempotente: cada INSERT filtra lo que ya existe. Uso: db/apply.sh pnud db/semilla_demo.sql
-- Arranca en $2.000 M repartidos con los pesos de PARAMETROS §1. Las asignaciones, adiciones y recortes de la demo
-- se hacen en vivo desde la app y pasan por la compuerta.
INSERT INTO emergencias (id, nombre, declaratoria_ts, origen, version)
SELECT 'sismo-demo', 'Sismo del 10 de agosto, bolsa de demo', toDateTime64('2026-08-10 08:00:00', 3, 'UTC'), 'SIMULACION', 1
WHERE 'sismo-demo' NOT IN (SELECT id FROM emergencias);

INSERT INTO rubros (emergencia_id, codigo, nombre, asignable, orden, version)
SELECT 'sismo-demo', codigo, nombre, asignable, orden, 1
FROM values('codigo String, nombre String, asignable UInt8, orden UInt8',
    ('AGUA', 'Agua y saneamiento', 1, 1), ('ALB', 'Albergue', 1, 2), ('SAL', 'Salud', 1, 3),
    ('ALI', 'Alimentacion', 1, 4), ('LOG', 'Logistica y transporte', 1, 5), ('RES', 'Reserva de contingencia', 0, 6))
WHERE codigo NOT IN (SELECT codigo FROM rubros WHERE emergencia_id = 'sismo-demo');

INSERT INTO actores (id, emergencia_id, nombre, tipo, nit, rol, compromiso_monto, soporte_url, soporte_tipo, estado, version)
SELECT id, 'sismo-demo', nombre, tipo, '', 'financiador', monto, soporte, tipo_soporte, 'VERIFICADO', 1
FROM values('id String, nombre String, tipo String, monto Int64, soporte String, tipo_soporte String',
    ('act-gob', 'Gobernacion (sintetica)', 'PUBLICO', 1000000000, 'cdp-001.pdf', 'CDP'),
    ('act-priv', 'Fundacion Privada (sintetica)', 'PRIVADO', 600000000, 'carta-002.pdf', 'CARTA_COMPROMISO'),
    ('act-coop', 'Cooperante (sintetico)', 'COOPERANTE', 400000000, 'convenio-003.pdf', 'CONVENIO'))
WHERE id NOT IN (SELECT id FROM actores WHERE emergencia_id = 'sismo-demo');

INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_matricula, ciiu, municipio_dane, estado_rues, ultimo_anio_renovado, fecha_inscripcion, inscripcion_tardia, estado, score, vinculos, version, usuario)
SELECT 'sismo-demo', nit, razon, toDate(matricula), ciiu, '27001', 'ACTIVA', 2026, toDate(inscripcion), tardia, estado, score, [], 1, 'compras1'
FROM values('nit String, razon String, matricula String, ciiu String, inscripcion String, tardia UInt8, estado String, score UInt8',
    ('900100001', 'Carpas del Pacifico SAS (sintetica)', '2015-03-01', '1392', '2026-08-12', 0, 'VALIDADO', 0),
    ('900100002', 'Agua Segura del Choco SAS (sintetica)', '2012-05-01', '3600', '2026-08-12', 0, 'VALIDADO', 15),
    ('900100004', 'Servicios Andinos SAS (sintetica)', '2018-01-15', '4690', '2026-08-20', 0, 'VALIDADO_CON_ALERTA', 40),
    ('900100003', 'Importadora Rapida SAS (sintetica)', '2026-07-29', '6201', '2026-09-22', 1, 'NO_VALIDADO', 90))
WHERE nit NOT IN (SELECT nit FROM proveedores WHERE emergencia_id = 'sismo-demo');

INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, monto, ts, usuario, actor_id, motivo, pesos)
SELECT id, 'sismo-demo', 'GLOBAL', tipo, monto, toDateTime64(ts, 3, 'UTC'), 'coord1', actor, motivo, pesos
FROM values('id String, tipo String, monto Int64, ts String, actor String, motivo String, pesos Map(String, UInt32)',
    ('demo-rep', 'REPROGRAMACION', 0, '2026-08-10 09:00:00', '', 'Distribucion inicial de PARAMETROS §1',
     map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000)),
    ('demo-add-gob', 'ADICION', 1000000000, '2026-08-10 09:01:00', 'act-gob', 'Compromiso con CDP 001', map()),
    ('demo-add-priv', 'ADICION', 600000000, '2026-08-10 09:02:00', 'act-priv', 'Carta de compromiso 002', map()),
    ('demo-add-coop', 'ADICION', 400000000, '2026-08-10 09:03:00', 'act-coop', 'Convenio 003', map()))
WHERE id NOT IN (SELECT id FROM eventos_libro WHERE emergencia_id = 'sismo-demo');

-- Catalogo minimo con precio techo (PARAMETROS §4, referencia 3: limite de politica manual con responsable, soporte y
-- vigencia). VALORES DE DEMO: ordenes de magnitud plausibles para Choco en 2026, sin cotizaciones reales detras; no
-- usar como referencia de mercado. El catalogo es global (no por emergencia). Idempotente por codigo.
INSERT INTO catalogo_items (codigo, nombre, rubro, unidad, unspsc_code, precio_techo, techo_responsable, techo_soporte,
                            techo_vigente_desde, techo_vigente_hasta, alias, embedding, version)
SELECT codigo, nombre, rubro, unidad, unspsc, techo, 'compras1 (REVISOR_COMPRAS, demo)',
       'DEMO: techo sintetico para la demo, sin cotizaciones ni acto que lo respalde', toDate('2026-08-01'), toDate('2027-06-30'), alias, [], 1
FROM values('codigo String, nombre String, rubro String, unidad String, unspsc String, techo Int64, alias Array(String)',
    ('CARPA_4P', 'Carpa familiar 4 personas', 'ALB', 'unidad', '56101500', 980000, ['carpa familiar', 'tienda 4p']),
    ('COLCHONETA', 'Colchoneta de espuma', 'ALB', 'unidad', '56101700', 120000, ['colchon espuma']),
    ('COBIJA', 'Cobija termica', 'ALB', 'unidad', '52121500', 45000, ['frazada', 'manta']),
    ('KIT_COCINA', 'Kit de cocina familiar', 'ALB', 'kit', '52151500', 210000, ['menaje', 'ollas']),
    ('FILTRO_AGUA', 'Filtro de agua familiar', 'AGUA', 'unidad', '40161500', 260000, ['kit de agua', 'purificador']),
    ('BOLSA_AGUA', 'Bolsa de agua potable 6 L', 'AGUA', 'unidad', '50202301', 6500, ['agua en bolsa']),
    ('MERCADO', 'Mercado familiar 15 dias', 'ALI', 'kit', '50192100', 180000, ['racion', 'kit alimentario']),
    ('KIT_PAUX', 'Kit de primeros auxilios', 'SAL', 'kit', '42172000', 95000, ['botiquin']),
    ('FLETE_10T', 'Flete camion 10 t, viaje regional', 'LOG', 'viaje', '78101800', 3800000, ['transporte de carga']))
WHERE codigo NOT IN (SELECT codigo FROM catalogo_items);
