-- Escenario de prueba (NO se aplica a pnud). Lo carga db/test/verificar.sh en pnud_test.
-- Emergencia sismo-2026 de $2.000 M, 6 rubros, una asignacion aprobada, recorte de $400 M que deja SAL
-- SOBREGIRADO, adicion de $300 M que reabre LOG, factura duplicada por CUFE, un item a +89 % y 3 facturas
-- de 900100002 justo por debajo de $20 M en 3 dias (D5).
INSERT INTO emergencias (id, nombre, declaratoria_ts, version) VALUES ('sismo-2026', 'Sismo del 10 de agosto, bolsa de demo', '2026-08-10 08:00:00', 1);

INSERT INTO rubros (emergencia_id, codigo, nombre, asignable, orden, version) VALUES
('sismo-2026', 'AGUA', 'Agua y saneamiento', 1, 1, 1), ('sismo-2026', 'ALB', 'Albergue', 1, 2, 1),
('sismo-2026', 'SAL', 'Salud', 1, 3, 1), ('sismo-2026', 'ALI', 'Alimentacion', 1, 4, 1),
('sismo-2026', 'LOG', 'Logistica y transporte', 1, 5, 1), ('sismo-2026', 'RES', 'Reserva de contingencia', 0, 6, 1);

INSERT INTO personas_pii (id, relacion, tipo_documento, documento, nombre, telefono, email, finalidad, consentimiento_ts, version) VALUES
('pii-rl-C', 'REPRESENTANTE_LEGAL', 'CC', '1000000003', 'Persona Sintetica C', '3000000003', 'c@example.org', 'validacion de proveedor', '2026-08-15 10:00:00', 1),
('pii-rl-D', 'REPRESENTANTE_LEGAL', 'CC', '1000000004', 'Persona Sintetica D', '3000000003', 'd@example.org', 'validacion de proveedor', '2026-08-15 10:00:00', 1),
('pii-rec-1', 'RECEPTOR', 'CC', '1000000010', 'Receptor Sintetico', '3000000010', '', 'constancia de recibido', '2026-08-11 12:00:00', 1);

INSERT INTO actores (id, emergencia_id, nombre, tipo, nit, rol, compromiso_monto, soporte_url, soporte_tipo, estado, version, ts) VALUES
('act-gob', 'sismo-2026', 'Gobernacion (sintetica)', 'PUBLICO', '800000001', 'financiador', 1000000000, 'cdp-001.pdf', 'CDP', 'VERIFICADO', 1, '2026-08-10 09:00:00'),
('act-priv', 'sismo-2026', 'Fundacion Privada (sintetica)', 'PRIVADO', '800000002', 'financiador', 600000000, 'carta-002.pdf', 'CARTA_COMPROMISO', 'VERIFICADO', 1, '2026-08-10 09:00:00'),
('act-coop', 'sismo-2026', 'Cooperante (sintetico)', 'COOPERANTE', '800000003', 'financiador', 400000000, 'convenio-003.pdf', 'CONVENIO', 'VERIFICADO', 1, '2026-08-10 09:00:00'),
('act-coop', 'sismo-2026', 'Cooperante (sintetico)', 'COOPERANTE', '800000003', 'financiador', 400000000, 'convenio-003.pdf', 'CONVENIO', 'RETIRADO', 2, '2026-08-12 12:00:00'),
('act-ong', 'sismo-2026', 'ONG Solidaria (anunciada)', 'ONG', '800000004', 'financiador', 100000000, '', '', 'ANUNCIADO', 1, '2026-08-10 09:00:00');

INSERT INTO catalogo_items (codigo, nombre, rubro, unidad, unspsc_code, precio_techo, alias, embedding, version) VALUES
('CARPA_4P', 'Carpa 4 personas', 'ALB', 'unidad', '56101500', NULL, ['carpa familiar', 'tienda 4p'], [0.1, 0.2, 0.3], 1),
('COLCHONETA', 'Colchoneta', 'ALB', 'unidad', '56101700', NULL, ['colchon espuma'], [0.3, 0.2, 0.1], 1);

