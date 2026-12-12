-- =============================================================================
-- Esquema ClickHouse del proyecto "Gasto de la emergencia con control previo"
-- Version objetivo: ClickHouse Cloud 26.6 (motor por defecto SharedMergeTree)
-- Idempotente: todo es CREATE ... IF NOT EXISTS y la semilla usa NOT IN.
-- Se aplica con db/apply.sh (que crea la base si falta), parte el archivo en sentencias (una por ';' al final
-- de linea). Por eso los comentarios no llevan ';' ni '--' dentro de literales.
--
-- Convenciones
--   Montos: Int64 en COP, sin decimales. Nunca Float para dinero.
--   Pesos de rubro: UInt32 en partes por millon (1.000.000 = 100 %).
--   Fechas de negocio en UTC, DateTime64(3).
--   Datos personales: solo en personas_pii (Ley 1581), el resto referencia por id.
--   Rubro 'GLOBAL' = evento de la emergencia entera (ADICION/REDUCCION).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- emergencias
-- ReplacingMergeTree(version): la ficha de la emergencia cambia poco y se lee
-- por id. ORDER BY (id) porque toda lectura es por clave primaria.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emergencias
(
    id                String,
    nombre            String,
    declaratoria_ts   DateTime64(3, 'UTC'),
    moneda            LowCardinality(String) DEFAULT 'COP',
    version           UInt64,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- -----------------------------------------------------------------------------
-- rubros
-- Catalogo de rubros por emergencia (nombre y si es asignable). Los pesos NO
-- viven aqui: salen de la ultima REPROGRAMACION del libro.
-- ReplacingMergeTree(version) para poder corregir nombres sin UPDATE.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS rubros
(
    emergencia_id     LowCardinality(String),
    codigo            LowCardinality(String),
    nombre            String,
    asignable         UInt8 DEFAULT 1,           -- 0 = reserva, exige aprobaciones_reserva firmas
    orden             UInt8 DEFAULT 0,
    version           UInt64,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (emergencia_id, codigo);

-- -----------------------------------------------------------------------------
-- eventos_libro  (EL CORAZON)
-- MergeTree plano y append-only: nunca ALTER UPDATE/DELETE, las correcciones son
-- eventos nuevos. ORDER BY (emergencia_id, rubro, ts, id): el cuadre y la
-- reconstruccion a fecha filtran por emergencia_id y rubro y recorren en orden
-- de tiempo, asi que leer el estado a una fecha es una lectura de rango
-- contigua. id al final desempata y da unicidad logica.
-- El tope NO se guarda: se deriva de ADICION/REDUCCION y la ultima REPROGRAMACION.
-- Idempotencia: insert_deduplication_token = id del evento (ver docs/SCHEMA.md).
-- Los CONSTRAINT se validan al insertar: quien, por que, monto no negativo y
-- Σ pesos = 100 % en toda REPROGRAMACION.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS eventos_libro
(
    id              String,
    emergencia_id   LowCardinality(String),
    rubro           LowCardinality(String) DEFAULT 'GLOBAL',
    tipo            Enum8('ADICION' = 1, 'REDUCCION' = 2, 'REPROGRAMACION' = 3, 'ASIGNACION' = 4,
                          'LIBERACION' = 5, 'FACTURA' = 6, 'RECIBIDO' = 7, 'PAGO' = 8,
                          'RECHAZO' = 9, 'DESBLOQUEO' = 10, 'SOBREGIRO' = 11),
    monto           Int64 DEFAULT 0,                 -- COP, siempre >= 0, el signo lo da el tipo
    ts              DateTime64(3, 'UTC'),            -- cuando ocurrio (lo fija la compuerta)
    insertado_ts    DateTime64(3, 'UTC') DEFAULT now64(3),
    usuario         String,                          -- quien (id de usuario, no nombre)
    actor_id        String DEFAULT '',               -- actor de origen (donante, entidad, ejecutor)
    motivo          String,                          -- por que (texto legible)
    regla           LowCardinality(String) DEFAULT '',        -- regla que decidio (CUPO, D1, S8...)
    tipo_intentado  LowCardinality(String) DEFAULT '',        -- en RECHAZO: tipo que se intento
    proveedor_nit   String DEFAULT '',
    asignacion_id   String DEFAULT '',               -- en ASIGNACION es su propio id
    factura_id      String DEFAULT '',
    municipio_dane  LowCardinality(String) DEFAULT '',
    item_catalogo   LowCardinality(String) DEFAULT '',
    cantidad        Decimal(18, 3) DEFAULT 0,
    pesos           Map(String, UInt32),             -- solo REPROGRAMACION: rubro -> ppm
    aprobaciones    Array(String),                   -- ids de quienes firmaron (critico, reserva, sobregiro)
    id_secop        String DEFAULT '',
    soporte_url     String DEFAULT '',
    detalle         String DEFAULT '',               -- JSON libre para evidencia adicional
    INDEX idx_id            id            TYPE bloom_filter(0.01) GRANULARITY 4,
    INDEX idx_asignacion    asignacion_id TYPE bloom_filter(0.01) GRANULARITY 4,
    INDEX idx_factura       factura_id    TYPE bloom_filter(0.01) GRANULARITY 4,
    CONSTRAINT c_monto_no_negativo CHECK monto >= 0,
    CONSTRAINT c_quien_y_porque CHECK usuario != '' AND motivo != '',
    CONSTRAINT c_pesos_suman_100 CHECK tipo != 'REPROGRAMACION' OR arraySum(mapValues(pesos)) = 1000000,
    CONSTRAINT c_rechazo_con_regla CHECK tipo != 'RECHAZO' OR (regla != '' AND tipo_intentado != '')
)
ENGINE = MergeTree
ORDER BY (emergencia_id, rubro, ts, id);

-- -----------------------------------------------------------------------------
-- cuadre_rubro + mv_cuadre_rubro
-- SummingMergeTree por (emergencia_id, rubro): cada insert en el libro aporta
-- deltas y los merges los suman. El tablero lee UNA fila por rubro, pero siempre
-- con sum() + GROUP BY (no se confia en que el merge ya ocurrio).
-- La fila rubro = 'GLOBAL' lleva total_delta (Σ ADICION - Σ REDUCCION) = total_vigente.
-- El tope no esta aqui: = total_vigente x peso, se calcula al leer.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cuadre_rubro
(
    emergencia_id   LowCardinality(String),
    rubro           LowCardinality(String),
    comprometido    Int64,
    causado         Int64,
    pagado          Int64,
    total_delta     Int64
)
ENGINE = SummingMergeTree
ORDER BY (emergencia_id, rubro);

CREATE MATERIALIZED VIEW IF NOT EXISTS mv_cuadre_rubro TO cuadre_rubro AS
SELECT
    emergencia_id,
    rubro,
    multiIf(tipo = 'ASIGNACION', monto, tipo = 'LIBERACION', -monto, 0) AS comprometido,
    if(tipo = 'RECIBIDO', monto, 0)                                      AS causado,
    if(tipo = 'PAGO', monto, 0)                                          AS pagado,
    multiIf(tipo = 'ADICION', monto, tipo = 'REDUCCION', -monto, 0)      AS total_delta
FROM eventos_libro
WHERE tipo IN ('ASIGNACION', 'LIBERACION', 'RECIBIDO', 'PAGO', 'ADICION', 'REDUCCION');

-- v_asignaciones: la "tabla" asignaciones de SPEC §3 es una vista sobre el libro.
CREATE VIEW IF NOT EXISTS v_asignaciones AS
SELECT
    id, emergencia_id, actor_id, rubro, proveedor_nit, municipio_dane, item_catalogo,
    cantidad, monto, id_secop, usuario, aprobaciones, ts
FROM eventos_libro
WHERE tipo = 'ASIGNACION';

-- -----------------------------------------------------------------------------
-- parametros
-- Append-only: cada cambio de umbral, peso o tope es una fila nueva. Valor vigente
-- a una fecha = argMax por (vigente_desde, version). emergencia_id '*' = global,
-- la fila especifica de una emergencia gana sobre la global.
-- MergeTree plano (no Replacing): queremos conservar TODAS las versiones.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS parametros
(
    emergencia_id   LowCardinality(String),
    clave           LowCardinality(String),
    valor_num       Decimal(18, 6) DEFAULT 0,
    valor_txt       String DEFAULT '',
    unidad          LowCardinality(String) DEFAULT '',
    version         UInt32,
    vigente_desde   DateTime64(3, 'UTC'),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3),
    usuario         String,
    motivo          String,
    fuente          String DEFAULT ''
)
ENGINE = MergeTree
ORDER BY (emergencia_id, clave, vigente_desde, version);

-- -----------------------------------------------------------------------------
-- personas_pii  (Ley 1581)
-- Unico lugar con datos personales: representante legal, quien recibe, telefonos,
-- correos. El resto del esquema guarda solo el id. ReplacingMergeTree(version)
-- porque el derecho de supresion se atiende con una version anonimizada y luego
-- OPTIMIZE FINAL. ORDER BY (id): acceso solo por id.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS personas_pii
(
    id                String,
    relacion          LowCardinality(String),          -- REPRESENTANTE_LEGAL, RECEPTOR, CONTACTO
    tipo_documento    LowCardinality(String) DEFAULT '',
    documento         String DEFAULT '',
    nombre            String DEFAULT '',
    telefono          String DEFAULT '',
    email             String DEFAULT '',
    finalidad         String DEFAULT '',
    consentimiento_ts Nullable(DateTime64(3, 'UTC')),
    anonimizado       UInt8 DEFAULT 0,
    version           UInt64,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- -----------------------------------------------------------------------------
-- actores
-- Quien compromete recursos. Cambian de estado (ANUNCIADO a VERIFICADO a RETIRADO)
-- por eso ReplacingMergeTree(version) y no UPDATE. Solo VERIFICADO suma al total
-- vigente, y eso lo materializa la compuerta emitiendo ADICION en el libro.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS actores
(
    id                String,
    emergencia_id     LowCardinality(String),
    nombre            String,
    tipo              Enum8('PUBLICO' = 1, 'PRIVADO' = 2, 'ONG' = 3, 'COOPERANTE' = 4),
    nit               String DEFAULT '',
    rol               LowCardinality(String) DEFAULT '',
    compromiso_monto  Int64,
    soporte_url       String DEFAULT '',
    soporte_tipo      LowCardinality(String) DEFAULT '',  -- CDP, ACTO, CONVENIO, CARTA_COMPROMISO...
    estado            Enum8('ANUNCIADO' = 1, 'VERIFICADO' = 2, 'RETIRADO' = 3),
    verificado        UInt8 ALIAS estado = 'VERIFICADO',
    contacto_pii_id   String DEFAULT '',
    version           UInt64,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (emergencia_id, id);

-- -----------------------------------------------------------------------------
-- proveedores
-- Estado actual del proveedor EN una emergencia (el score depende de la fecha de
-- la emergencia y de la cartera). ReplacingMergeTree(version): el proveedor cambia
-- de estado y no usamos UPDATE. Leer con FINAL (tabla chica) o argMax.
-- vinculos guarda hashes salados de direccion, telefono, email, representante y
-- socios, para la senal S5 sin tocar datos personales.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proveedores
(
    emergencia_id        LowCardinality(String),
    nit                  String,
    razon_social         String,
    fecha_matricula      Nullable(Date),
    ciiu                 LowCardinality(String) DEFAULT '',
    direccion            String DEFAULT '',            -- domicilio comercial del registro mercantil
    municipio_dane       LowCardinality(String) DEFAULT '',
    estado_rues          LowCardinality(String) DEFAULT '',
    ultimo_anio_renovado UInt16 DEFAULT 0,
    fecha_inscripcion    Date,
    inscripcion_tardia   UInt8 DEFAULT 0,
    estado               Enum8('PENDIENTE' = 0, 'VALIDADO' = 1, 'VALIDADO_CON_ALERTA' = 2, 'NO_VALIDADO' = 3),
    score                UInt8 DEFAULT 0,
    evaluacion_id        String DEFAULT '',            -- une con proveedor_senales
    rep_legal_pii_id     String DEFAULT '',
    contacto_pii_id      String DEFAULT '',
    vinculos             Array(Tuple(tipo LowCardinality(String), hash String)),
    version              UInt64,
    usuario              String DEFAULT '',
    ts                   DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (emergencia_id, nit);

-- -----------------------------------------------------------------------------
-- proveedor_senales
-- Desglose del score: una fila por senal S1-S8 por evaluacion, con valor, umbral,
-- fuente y as_of de Croma, para que toda cifra sea explicable. Append-only
-- (MergeTree): una nueva evaluacion agrega filas con otro evaluacion_id.
-- ORDER BY (emergencia_id, nit, ts, codigo): el historial de un proveedor es contiguo.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proveedor_senales
(
    emergencia_id   LowCardinality(String),
    nit             String,
    evaluacion_id   String,
    codigo          Enum8('S1' = 1, 'S2' = 2, 'S3' = 3, 'S4' = 4, 'S5' = 5, 'S6' = 6, 'S7' = 7, 'S8' = 8),
    disparada       UInt8,
    puntos          UInt8,                             -- puntos que sumo (0 si no disparo)
    valor           String DEFAULT '',                 -- lo observado, p. ej. fecha de matricula
    umbral          String DEFAULT '',                 -- contra que se comparo
    fuente          LowCardinality(String),            -- RUES, SECOP, CONTRALORIA, PROCURADURIA, LIBRO, MOCK
    croma_endpoint  LowCardinality(String) DEFAULT '',
    as_of           Nullable(DateTime64(3, 'UTC')),    -- fecha del dato segun Croma
    fuente_simulada UInt8 DEFAULT 0,
    detalle         String,                            -- texto legible
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, nit, ts, codigo);

-- -----------------------------------------------------------------------------
-- catalogo_items
-- Catalogo con UNSPSC para cruzar con SECOP y precio techo manual (referencia 3).
-- ReplacingMergeTree(version), ORDER BY (codigo). El embedding permite
-- cosineDistance en ClickHouse sin vector DB aparte. Float32 solo para el vector.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS catalogo_items
(
    codigo          String,
    nombre          String,
    rubro           LowCardinality(String),
    unidad          LowCardinality(String),
    unspsc_code     LowCardinality(String),
    precio_techo    Nullable(Int64),
    alias           Array(String),
    embedding       Array(Float32),
    activo          UInt8 DEFAULT 1,
    version         UInt64,
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY codigo;

-- -----------------------------------------------------------------------------
-- precios_referencia
-- Precios de SECOP (via Croma secop/contracts-search) por item y region.
-- ReplacingMergeTree(ts): la ingesta se puede repetir sin duplicar, la clave
-- natural (item, region, fecha, fuente_id) es el ORDER BY. Leer con FINAL.
-- region = codigo DANE de departamento (2 digitos) o 'NAL'.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS precios_referencia
(
    item_catalogo   LowCardinality(String),
    region          LowCardinality(String),
    fecha           Date,
    fuente_id       String,                            -- id de contrato SECOP u otra clave
    precio_unitario Int64,
    unspsc_code     LowCardinality(String) DEFAULT '',
    fuente          LowCardinality(String) DEFAULT 'SECOP',
    croma_request_hash String DEFAULT '',
    as_of           Nullable(DateTime64(3, 'UTC')),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ts)
ORDER BY (item_catalogo, region, fecha, fuente_id);

-- -----------------------------------------------------------------------------
-- facturas
-- Cabecera inmutable de cada factura CARGADA, antes de decidir. La decision
-- (FACTURA aceptada o RECHAZO) vive en el libro y en alertas, nunca aqui, asi
-- que los duplicados rechazados tambien quedan visibles. MergeTree plano.
-- ORDER BY (nit, numero_factura, id) hace D2 (NIT + numero) una busqueda por
-- clave primaria. D1 (CUFE) y D3 (SHA-256) usan indices bloom. El estado se
-- deriva en v_facturas_estado (libro + alertas), no se muta aqui.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS facturas
(
    id                  String,
    emergencia_id       LowCardinality(String),
    asignacion_id       String,
    nit                 String,
    numero_factura      String,
    cufe                String DEFAULT '',
    sha256              String DEFAULT '',
    fecha_emision       Date,
    total               Int64,
    dian_validada       UInt8 DEFAULT 0,
    dian_fuente         LowCardinality(String) DEFAULT '',   -- CROMA o MOCK
    dian_as_of          Nullable(DateTime64(3, 'UTC')),
    croma_request_hash  String DEFAULT '',
    archivo_url         String DEFAULT '',
    ia_confianza        Map(String, Float32),                -- confianza por campo extraido
    usuario             String DEFAULT '',
    ts                  DateTime64(3, 'UTC'),
    INDEX idx_cufe   cufe   TYPE bloom_filter(0.01) GRANULARITY 4,
    INDEX idx_sha256 sha256 TYPE bloom_filter(0.01) GRANULARITY 4,
    INDEX idx_id     id     TYPE bloom_filter(0.01) GRANULARITY 4,
    INDEX idx_emerg  emergencia_id TYPE set(100) GRANULARITY 4
)
ENGINE = MergeTree
ORDER BY (nit, numero_factura, id);

-- -----------------------------------------------------------------------------
-- factura_items
-- Lineas de factura, denormalizadas con emergencia, nit y fecha. ORDER BY
-- (emergencia_id, item_catalogo, factura_id, linea): la mediana y el MAD de un
-- item en la emergencia leen un rango contiguo. Append-only.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS factura_items
(
    emergencia_id   LowCardinality(String),
    item_catalogo   LowCardinality(String),
    factura_id      String,
    linea           UInt16,
    nit             String,
    descripcion     String DEFAULT '',
    unidad          LowCardinality(String) DEFAULT '',
    cantidad        Decimal(18, 3),
    precio_unitario Int64,
    subtotal        Int64,
    municipio_dane  LowCardinality(String) DEFAULT '',
    fecha           Date,
    INDEX idx_factura factura_id TYPE bloom_filter(0.01) GRANULARITY 4
)
ENGINE = MergeTree
ORDER BY (emergencia_id, item_catalogo, factura_id, linea);

-- -----------------------------------------------------------------------------
-- recibidos
-- Constancia de recibido: quien (pii id), cuando, donde, cantidades por linea y
-- evidencia. Append-only, ORDER BY (emergencia_id, factura_id, ts).
-- Lo causado entra al cuadre via el evento RECIBIDO del libro, esta tabla es el soporte.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS recibidos
(
    id                String,
    emergencia_id     LowCardinality(String),
    factura_id        String,
    recibido_por_pii_id String,
    ts                DateTime64(3, 'UTC'),
    lugar             String,
    municipio_dane    LowCardinality(String) DEFAULT '',
    cantidades        Map(UInt16, Decimal(18, 3)),         -- linea -> cantidad recibida
    evidencia_url     String DEFAULT '',
    evidencia_sha256  String DEFAULT ''
)
ENGINE = MergeTree
ORDER BY (emergencia_id, factura_id, ts);

-- -----------------------------------------------------------------------------
-- necesidades
-- Evaluacion de necesidades por municipio DANE x rubro x item (regla D6).
-- ReplacingMergeTree(version): la necesidad se revisa. Con id al final de la clave
-- una revision reemplaza solo a la misma necesidad.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS necesidades
(
    id              String,
    emergencia_id   LowCardinality(String),
    municipio_dane  LowCardinality(String),
    rubro           LowCardinality(String),
    item_catalogo   LowCardinality(String),
    cantidad        Decimal(18, 3),
    fuente          String DEFAULT '',
    version         UInt64,
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (emergencia_id, municipio_dane, rubro, item_catalogo, id);

-- -----------------------------------------------------------------------------
-- alertas
-- Alertas explicables: regla + nivel + entidad + numero observado + umbral + texto
-- legible. Cambian de estado (ABIERTA a RESUELTA) asi que ReplacingMergeTree(version).
-- El id es parte de la clave para que una revision reemplace solo a su alerta.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS alertas
(
    id              String,
    emergencia_id   LowCardinality(String),
    regla           LowCardinality(String),             -- D1..D6, SOBREPRECIO, S1..S8, SOBREGIRO
    nivel           Enum8('INFO' = 1, 'ALERTA' = 2, 'BLOQUEA' = 3),
    entidad_tipo    LowCardinality(String),             -- FACTURA, PROVEEDOR, ASIGNACION, RUBRO
    entidad_id      String,
    valor           Decimal(18, 4) DEFAULT 0,           -- el numero que dispara la regla
    umbral          Decimal(18, 4) DEFAULT 0,
    unidad          LowCardinality(String) DEFAULT '',  -- ratio, COP, dias, puntos
    detalle         String,                             -- texto legible con el numero
    evidencia       String DEFAULT '',                  -- JSON
    fuente_simulada UInt8 DEFAULT 0,
    estado          Enum8('ABIERTA' = 1, 'RESUELTA' = 2, 'DESCARTADA' = 3) DEFAULT 'ABIERTA',
    resuelta_por    String DEFAULT '',
    version         UInt64,
    ts              DateTime64(3, 'UTC')
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (emergencia_id, regla, entidad_id, id);

-- v_facturas_estado: estado derivado de cada factura a partir del libro y las alertas.
CREATE VIEW IF NOT EXISTS v_facturas_estado AS
SELECT
    f.id AS id, f.emergencia_id AS emergencia_id, f.asignacion_id AS asignacion_id, f.nit AS nit,
    f.numero_factura AS numero_factura, f.total AS total,
    l.causado AS causado, l.pagado AS pagado,
    multiIf(l.pagado > 0, 'PAGADA',
            l.causado > 0, 'RECIBIDA',
            l.aceptada > 0, 'PENDIENTE_SOPORTE',
            l.rechazada > 0, 'RECHAZADA', 'CARGADA') AS estado,
    a.bloqueos_abiertos > 0 AS pago_bloqueado
FROM facturas AS f
LEFT JOIN
(
    SELECT factura_id,
           sumIf(monto, tipo = 'RECIBIDO') AS causado,
           sumIf(monto, tipo = 'PAGO') AS pagado,
           countIf(tipo = 'FACTURA') AS aceptada,
           countIf(tipo = 'RECHAZO') AS rechazada
    FROM eventos_libro WHERE factura_id != '' GROUP BY factura_id
) AS l ON l.factura_id = f.id
LEFT JOIN
(
    SELECT entidad_id, countIf(nivel = 'BLOQUEA' AND estado = 'ABIERTA') AS bloqueos_abiertos
    FROM alertas FINAL WHERE entidad_tipo = 'FACTURA' GROUP BY entidad_id
) AS a ON a.entidad_id = f.id;

-- -----------------------------------------------------------------------------
-- croma_cache
-- Respuesta cruda de Croma por (endpoint, request_hash). ReplacingMergeTree(ts):
-- la ultima respuesta gana, la caja de la demo no vuelve a gastar creditos.
-- La respuesta se guarda como String con ZSTD (no JSON tipado) para no perder
-- ni un campo y poder extraer con JSONExtract.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS croma_cache
(
    endpoint        LowCardinality(String),
    request_hash    String,
    request_json    String CODEC(ZSTD(3)),
    response_json   String CODEC(ZSTD(3)),
    status_code     UInt16,
    as_of           DateTime64(3, 'UTC'),               -- fecha del dato segun Croma
    creditos        UInt16,
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ts)
ORDER BY (endpoint, request_hash);

-- -----------------------------------------------------------------------------
-- croma_llamadas
-- Ledger de llamadas a Croma: cada intento, con o sin red, con creditos gastados
-- (0 si salio de cache). Append-only, ORDER BY (ts, id) porque se lee por rango
-- de tiempo para el presupuesto de creditos.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS croma_llamadas
(
    id              String,
    ts              DateTime64(3, 'UTC'),
    emergencia_id   LowCardinality(String) DEFAULT '',
    endpoint        LowCardinality(String),
    request_hash    String,
    motivo          String DEFAULT '',                  -- proveedor, factura o ingesta que la motivo
    cache_hit       UInt8,
    creditos        UInt16,
    status_code     UInt16,
    latencia_ms     UInt32 DEFAULT 0,
    error           String DEFAULT '',
    fuente_simulada UInt8 DEFAULT 0
)
ENGINE = MergeTree
ORDER BY (ts, id);

-- =============================================================================
-- Semilla: valores por defecto de docs/PARAMETROS.md (version 1, global '*').
-- Idempotente: solo inserta las claves que aun no existen en version 1.
-- Todo cambio posterior es una fila nueva con version mayor.
-- =============================================================================
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('peso_inicial_AGUA', 0.20, '', 'ratio', '§1'),
    ('peso_inicial_ALB', 0.25, '', 'ratio', '§1'),
    ('peso_inicial_SAL', 0.20, '', 'ratio', '§1'),
    ('peso_inicial_ALI', 0.20, '', 'ratio', '§1'),
    ('peso_inicial_LOG', 0.10, '', 'ratio', '§1'),
    ('peso_inicial_RES', 0.05, '', 'ratio', '§1'),
    ('rubro_reserva', 0, 'RES', '', '§1'),
    ('reserva_absorbe_reducciones_primero', 1, '', 'bool', '§2'),
    ('umbral_alerta', 0.80, '', 'ratio', '§2'),
    ('umbral_critico', 0.95, '', 'ratio', '§2'),
    ('umbral_bloqueo', 1.00, '', 'ratio', '§2'),
    ('aprobaciones_critico', 2, '', 'firmas', '§2'),
    ('aprobaciones_reserva', 2, '', 'firmas', '§2'),
    ('dup_tolerancia_total', 0.01, '', 'ratio', '§3'),
    ('dup_ventana_dias', 3, '', 'dias', '§3'),
    ('dup_similitud_items', 0.80, '', 'ratio', '§3'),
    ('fracc_ventana_dias', 7, '', 'dias', '§3'),
    ('fracc_min_facturas', 3, '', 'facturas', '§3'),
    ('fracc_umbral_cop', 20000000, '', 'COP', '§3'),
    ('fracc_banda_debajo', 0.30, '', 'ratio', '§3'),
    ('sobreprecio_alerta', 1.20, '', 'ratio', '§4'),
    ('sobreprecio_bloqueo', 1.50, '', 'ratio', '§4'),
    ('z_alerta', 2.0, '', 'z', '§4'),
    ('z_bloqueo', 3.5, '', 'z', '§4'),
    ('n_min_mediana_local', 5, '', 'obs', '§4'),
    ('ventana_referencia_meses', 12, '', 'meses', '§4'),
    ('prima_emergencia', 1.10, '', 'ratio', '§4'),
    ('s1_dias', 90, '', 'dias', '§5'),
    ('s1_puntos', 30, '', 'puntos', '§5'),
    ('s2_puntos', 20, '', 'puntos', '§5'),
    ('s3_puntos', 15, '', 'puntos', '§5'),
    ('s4_puntos', 15, '', 'puntos', '§5'),
    ('s4_multiplo', 5, '', 'veces', '§5'),
    ('s5_puntos', 25, '', 'puntos', '§5'),
    ('s6_puntos', 10, '', 'puntos', '§5'),
    ('s6_concentracion', 0.30, '', 'ratio', '§5'),
    ('s7_puntos', 40, '', 'puntos', '§5'),
    ('s8_puntos', 100, '', 'puntos', '§5'),
    ('score_alerta_min', 30, '', 'puntos', '§5'),
    ('score_no_validado_min', 60, '', 'puntos', '§5'),
    ('aprobaciones_proveedor_alerta', 2, '', 'firmas', '§5'),
    ('dias_inscripcion_temprana', 30, '', 'dias', '§5'),
    ('monto_max_temprano', 0.10, '', 'ratio', '§5'),
    ('monto_max_tardio', 0.03, '', 'ratio', '§5'),
    ('tolerancia_cantidad', 0, '', 'ratio', '§6'),
    ('dias_max_sin_soporte', 15, '', 'dias', '§6'),
    ('d6_ventana_dias', 15, '', 'dias', '§9'),
    ('d6_tolerancia_necesidad', 1.10, '', 'ratio', '§9'),
    ('ia_confianza_min_campo', 0.90, '', 'ratio', '§10'),
    ('croma_cache_ttl_horas', 24, '', 'horas', '§11'),
    ('croma_creditos_tope_demo', 1000, '', 'creditos', '§11'),
    ('croma_per_page', 100, '', 'registros', '§11'),
    ('croma_monto_controles_completos', 0.05, '', 'ratio', '§11'),
    ('oc_fracc_ventana_dias', 7, '', 'dias', '§14'),
    ('oc_fracc_min_contratos', 3, '', 'contratos', '§14'),
    ('oc_concentracion', 0.30, '', 'ratio', '§14'),
    ('oc_concentracion_min_contratos', 5, '', 'contratos', '§14'),
    ('oc_dup_ventana_dias', 30, '', 'dias', '§14'),
    ('oc_dup_distancia_objeto', 0.15, '', 'ratio', '§14'),
    ('oc_monto_multiplo', 5, '', 'veces', '§14'),
    ('oc_monto_min_n', 10, '', 'contratos', '§14'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- Catalogo minimo de rubros de la demo se carga por emergencia desde la app o la
-- semilla (los 6 codigos de PARAMETROS §1: AGUA, ALB, SAL, ALI, LOG, RES).

-- -----------------------------------------------------------------------------
-- contratos_observados  (OBSERVACION EXTERNA, SPEC 1.2)
-- Indice de contratos de urgencia manifiesta de SECOP II (datos abiertos jbjy-vk9h).
-- Vive FUERA del libro: importar un contrato no crea ADICION, ASIGNACION ni PAGO.
-- ReplacingMergeTree(ingestado_ts): reingestar no duplica, gana la ultima lectura.
-- Ley 1581: si el proveedor es persona natural no se guarda nombre ni cedula, solo
-- un hash (proveedor_id = PN-...). La fuente ya los publica, pero el tablero no muestra personas.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contratos_observados
(
    id_contrato          String,
    proceso_de_compra    String DEFAULT '',
    nit_entidad          String,
    entidad              String,
    departamento         LowCardinality(String),
    ciudad               LowCardinality(String),
    estado_contrato      LowCardinality(String),
    tipo_de_contrato     LowCardinality(String),
    justificacion        LowCardinality(String),
    unspsc               String DEFAULT '',             -- 8 digitos, sin el prefijo V1.
    objeto               String,
    fecha_firma          Nullable(DateTime64(3, 'UTC')),
    fecha_fin            Nullable(DateTime64(3, 'UTC')),
    persona_natural      UInt8,
    proveedor_id         String,                        -- NIT, o PN-hash si es persona natural
    proveedor            String,                        -- razon social, o 'Persona natural'
    valor                Int64,
    valor_facturado      Int64 DEFAULT 0,
    valor_pagado         Int64 DEFAULT 0,
    url                  String DEFAULT '',
    fuente               LowCardinality(String) DEFAULT 'SECOP_II_DATOS_ABIERTOS',
    ingestado_ts         DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY id_contrato;

-- -----------------------------------------------------------------------------
-- unspsc_rubro: segmento UNSPSC (2 digitos) a rubro de respuesta. Lo que no mapea es OTRO
-- (gestion, servicios profesionales...), y eso es justo lo que el agente C6 senala.
-- ReplacingMergeTree(version) para corregir el mapa sin UPDATE.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS unspsc_rubro
(
    segmento   String,
    rubro      LowCardinality(String),
    nombre     String,
    version    UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY segmento;

INSERT INTO unspsc_rubro (segmento, rubro, nombre, version)
SELECT segmento, rubro, nombre, 1
FROM values('segmento String, rubro String, nombre String',
    ('40', 'AGUA', 'Sistemas de distribucion y acondicionamiento'), ('47', 'AGUA', 'Limpieza y tratamiento de agua'),
    ('30', 'ALB', 'Estructuras y componentes de construccion'), ('49', 'ALB', 'Camping y recreacion (carpas)'),
    ('52', 'ALB', 'Enseres domesticos'), ('56', 'ALB', 'Muebles y mobiliario'), ('72', 'ALB', 'Servicios de construccion'), ('95', 'ALB', 'Terrenos y edificaciones'),
    ('41', 'SAL', 'Equipo de laboratorio'), ('42', 'SAL', 'Equipo medico'), ('51', 'SAL', 'Medicamentos'), ('85', 'SAL', 'Servicios de salud'),
    ('50', 'ALI', 'Alimentos y bebidas'), ('90', 'ALI', 'Servicios de alimentacion'),
    ('15', 'LOG', 'Combustibles'), ('24', 'LOG', 'Manejo de materiales'), ('25', 'LOG', 'Vehiculos'), ('78', 'LOG', 'Transporte y almacenamiento'))
WHERE segmento NOT IN (SELECT segmento FROM unspsc_rubro);

-- v_contratos: indice con el rubro sugerido por el segmento UNSPSC.
CREATE VIEW IF NOT EXISTS v_contratos AS
SELECT c.*, if(u.rubro = '', 'OTRO', u.rubro) AS rubro_sugerido
FROM (SELECT * FROM contratos_observados FINAL) AS c
LEFT JOIN (SELECT segmento, rubro FROM unspsc_rubro FINAL) AS u ON u.segmento = substring(c.unspsc, 1, 2);
