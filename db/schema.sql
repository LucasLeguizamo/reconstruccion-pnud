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
                          'RECHAZO' = 9, 'DESBLOQUEO' = 10, 'SOBREGIRO' = 11, 'RESOLUCION' = 12),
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

-- RESOLUCION (ADR 0007): resolucion con dos firmas de una alerta que retiene un pago. Monto 0, no toca el cuadre.
-- Migracion compatible para bases ya creadas: agregar un valor al final de un Enum8 solo cambia metadatos.
ALTER TABLE eventos_libro MODIFY COLUMN tipo Enum8('ADICION' = 1, 'REDUCCION' = 2, 'REPROGRAMACION' = 3, 'ASIGNACION' = 4,
    'LIBERACION' = 5, 'FACTURA' = 6, 'RECIBIDO' = 7, 'PAGO' = 8, 'RECHAZO' = 9, 'DESBLOQUEO' = 10, 'SOBREGIRO' = 11, 'RESOLUCION' = 12);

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
-- parametros_vigentes(emergencia_id, a_fecha)  -- VISTA PARAMETRIZADA
-- Unica forma de leer parametros en consultas y agentes (reemplaza el CTE `prm`
-- que estaba copiado en ~16 archivos y que en C1-C4 ignoraba el override).
-- Prioridad: fila de la emergencia > global '*'; dentro de cada una, la ultima por
-- (vigente_desde, version); solo filas con vigente_desde <= a_fecha.
-- Uso: parametros_vigentes(emergencia_id = 'x', a_fecha = now64(3))
-- Regla clickhouse-best-practices schema-pk-filter-on-orderby: el WHERE por
-- emergencia_id usa el prefijo de la clave de `parametros`.
-- CREATE OR REPLACE: idempotente y deja aplicar cambios de la definicion.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW parametros_vigentes AS
SELECT
    clave,
    argMax(valor_num, k) AS valor_num,
    argMax(valor_txt, k) AS valor_txt,
    argMax(unidad, k) AS unidad,
    argMax(version, k) AS version,
    argMax(vigente_desde, k) AS vigente_desde,
    if(argMax(emergencia_id, k) = '*', 'global', 'emergencia') AS origen
FROM
(
    SELECT *, (emergencia_id != '*', vigente_desde, version) AS k
    FROM parametros
    WHERE emergencia_id IN ({emergencia_id:String}, '*')
      AND vigente_desde <= {a_fecha:DateTime64(3, 'UTC')}
)
GROUP BY clave;