INSERT INTO precios_referencia (item_catalogo, region, fecha, fuente_id, precio_unitario, unspsc_code, as_of) VALUES
('COLCHONETA', '27', '2026-03-10', 'SECOP-1', 118000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', '27', '2026-04-10', 'SECOP-2', 119000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', '27', '2026-05-10', 'SECOP-3', 120000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', '27', '2026-06-10', 'SECOP-4', 121000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', '27', '2026-07-10', 'SECOP-5', 122000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', 'NAL', '2026-06-01', 'SECOP-6', 100000, '56101700', '2026-12-11 10:00:00'),
('COLCHONETA', 'NAL', '2025-01-01', 'SECOP-7', 50000, '56101700', '2026-12-11 10:00:00');

INSERT INTO necesidades (id, emergencia_id, municipio_dane, rubro, item_catalogo, cantidad, fuente, version) VALUES
('nec-1', 'sismo-2026', '27001', 'ALB', 'CARPA_4P', 300, 'evaluacion EDAN', 1);

INSERT INTO proveedores (emergencia_id, nit, razon_social, fecha_matricula, ciiu, direccion, municipio_dane, estado_rues, ultimo_anio_renovado, fecha_inscripcion, inscripcion_tardia, estado, score, evaluacion_id, rep_legal_pii_id, vinculos, version, usuario) VALUES
('sismo-2026', '900100001', 'Carpas del Pacifico SAS', '2015-03-01', '1392', 'Cra 1 # 1-1', '27001', 'ACTIVA', 2026, '2026-08-12', 0, 'VALIDADO', 0, 'ev-A-1', '', [('direccion', 'h-dir-A')], 1, 'compras1'),
('sismo-2026', '900100002', 'Colchones del Choco SAS', '2012-05-01', '3101', 'Cra 2 # 2-2', '27001', 'ACTIVA', 2026, '2026-08-12', 0, 'VALIDADO', 15, 'ev-B-1', '', [('direccion', 'h-dir-B')], 1, 'compras1'),
('sismo-2026', '900100003', 'Importadora Rapida SAS', '2026-07-29', '6201', 'Calle 3 # 3-3', '11001', 'ACTIVA', 2026, '2026-08-22', 1, 'PENDIENTE', 0, '', 'pii-rl-C', [('telefono', 'h-tel-X'), ('direccion', 'h-dir-C')], 1, 'compras1'),
('sismo-2026', '900100003', 'Importadora Rapida SAS', '2026-07-29', '6201', 'Calle 3 # 3-3', '11001', 'ACTIVA', 2026, '2026-08-22', 1, 'NO_VALIDADO', 90, 'ev-C-1', 'pii-rl-C', [('telefono', 'h-tel-X'), ('direccion', 'h-dir-C')], 2, 'compras1'),
('sismo-2026', '900100004', 'Servicios Andinos SAS', '2018-01-15', '4690', 'Calle 4 # 4-4', '05001', 'ACTIVA', 2026, '2026-08-20', 0, 'VALIDADO_CON_ALERTA', 40, 'ev-D-1', 'pii-rl-D', [('telefono', 'h-tel-X'), ('direccion', 'h-dir-D')], 1, 'compras1');

INSERT INTO proveedor_senales (emergencia_id, nit, evaluacion_id, codigo, disparada, puntos, valor, umbral, fuente, croma_endpoint, as_of, fuente_simulada, detalle, ts) VALUES
('sismo-2026', '900100003', 'ev-C-1', 'S1', 1, 30, '2026-07-29', 'menos de 90 dias antes de 2026-08-10', 'RUES', 'rues/entity-by-nit', '2026-12-11 10:00:00', 0, 'S1: matricula 2026-07-29, 12 dias antes de la emergencia (RUES via Croma, al 2026-12-11)', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S2', 1, 20, 'CIIU 6201', 'CIIU afin a ALB', 'RUES', 'rues/entity-by-nit', '2026-12-11 10:00:00', 0, 'S2: CIIU 6201 (software) no corresponde al rubro Albergue', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S3', 1, 15, '0 contratos', '>= 1 contrato', 'SECOP', 'secop/profile', '2026-12-11 10:00:00', 0, 'S3: sin contratos publicos previos (SECOP via Croma)', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S4', 0, 0, 'n/a', '5x mayor contrato', 'SECOP', 'secop/profile', '2026-12-11 10:00:00', 0, 'S4: sin contratos para comparar', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S5', 1, 25, 'telefono compartido', '1 proveedor vinculado', 'LIBRO', '', NULL, 0, 'S5: comparte telefono con 900100004', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S6', 0, 0, '0 %', '30 %', 'LIBRO', '', NULL, 0, 'S6: sin concentracion', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S7', 0, 0, 'ACTIVA 2026', 'renovada', 'RUES', 'rues/entity-by-nit', '2026-12-11 10:00:00', 0, 'S7: matricula al dia', '2026-08-22 10:00:00'),
('sismo-2026', '900100003', 'ev-C-1', 'S8', 0, 0, 'sin sanciones', '0 sanciones', 'SECOP', 'secop/profile', '2026-12-11 10:00:00', 0, 'S8: sin sanciones', '2026-08-22 10:00:00'),
('sismo-2026', '900100004', 'ev-D-1', 'S3', 1, 15, '0 contratos', '>= 1 contrato', 'SECOP', 'secop/profile', '2026-12-11 10:00:00', 0, 'S3: sin contratos publicos previos', '2026-08-20 10:00:00'),
('sismo-2026', '900100004', 'ev-D-1', 'S5', 1, 25, 'telefono compartido', '1 proveedor vinculado', 'LIBRO', '', NULL, 0, 'S5: comparte telefono con 900100003', '2026-08-20 10:00:00');

INSERT INTO eventos_libro (id, emergencia_id, rubro, tipo, monto, ts, usuario, actor_id, motivo, regla, tipo_intentado, proveedor_nit, asignacion_id, factura_id, municipio_dane, item_catalogo, cantidad, pesos, aprobaciones) VALUES
('ev-01', 'sismo-2026', 'GLOBAL', 'REPROGRAMACION', 0, '2026-08-10 09:00:00', 'coord1', '', 'Distribucion inicial de PARAMETROS §1', '', '', '', '', '', '', '', 0, map('AGUA', 200000, 'ALB', 250000, 'SAL', 200000, 'ALI', 200000, 'LOG', 100000, 'RES', 50000), []),
('ev-02', 'sismo-2026', 'GLOBAL', 'ADICION', 1000000000, '2026-08-10 09:01:00', 'coord1', 'act-gob', 'Compromiso con CDP 001', '', '', '', '', '', '', '', 0, map(), []),
('ev-03', 'sismo-2026', 'GLOBAL', 'ADICION', 600000000, '2026-08-10 09:02:00', 'coord1', 'act-priv', 'Carta de compromiso 002', '', '', '', '', '', '', '', 0, map(), []),
('ev-04', 'sismo-2026', 'GLOBAL', 'ADICION', 400000000, '2026-08-10 09:03:00', 'coord1', 'act-coop', 'Convenio 003', '', '', '', '', '', '', '', 0, map(), []),
('asig-1', 'sismo-2026', 'ALB', 'ASIGNACION', 300000000, '2026-08-10 10:00:00', 'coord1', 'act-gob', 'Carpas para Quibdo', '', '', '900100001', 'asig-1', '', '27001', 'CARPA_4P', 300, map(), []),
('asig-2', 'sismo-2026', 'ALB', 'ASIGNACION', 50000000, '2026-08-10 10:05:00', 'coord1', 'act-coop', 'Colchonetas y carpas para Quibdo', '', '', '900100002', 'asig-2', '', '27001', 'CARPA_4P', 50, map(), []),
('asig-3', 'sismo-2026', 'SAL', 'ASIGNACION', 380000000, '2026-08-10 10:10:00', 'coord1', 'act-gob', 'Brigadas de salud, segunda aprobacion por rubro critico', '', '', '900100002', 'asig-3', '', '27001', '', 0, map(), ['coord1', 'aprob1']),
('asig-4', 'sismo-2026', 'LOG', 'ASIGNACION', 168420800, '2026-08-10 10:20:00', 'coord1', 'act-gob', 'Fletes', '', '', '900100001', 'asig-4', '', '27001', '', 0, map(), []),
('rech-1', 'sismo-2026', 'AGUA', 'RECHAZO', 450000000, '2026-08-10 10:30:00', 'coord1', 'act-gob', 'monto 450.000.000 > disponible 400.000.000 en AGUA', 'CUPO', 'ASIGNACION', '900100001', '', '', '', '', 0, map(), []),
('fac-1001-ev', 'sismo-2026', 'ALB', 'FACTURA', 19600000, '2026-08-11 10:00:00', 'compras1', '', 'Factura FE-1001 aceptada', '', '', '900100001', 'asig-1', 'fac-1001', '', '', 0, map(), []),
('rec-1001-ev', 'sismo-2026', 'ALB', 'RECIBIDO', 19600000, '2026-08-11 12:00:00', 'receptor1', '', 'Constancia de recibido rec-1001', '', '', '900100001', 'asig-1', 'fac-1001', '27001', '', 20, map(), []),
('pago-1001', 'sismo-2026', 'ALB', 'PAGO', 19600000, '2026-08-11 13:00:00', 'pagador1', '', 'Giro de FE-1001', '', '', '900100001', 'asig-1', 'fac-1001', '', '', 0, map(), []),
('rech-dup', 'sismo-2026', 'ALB', 'RECHAZO', 19600000, '2026-08-11 10:10:00', 'compras1', '', 'Factura FE-1001-R repite el CUFE de FE-1001', 'D1', 'FACTURA', '900100001', 'asig-1', 'fac-1001-dup', '', '', 0, map(), []),
('fac-over-ev', 'sismo-2026', 'ALB', 'FACTURA', 18500000, '2026-08-11 15:00:00', 'compras1', '', 'Factura FE-1090 aceptada, pago retenido por sobreprecio', '', '', '900100001', 'asig-1', 'fac-over', '', '', 0, map(), []),
('rec-over-ev', 'sismo-2026', 'ALB', 'RECIBIDO', 18500000, '2026-08-11 15:30:00', 'receptor1', '', 'Constancia de recibido rec-over', '', '', '900100001', 'asig-1', 'fac-over', '27001', '', 10, map(), []),
('ev-red', 'sismo-2026', 'GLOBAL', 'REDUCCION', 400000000, '2026-08-12 12:00:00', 'coord1', 'act-coop', 'El cooperante retira su compromiso', '', '', '', '', '', '', '', 0, map(), []),
('ev-rep', 'sismo-2026', 'GLOBAL', 'REPROGRAMACION', 0, '2026-08-12 12:00:00', 'coord1', '', 'Reserva absorbe 100 M y el resto se reparte por pesos', '', '', '', '', '', '', '', 0, map('AGUA', 210526, 'ALB', 263159, 'SAL', 210526, 'ALI', 210526, 'LOG', 105263, 'RES', 0), []),
('ev-sob', 'sismo-2026', 'SAL', 'SOBREGIRO', 43158400, '2026-08-12 12:00:00', 'sistema', '', 'SAL comprometido 380.000.000 > tope 336.841.600', 'RECORTE', '', '', '', '', '', '', 0, map(), []),
('ev-add', 'sismo-2026', 'GLOBAL', 'ADICION', 300000000, '2026-08-12 12:30:00', 'coord1', 'act-gob', 'Adicion de la Gobernacion', '', '', '', '', '', '', '', 0, map(), []),
('ev-des', 'sismo-2026', 'LOG', 'DESBLOQUEO', 0, '2026-08-12 12:30:00', 'sistema', '', 'LOG recupera disponible tras la adicion', 'ADICION', '', '', '', '', '', '', 0, map(), []);

INSERT INTO facturas (id, emergencia_id, asignacion_id, nit, numero_factura, cufe, sha256, fecha_emision, total, dian_validada, dian_fuente, dian_as_of, usuario, ts) VALUES
('fac-1001', 'sismo-2026', 'asig-1', '900100001', 'FE-1001', 'cufe-aaa', 'sha-1001', '2026-08-11', 19600000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:00:00'),
('fac-1001-dup', 'sismo-2026', 'asig-1', '900100001', 'FE-1001-R', 'cufe-aaa', 'sha-1001b', '2026-08-11', 19600000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:10:00'),
('fac-n2', 'sismo-2026', 'asig-1', '900100001', 'FE-1002', 'cufe-n2', 'sha-n2', '2026-08-11', 4750000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:20:00'),
('fac-n3', 'sismo-2026', 'asig-1', '900100001', 'FE-1003', 'cufe-n3', 'sha-n3', '2026-08-11', 4800000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:30:00'),
('fac-n4', 'sismo-2026', 'asig-1', '900100001', 'FE-1004', 'cufe-n4', 'sha-n4', '2026-08-11', 4850000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:40:00'),
('fac-n5', 'sismo-2026', 'asig-1', '900100001', 'FE-1005', 'cufe-n5', 'sha-n5', '2026-08-11', 4950000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 10:50:00'),
('fac-n6', 'sismo-2026', 'asig-1', '900100001', 'FE-1006', 'cufe-n6', 'sha-n6', '2026-08-11', 5000000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 11:00:00'),
('fac-n7', 'sismo-2026', 'asig-1', '900100001', 'FE-1007', 'cufe-n7', 'sha-n7', '2026-08-11', 5050000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 11:10:00'),
('fac-over', 'sismo-2026', 'asig-1', '900100001', 'FE-1090', 'cufe-over', 'sha-over', '2026-08-11', 18500000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 15:00:00'),
('fac-2001', 'sismo-2026', 'asig-2', '900100002', 'B-77', 'cufe-b1', 'sha-b1', '2026-08-11', 5000000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 09:00:00'),
('fac-2002', 'sismo-2026', 'asig-2', '900100002', 'B-77', 'cufe-b2', 'sha-b2', '2026-08-13', 9000000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 09:30:00'),
('fac-colch', 'sismo-2026', 'asig-2', '900100002', 'B-90', 'cufe-b3', 'sha-b3', '2026-08-11', 2100000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 16:00:00'),
('fac-3001', 'sismo-2026', 'asig-1', '900100001', 'X-1', 'cufe-x1', 'sha-same', '2026-08-11', 1000000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 17:00:00'),
('fac-3002', 'sismo-2026', 'asig-2', '900100002', 'X-2', 'cufe-x2', 'sha-same', '2026-08-11', 2000000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-11 17:30:00'),
('fac-f1', 'sismo-2026', 'asig-2', '900100002', 'B-101', 'cufe-f1', 'sha-f1', '2026-08-14', 16500000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-14 09:00:00'),
('fac-f2', 'sismo-2026', 'asig-2', '900100002', 'B-102', 'cufe-f2', 'sha-f2', '2026-08-15', 17200000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-15 09:00:00'),
('fac-f3', 'sismo-2026', 'asig-2', '900100002', 'B-103', 'cufe-f3', 'sha-f3', '2026-08-16', 18900000, 1, 'CROMA', '2026-12-11 10:00:00', 'compras1', '2026-08-16 09:00:00');

INSERT INTO factura_items (emergencia_id, item_catalogo, factura_id, linea, nit, unidad, cantidad, precio_unitario, subtotal, municipio_dane, fecha) VALUES
('sismo-2026', 'CARPA_4P', 'fac-1001', 1, '900100001', 'unidad', 20, 980000, 19600000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-1001-dup', 1, '900100001', 'unidad', 20, 980000, 19600000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n2', 1, '900100001', 'unidad', 5, 950000, 4750000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n3', 1, '900100001', 'unidad', 5, 960000, 4800000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n4', 1, '900100001', 'unidad', 5, 970000, 4850000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n5', 1, '900100001', 'unidad', 5, 990000, 4950000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n6', 1, '900100001', 'unidad', 5, 1000000, 5000000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-n7', 1, '900100001', 'unidad', 5, 1010000, 5050000, '27001', '2026-08-11'),
('sismo-2026', 'CARPA_4P', 'fac-over', 1, '900100001', 'unidad', 10, 1850000, 18500000, '27001', '2026-08-11'),
('sismo-2026', 'COLCHONETA', 'fac-2001', 1, '900100002', 'unidad', 40, 125000, 5000000, '27001', '2026-08-11'),
('sismo-2026', 'COLCHONETA', 'fac-2002', 1, '900100002', 'unidad', 60, 150000, 9000000, '27001', '2026-08-13'),
('sismo-2026', 'COLCHONETA', 'fac-colch', 1, '900100002', 'unidad', 10, 210000, 2100000, '27001', '2026-08-11');

INSERT INTO recibidos (id, emergencia_id, factura_id, recibido_por_pii_id, ts, lugar, municipio_dane, cantidades, evidencia_url, evidencia_sha256) VALUES
('rec-1001', 'sismo-2026', 'fac-1001', 'pii-rec-1', '2026-08-11 12:00:00', 'Bodega municipal Quibdo', '27001', map(1, 20), 'foto-1001.jpg', 'sha-foto-1001'),
('rec-over', 'sismo-2026', 'fac-over', 'pii-rec-1', '2026-08-11 15:30:00', 'Bodega municipal Quibdo', '27001', map(1, 10), 'foto-over.jpg', 'sha-foto-over');

INSERT INTO croma_cache (endpoint, request_hash, request_json, response_json, status_code, as_of, creditos, ts) VALUES
('rues/entity-by-nit', 'h-rues-900100003', '{"document_number":"900100003"}', '{"registration_date":"2026-07-29"}', 200, '2026-12-11 10:00:00', 10, '2026-12-11 10:00:00'),
('dian/electronic-document', 'h-dian-cufe-aaa', '{"cufe":"cufe-aaa"}', '{"valid":true}', 200, '2026-12-11 10:05:00', 10, '2026-12-11 10:05:00');

INSERT INTO croma_llamadas (id, ts, emergencia_id, endpoint, request_hash, motivo, cache_hit, creditos, status_code, latencia_ms) VALUES
('cl-1', '2026-12-11 10:00:00', 'sismo-2026', 'rues/entity-by-nit', 'h-rues-900100003', 'proveedor 900100003', 0, 10, 200, 420),
('cl-2', '2026-12-11 10:05:00', 'sismo-2026', 'dian/electronic-document', 'h-dian-cufe-aaa', 'factura fac-1001', 0, 10, 200, 380),
('cl-3', '2026-12-11 10:06:00', 'sismo-2026', 'dian/electronic-document', 'h-dian-cufe-aaa', 'factura fac-1001-dup', 1, 0, 200, 4),
('cl-4', '2026-12-11 10:07:00', 'sismo-2026', 'rues/entity-by-nit', 'h-rues-900100003', 'proveedor 900100003', 1, 0, 200, 3);

INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, version, ts) VALUES
('al-d1-1', 'sismo-2026', 'D1', 'BLOQUEA', 'FACTURA', 'fac-1001-dup', 1, 0, 'copias previas', 'CUFE repetido: FE-1001-R repite el CUFE de FE-1001', 1, '2026-08-11 10:10:00'),
('al-sp-1', 'sismo-2026', 'SOBREPRECIO', 'BLOQUEA', 'FACTURA', 'fac-over', 1.7161, 1.5, 'x referencia ajustada', 'Carpa 4 personas a $1.850.000; mediana de esta emergencia $980.000 (n=7) (+89 %)', 1, '2026-08-11 15:00:01');