-- -----------------------------------------------------------------------------
-- roles_asignados  (quien puede hacer que; solo protege ESCRITURAS)
-- Append-only: otorgar y revocar son filas nuevas, nunca UPDATE/DELETE
-- (clickhouse-best-practices insert-mutation-avoid-update / -delete).
-- rol y accion son Enum8 (schema-types-enum). emergencia_id '*' = todas.
-- pin_hash: scrypt, formato scrypt$N$r$p$salt_hex$hash_hex; vacio en REVOCA.
-- ORDER BY (usuario_id, emergencia_id, rol, vigente_desde): la lectura es por usuario.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles_asignados
(
    usuario_id      String,
    nombre          String,                                  -- PII (nombre de persona)
    emergencia_id   LowCardinality(String) DEFAULT '*',
    rol             Enum8('COORDINADOR' = 1, 'APROBADOR' = 2, 'REVISOR_COMPRAS' = 3, 'RECEPTOR' = 4, 'PAGADOR' = 5, 'SUPERVISOR' = 6, 'COMUNICACIONES' = 7),
    accion          Enum8('OTORGA' = 1, 'REVOCA' = 2),
    vigente_desde   DateTime64(3, 'UTC'),
    otorgado_por    String,
    motivo          String,
    pin_hash        String DEFAULT '',
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (usuario_id, emergencia_id, rol, vigente_desde);

-- Migracion compatible para bases ya creadas: agregar un valor al final de un Enum8 solo cambia metadatos
-- (no reescribe partes) y repetirla es un no-op. Los valores existentes conservan su numero.
ALTER TABLE roles_asignados MODIFY COLUMN rol Enum8('COORDINADOR' = 1, 'APROBADOR' = 2, 'REVISOR_COMPRAS' = 3, 'RECEPTOR' = 4, 'PAGADOR' = 5, 'SUPERVISOR' = 6, 'COMUNICACIONES' = 7);

-- roles_vigentes(a_fecha): por (usuario, emergencia, rol) la ultima accion con
-- vigente_desde <= a_fecha; solo si es OTORGA. Las filas con emergencia_id '*' valen
-- para toda emergencia: la app filtra emergencia_id IN (la_emergencia, '*').
-- Si el rol se otorga y se revoca el mismo instante gana REVOCA (el Enum8 la ordena
-- despues: OTORGA = 1, REVOCA = 2), el lado seguro.
CREATE OR REPLACE VIEW roles_vigentes AS
SELECT usuario_id, nombre, emergencia_id, rol, desde AS vigente_desde, otorgado_por, motivo, pin_hash
FROM
(
    SELECT
        usuario_id, emergencia_id, rol,
        argMax(nombre, (vigente_desde, accion)) AS nombre,
        argMax(accion, (vigente_desde, accion)) AS ultima_accion,
        max(vigente_desde) AS desde,
        argMax(otorgado_por, (vigente_desde, accion)) AS otorgado_por,
        argMax(motivo, (vigente_desde, accion)) AS motivo,
        argMax(pin_hash, (vigente_desde, accion)) AS pin_hash
    FROM roles_asignados
    WHERE vigente_desde <= {a_fecha:DateTime64(3, 'UTC')}
    GROUP BY usuario_id, emergencia_id, rol
)
WHERE ultima_accion = 'OTORGA';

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
    documento         String DEFAULT '',               -- PII
    nombre            String DEFAULT '',               -- PII
    telefono          String DEFAULT '',               -- PII
    email             String DEFAULT '',               -- PII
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
    nombre            String,                          -- PII si el actor es persona natural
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
    direccion            String DEFAULT '',            -- PII: domicilio comercial del registro mercantil
    municipio_dane       LowCardinality(String) DEFAULT '',
    estado_rues          LowCardinality(String) DEFAULT '',
    ultimo_anio_renovado UInt16 DEFAULT 0,
    fecha_inscripcion    Date,
    inscripcion_tardia   UInt8 DEFAULT 0,
    estado               Enum8('PENDIENTE' = 0, 'VALIDADO' = 1, 'VALIDADO_CON_ALERTA' = 2, 'NO_VALIDADO' = 3),
    score                UInt8 DEFAULT 0,
    evaluacion_id        String DEFAULT '',            -- une con proveedor_senales
    rep_legal_pii_id     String DEFAULT '',            -- referencia a personas_pii (el id no es PII, el join si)
    contacto_pii_id      String DEFAULT '',            -- idem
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

-- Precio techo como limite de politica (PARAMETROS §4 referencia 3, CONTROL_PRECIOS): quien lo aprobo, con que
-- soporte y desde/hasta cuando vale. La compuerta solo retiene un pago contra un techo vigente hoy.
-- ALTER ... IF NOT EXISTS: idempotente en bases ya creadas.
ALTER TABLE catalogo_items ADD COLUMN IF NOT EXISTS techo_responsable String DEFAULT '' AFTER precio_techo;
ALTER TABLE catalogo_items ADD COLUMN IF NOT EXISTS techo_soporte String DEFAULT '' AFTER techo_responsable;
ALTER TABLE catalogo_items ADD COLUMN IF NOT EXISTS techo_vigente_desde Nullable(Date) AFTER techo_soporte;
ALTER TABLE catalogo_items ADD COLUMN IF NOT EXISTS techo_vigente_hasta Nullable(Date) AFTER techo_vigente_desde;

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
    regla           LowCardinality(String),             -- D1..D6, SOBREPRECIO, SIN_REFERENCIA, S1..S8, SOBREGIRO, C1..C5, P1 (cambio de parametro rechazado), R1 (rechazo por rol o separacion de funciones)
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
-- pago_bloqueado: alguna alerta BLOQUEA que no esta RESUELTA (DESCARTADA tambien retiene, ADR 0007).
CREATE OR REPLACE VIEW v_facturas_estado AS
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
    SELECT entidad_id, countIf(nivel = 'BLOQUEA' AND estado != 'RESUELTA') AS bloqueos_abiertos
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
    request_json    String CODEC(ZSTD(3)),              -- PII: puede llevar el documento consultado
    response_json   String CODEC(ZSTD(3)),              -- PII: copia cruda (rep. legal, telefono, email, direccion)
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
    ('aprobaciones_sobregiro', 2, '', 'firmas', '§2'),
    ('aprobaciones_fraccionamiento', 2, '', 'firmas', '§3'),
    ('aprobaciones_resolver_alerta', 2, '', 'firmas', '§4'),
    ('dup_tolerancia_total', 0.01, '', 'ratio', '§3'),
    ('dup_ventana_dias', 7, '', 'dias', '§3'),
    ('dup_similitud_items', 0.80, '', 'ratio', '§3'),
    ('dup_tolerancia_cantidad', 0.01, '', 'ratio', '§3'),
    ('dup_tolerancia_precio', 0.01, '', 'ratio', '§3'),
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
    ('adicion_monto_segunda_firma', 200000000, '', 'COP', '§8'),
    ('aprobaciones_adicion', 2, '', 'firmas', '§8'),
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
    ('oc_monto_min_n', 10, '', 'contratos', '§14'),
    ('oc_monto_severidad_alta', 100, '', 'veces', '§14'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- Migracion (ADR 0008): dup_ventana_dias pasa de 3 a 7 dias. Una base sembrada antes tiene la version 1 en 3 y la
-- semilla de arriba no la toca (solo inserta claves nuevas): se agrega la version 2 global, no retroactiva. En una base
-- nueva la version 1 ya vale 7 y esto no inserta nada. Idempotente.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', 'dup_ventana_dias', 7, '', 'dias', 2, now64(3), 'sistema',
       'ADR 0008: una copia corrida 4 dias esquivaba D4 con la ventana de 3', 'PARAMETROS.md §3'
WHERE (SELECT count() FROM parametros WHERE emergencia_id = '*' AND clave = 'dup_ventana_dias' AND valor_num = 7) = 0;

-- -----------------------------------------------------------------------------
-- Semilla demo de roles: un usuario por rol (comunica1 = COMUNICACIONES, aprueba pildoras) y un segundo COORDINADOR, un segundo
-- APROBADOR y un segundo REVISOR_COMPRAS (para mostrar la separacion de funciones: quien carga una factura no pide la
-- resolucion de su alerta, ADR 0008). Todos con emergencia '*'.
-- PIN DE DEMO: 1234 para todos (scrypt N=16384, r=8, p=1, keylen 32, sal propia por usuario;
-- generado con node crypto.scryptSync). Nunca usar en produccion.
-- Idempotente: solo inserta usuarios que aun no tienen filas.
-- -----------------------------------------------------------------------------
INSERT INTO roles_asignados (usuario_id, nombre, emergencia_id, rol, accion, vigente_desde, otorgado_por, motivo, pin_hash)
SELECT usuario_id, nombre, emergencia_id, rol, 'OTORGA', toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Semilla de demo (PIN 1234)', pin_hash
FROM values('usuario_id String, nombre String, emergencia_id String, rol String, pin_hash String',
    ('coord1', 'Ana Coordinadora', '*', 'COORDINADOR', 'scrypt$16384$8$1$3a109d7fa3051501318309cf60cfb8c4$d5c0c549d925f90076f9e9d5b5a2d8e4de716d76c6b6f59f421ba3b775271e60'),
    ('coord2', 'Luis Coordinador', '*', 'COORDINADOR', 'scrypt$16384$8$1$02579f5c481fd258cef144b0727567fa$8c222dccb41d2d643ae4d8778c5bfe570310a6ec6c5ca219fabdb1fba63293dc'),
    ('aprob1', 'Maria Aprobadora', '*', 'APROBADOR', 'scrypt$16384$8$1$269d24c9db4efab84c1f213026d57665$67afc0b9a2e736d6a31fac4b6b33c9e161f1e905d5ce5e151e7ba769c7837b32'),
    ('aprob2', 'Pedro Aprobador', '*', 'APROBADOR', 'scrypt$16384$8$1$2ef8325eca2d519acc61f198fb5932ba$81562f60a60ba4d0f6b23652c8148a83c1c48ebcc7193677faf343aa553f1e88'),
    ('compras1', 'Carla Compras', '*', 'REVISOR_COMPRAS', 'scrypt$16384$8$1$d2b40d58cf8fc3a86819a961bc49993c$031cbf0f4a54aa1b312fd171810da8b99dabacbc2a66508a1d1e052e3822f5df'),
    ('compras2', 'Jorge Compras', '*', 'REVISOR_COMPRAS', 'scrypt$16384$8$1$b8a5bf9841163caa5b6bc670a3614f0a$3f5be7b133349e10dbebcc8f89fdc47e1f2cec292b7b89783fbe315e381cc58f'),
    ('receptor1', 'Diego Receptor', '*', 'RECEPTOR', 'scrypt$16384$8$1$ce672abd737fff2e4cebb18aea87bc32$0d32c75434017fc2bb35010e7b9dfaab50fd911947a3c35e4d777cd176d63d0d'),
    ('pagador1', 'Elena Pagadora', '*', 'PAGADOR', 'scrypt$16384$8$1$d7b0741e4d6dbc2fc025a8e9887ab19e$d6f700e625e6be646ce0924b422249a8ffd0cde19cdd8f973cb516f2be7df8ce'),
    ('super1', 'Sofia Supervisora', '*', 'SUPERVISOR', 'scrypt$16384$8$1$dfa0b38e0fbb6848c2cbde87a6a691da$bd5959328f570abc3a22ea1a39a62af9cf8e9a689de1f8ecd9e167e1368e72b0'),
    ('comunica1', 'Camila Comunicaciones', '*', 'COMUNICACIONES', 'scrypt$16384$8$1$8104b368cf94a773a13dff8ad11d9071$f717065baf336a03a5d77a76375367e4fbb78bb0adbe8f275d95371fc683863e'))
WHERE usuario_id NOT IN (SELECT usuario_id FROM roles_asignados);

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

-- -----------------------------------------------------------------------------
-- pildoras: videos cortos para la ciudadania sobre hechos del libro (ADR 0004).
-- Append-only como el libro: cada cambio de estado (BORRADOR -> APROBADA | RECHAZADA) es una fila
-- nueva con quien, cuando y por que; nunca UPDATE/DELETE (insert-mutation-avoid-update).
-- Cada fila repite el contenido (texto de Claude, datos usados, modelo, ruta del MP4) para que
-- cualquier version se lea sola. datos = JSON con las cifras que puso la plantilla (nunca Claude).
-- ORDER BY (emergencia_id, id, ts): la cola y la pagina publica leen por emergencia y por pildora.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pildoras
(
    id              String,
    emergencia_id   LowCardinality(String),
    estado          Enum8('BORRADOR' = 1, 'APROBADA' = 2, 'RECHAZADA' = 3),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3),
    usuario         String,                                  -- quien registra este estado (id, no nombre)
    motivo          String DEFAULT '',                       -- obligatorio al rechazar
    origen          Enum8('EVENTO' = 1, 'RESUMEN' = 2),
    evento_id       String DEFAULT '',                       -- evento del libro (origen EVENTO)
    fecha_resumen   String DEFAULT '',                       -- AAAA-MM-DD (origen RESUMEN)
    generada_por    String,                                  -- quien pidio la generacion ('sistema' si fue el script)
    titular         String DEFAULT '',                       -- texto de Claude
    frase           String DEFAULT '',                       -- texto de Claude
    regla_en_claro  String DEFAULT '',                       -- texto de Claude
    datos           String DEFAULT '',                       -- JSON: cifras y regla puestas por la plantilla
    modelo          LowCardinality(String) DEFAULT '',
    mp4             String DEFAULT '',                       -- ruta servible (/pildoras/<id>.mp4)
    CONSTRAINT c_pildora_quien CHECK usuario != '' AND generada_por != '',
    CONSTRAINT c_pildora_rechazo_motivo CHECK estado != 'RECHAZADA' OR motivo != ''
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, ts);

-- pildoras_vigentes: el ultimo estado de cada pildora. Si dos estados caen en el mismo instante gana el de
-- mayor Enum (RECHAZADA sobre APROBADA sobre BORRADOR), el lado seguro.
CREATE OR REPLACE VIEW pildoras_vigentes AS
SELECT
    id,
    argMax(p_emergencia_id, (p_ts, p_estado)) AS emergencia_id,
    argMax(p_estado, (p_ts, p_estado)) AS estado,
    argMax(p_usuario, (p_ts, p_estado)) AS usuario,
    argMax(p_motivo, (p_ts, p_estado)) AS motivo,
    argMax(p_origen, (p_ts, p_estado)) AS origen,
    argMax(p_evento_id, (p_ts, p_estado)) AS evento_id,
    argMax(p_fecha_resumen, (p_ts, p_estado)) AS fecha_resumen,
    argMax(p_generada_por, (p_ts, p_estado)) AS generada_por,
    argMax(p_titular, (p_ts, p_estado)) AS titular,
    argMax(p_frase, (p_ts, p_estado)) AS frase,
    argMax(p_regla_en_claro, (p_ts, p_estado)) AS regla_en_claro,
    argMax(p_datos, (p_ts, p_estado)) AS datos,
    argMax(p_modelo, (p_ts, p_estado)) AS modelo,
    argMax(p_mp4, (p_ts, p_estado)) AS mp4,
    max(p_ts) AS ts,
    min(p_ts) AS creada_ts
FROM
(
    SELECT id, ts AS p_ts, emergencia_id AS p_emergencia_id, usuario AS p_usuario, motivo AS p_motivo, origen AS p_origen, evento_id AS p_evento_id, fecha_resumen AS p_fecha_resumen, generada_por AS p_generada_por, titular AS p_titular, frase AS p_frase, regla_en_claro AS p_regla_en_claro, datos AS p_datos, modelo AS p_modelo, mp4 AS p_mp4, estado AS p_estado
    FROM pildoras
)
GROUP BY id;
