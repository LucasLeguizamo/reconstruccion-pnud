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
-- OPERACION: la crea una entidad desde la plataforma. SECOP: emergencia real armada con contratos publicados en SECOP II
-- (db/emergencia_secop.sh). SIMULACION: escena de ensayo (db/escena.sh, db/escena_r08.sh); no se muestra en las vistas.
ALTER TABLE emergencias ADD COLUMN IF NOT EXISTS origen LowCardinality(String) DEFAULT 'OPERACION' AFTER moneda;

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
-- compuerta_turnos (ADR 0031): turno por clave (emergencia, PQR, pildora) que excluye entre instancias.
-- Append-only: pedir y soltar son filas nuevas (PIDE con vencimiento del reloj del servidor, SUELTA); un turno esta
-- vivo si tiene PIDE sin vencer y ninguna SUELTA. Lo escribe y lee web/lib/turno.ts con insert sincrono y
-- select_sequential_consistency = 1. TTL en vez de DELETE (insert-mutation-avoid-delete); ORDER BY por la clave que
-- filtra cada lectura (schema-pk-filter-on-orderby); sin particion (schema-partition-start-without).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS compuerta_turnos
(
    clave           String,
    token           String,
    tipo            Enum8('PIDE' = 1, 'SUELTA' = 2),
    vence           DateTime64(3, 'UTC'),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3),
    instancia       String DEFAULT ''                -- host:pid, para diagnostico
)
ENGINE = MergeTree
ORDER BY (clave, token, ts)
TTL toDateTime(ts) + INTERVAL 1 DAY;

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
    rol             Enum8('COORDINADOR' = 1, 'APROBADOR' = 2, 'REVISOR_COMPRAS' = 3, 'RECEPTOR' = 4, 'PAGADOR' = 5, 'SUPERVISOR' = 6, 'COMUNICACIONES' = 7, 'CONTRATISTA' = 8, 'PROVEEDOR' = 9, 'CONTROL' = 10),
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
-- CONTRATISTA, PROVEEDOR y CONTROL: paneles por actor (ADR 0037); el ciclo programado de ADR 0022 tambien los necesita declarados.
ALTER TABLE roles_asignados MODIFY COLUMN rol Enum8('COORDINADOR' = 1, 'APROBADOR' = 2, 'REVISOR_COMPRAS' = 3, 'RECEPTOR' = 4, 'PAGADOR' = 5, 'SUPERVISOR' = 6, 'COMUNICACIONES' = 7, 'CONTRATISTA' = 8, 'PROVEEDOR' = 9, 'CONTROL' = 10);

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
-- S9 capacidad (PARAMETROS §5, ADR 0014) y S10 historial en SECOP (ADR 0026): se evaluan al ASIGNAR, con evaluacion_id =
-- id del pedido (S10 con 0 puntos). Agregar valores al final de un Enum8 es un cambio de metadatos (no reescribe partes) y
-- es idempotente. Un solo ALTER con la lista completa: el codigo es clave del ORDER BY y ClickHouse no deja quitarle valores,
-- asi que un ALTER previo con menos valores fallaria al reaplicar.
ALTER TABLE proveedor_senales MODIFY COLUMN codigo Enum8('S1' = 1, 'S2' = 2, 'S3' = 3, 'S4' = 4, 'S5' = 5, 'S6' = 6, 'S7' = 7, 'S8' = 8, 'S9' = 9, 'S10' = 10);

-- -----------------------------------------------------------------------------
-- pn_antecedentes (ADR 0034): antecedentes en firme de la persona natural con un contrato de la crisis de cuantia atipica (A32),
-- consultados con Croma por su documento (web/scripts/auditoria.ts reputacion --pn). Tabla INTERNA (Ley 1581, ADR 0024): la
-- llave es el proveedor_id seudonimo de la ingesta (PN-<hash>, o la cedula que SECOP publica como NIT si pn_efectiva la detecta);
-- no guarda el documento en claro ni el nombre. detalle dice «el contratista», nunca quien es. Alimenta A11 y la cobertura
-- AUDITADO de v_score_contrato. Append-only (MergeTree): una nueva consulta agrega una fila con otro evaluacion_id; se lee la ultima.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pn_antecedentes
(
    proveedor_id     String,                            -- PN-<hash> (o cedula-NIT ya presente en contratos_observados)
    evaluacion_id    String,
    con_sanciones    UInt8,                             -- 1 = se consulto secop/sanctions-search
    con_fiscal       UInt8,                             -- 1 = se consulto contraloria/fiscal-records
    con_disciplinario UInt8,                            -- 1 = se consulto procuraduria/disciplinary-records
    antecedentes     UInt8,                             -- cuantos antecedentes en firme encontro
    fuente           LowCardinality(String) DEFAULT '', -- fuente del primero (SECOP, CONTRALORIA, PROCURADURIA)
    croma_endpoint   LowCardinality(String) DEFAULT '',
    detalle          String,                            -- texto legible, sin documento ni nombre
    motivo           String DEFAULT '',                 -- motivo del ledger de Croma (croma_llamadas)
    ts               DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (proveedor_id, ts);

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
    regla           LowCardinality(String),             -- D1..D6, SOBREPRECIO, SIN_REFERENCIA, S1..S10, SOBREGIRO, C1..C5, P1 (cambio de parametro rechazado), R1 (rechazo por rol o separacion de funciones)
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
    fuente_simulada UInt8 DEFAULT 0,
    cuenta          LowCardinality(String) DEFAULT ''   -- huella de CROMA_API_KEY (SHA-256, 12 hex): el tope es por cuenta
)
ENGINE = MergeTree
ORDER BY (ts, id);
ALTER TABLE croma_llamadas ADD COLUMN IF NOT EXISTS cuenta LowCardinality(String) DEFAULT '' AFTER fuente_simulada;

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
    ('gate_historial_nivel_min', 0, 'ALTO', '', '§5'),
    ('gate_historial_reglas_firma', 0, 'A32', '', '§5'),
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
    ('oc_concentracion', 0.70, '', 'ratio', '§14'),
    ('oc_concentracion_min_contratos', 5, '', 'contratos', '§14'),
    ('oc_dup_ventana_dias', 30, '', 'dias', '§14'),
    ('oc_dup_distancia_objeto', 0.15, '', 'ratio', '§14'),
    ('oc_monto_multiplo', 15, '', 'veces', '§14'),
    ('oc_monto_min_n', 10, '', 'contratos', '§14'),
    ('oc_monto_severidad_alta', 100, '', 'veces', '§14'),
    ('sim_ventana_dias', 90, '', 'dias', '§25'),
    ('sim_alerta_media', 70, '', 'puntos', '§25'),
    ('sim_alerta_alta', 90, '', 'puntos', '§25'),
    ('sim_peso_unspsc', 0.30, '', 'ratio', '§25'),
    ('sim_peso_objeto', 0.40, '', 'ratio', '§25'),
    ('sim_peso_items', 0.30, '', 'ratio', '§25'),
    ('sim_fracc_ventana_dias', 30, '', 'dias', '§25'),
    ('sim_fracc_min_compras', 3, '', 'compras', '§25'),
    ('otp_ttl_minutos', 10, '', 'minutos', '§25'),
    ('otp_intentos_max', 3, '', 'intentos', '§25'),
    ('evidencia_exif_max_horas', 72, '', 'horas', '§25'),
    ('reporte_campana_ventana_horas', 24, '', 'horas', '§25'),
    ('reporte_campana_min_reportes', 5, '', 'reportes', '§25'),
    ('reporte_campana_cuentas_nuevas_dias', 7, '', 'dias', '§25'),
    ('reporte_campana_similitud_texto', 0.80, '', 'ratio', '§25'),
    ('aprobaciones_cambio_presupuesto', 2, '', 'firmas', '§25'),
    ('sync_tolerancia_valor', 0.01, '', 'ratio', '§25'),
    ('proyeccion_ventana_dias', 7, '', 'dias', '§25'),
    ('proyeccion_alerta_dias', 15, '', 'dias', '§25'),
    ('sync_valor_atipico_factor', 3, '', 'ratio', '§25'),
    ('sync_factura_dias', 5, '', 'dias', '§25'),
    ('sync_validaciones_max', 2, '', 'consultas', '§25'),
    ('sync_solape_horas', 24, '', 'horas', '§25'),
    ('ciudadano_registros_ip_dia', 3, '', 'registros', '§25'),
    ('ciudadano_cuentas_dispositivo', 1, '', 'cuentas', '§25'),
    ('evidencia_distancia_max_km', 25, '', 'km', '§25'),
    ('reportes_falsos_suspension', 1, '', 'reportes', '§25'),
    ('hallazgo_grave_confirmaciones', 2, '', 'firmas', '§25'),
    ('hallazgo_grave_reportes_independientes', 3, '', 'reportes', '§25'),
    ('pqrs_plazo_dias', 15, '', 'dias habiles', '§25'))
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
    ('comunica1', 'Camila Comunicaciones', '*', 'COMUNICACIONES', 'scrypt$16384$8$1$8104b368cf94a773a13dff8ad11d9071$f717065baf336a03a5d77a76375367e4fbb78bb0adbe8f275d95371fc683863e'),
    ('contratista1', 'Operador Mojana (contratista sintetico)', '*', 'CONTRATISTA', 'scrypt$16384$8$1$158a9ac94219430076767638358bdde9$c26456c7f9a30d1a03364e922174a5328bcc3ed38d428d79f8a2cc9f899f6648'),
    ('contratista2', 'Operador Sucre (contratista sintetico)', '*', 'CONTRATISTA', 'scrypt$16384$8$1$516fa2f18419abef85a40e7f1fc791cd$6cae3c8d03fe825085081d504322734961f217f9a437be72488c2c310a3960dd'),
    ('proveedor1', 'Agua Vital SAS (proveedor sintetico)', '*', 'PROVEEDOR', 'scrypt$16384$8$1$504c26a518374eb26eac634f0a581418$021d9cf982220a332f2bd27c74783af2c7b94bc731ca0e7b3f1f571ec2293936'),
    ('proveedor2', 'Suministros Express SAS (proveedor sintetico)', '*', 'PROVEEDOR', 'scrypt$16384$8$1$26c996e006cbfa25c6d6a8a4a35a5fdb$c81f3e32146972da02c0a8b22471e4d0fa5ad72208f44c8d398c75f796e30d46'),
    ('control1', 'Clara Contraloria', '*', 'CONTROL', 'scrypt$16384$8$1$3747463318a59dfd6f6c554c2fcbc6a7$da32c94f2568480f9032e389d205e5d653d21ba3c4f40aa9ba9bd849363962d3'))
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

-- =============================================================================
-- Paneles por actor (ADR 0029, PARAMETROS §25)
-- Todo append-only: MergeTree con version, la ultima version por id se lee con
-- LIMIT 1 BY en las vistas *_vigentes. Nunca UPDATE ni DELETE: la historia queda.
-- =============================================================================

-- usuarios_entidad: a que entidad pertenece cada usuario (doble aprobacion de OTRA
-- entidad) y, para el rol PROVEEDOR, a que NIT esta atado. Append-only por vigencia.
CREATE TABLE IF NOT EXISTS usuarios_entidad
(
    usuario_id      String,
    entidad         LowCardinality(String),
    nit             String DEFAULT '',
    vigente_desde   DateTime64(3, 'UTC'),
    otorgado_por    String,
    motivo          String,
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (usuario_id, vigente_desde);

CREATE OR REPLACE VIEW usuarios_entidad_vigente AS
SELECT usuario_id, argMax(entidad, vigente_desde) AS entidad, argMax(nit, vigente_desde) AS nit
FROM usuarios_entidad WHERE vigente_desde <= now64(3) GROUP BY usuario_id;

INSERT INTO usuarios_entidad (usuario_id, entidad, nit, vigente_desde, otorgado_por, motivo)
SELECT usuario_id, entidad, nit, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema', 'Semilla de demo (ADR 0029)'
FROM values('usuario_id String, entidad String, nit String',
    ('coord1', 'PNUD', ''), ('aprob1', 'PNUD', ''), ('compras1', 'PNUD', ''), ('pagador1', 'PNUD', ''), ('super1', 'PNUD', ''),
    ('comunica1', 'PNUD', ''), ('coord2', 'UNGRD', ''), ('aprob2', 'UNGRD', ''), ('compras2', 'UNGRD', ''), ('receptor1', 'UNGRD', ''),
    ('control1', 'CONTRALORIA', ''), ('contratista1', 'OPERADOR_MOJANA', ''), ('contratista2', 'OPERADOR_SUCRE', ''),
    ('proveedor1', 'PROVEEDOR', '900123456'), ('proveedor2', 'PROVEEDOR', '901234567'))
WHERE usuario_id NOT IN (SELECT usuario_id FROM usuarios_entidad);

-- solicitudes_gasto: pedido de un contratista. No toca el cupo: la decision del
-- validador y la asignacion por la compuerta son versiones nuevas.
CREATE TABLE IF NOT EXISTS solicitudes_gasto
(
    id                String,
    emergencia_id     LowCardinality(String),
    version           UInt32,
    estado            Enum8('PENDIENTE' = 1, 'APROBADA' = 2, 'BLOQUEADA' = 3, 'ASIGNADA' = 4),
    rubro             LowCardinality(String),
    objeto            String,
    unspsc            String DEFAULT '',
    items             Array(String),
    municipio_dane    LowCardinality(String) DEFAULT '',
    monto             Int64,
    proveedor_nit     String DEFAULT '',
    convocatoria_id   String DEFAULT '',
    postulacion_id    String DEFAULT '',
    id_secop          String DEFAULT '',
    solicitante       String,
    entidad           LowCardinality(String) DEFAULT '',
    decisor           String DEFAULT '',
    justificacion     String DEFAULT '',
    evidencia         String DEFAULT '',
    asignacion_id     String DEFAULT '',
    motivo            String,
    usuario           String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_sol_monto CHECK monto > 0,
    CONSTRAINT c_sol_decision CHECK estado NOT IN ('APROBADA', 'BLOQUEADA') OR (justificacion != '' AND evidencia != '' AND decisor != solicitante)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, version);

CREATE OR REPLACE VIEW solicitudes_vigentes AS
SELECT * FROM (SELECT * FROM solicitudes_gasto ORDER BY id, version DESC) LIMIT 1 BY id;

-- convocatorias: llamado abierto por rubro para que los proveedores coticen.
CREATE TABLE IF NOT EXISTS convocatorias
(
    id                String,
    emergencia_id     LowCardinality(String),
    version           UInt32,
    estado            Enum8('ABIERTA' = 1, 'CERRADA' = 2),
    rubro             LowCardinality(String),
    objeto            String,
    unspsc            String DEFAULT '',
    items             Array(String),
    municipio_dane    LowCardinality(String) DEFAULT '',
    presupuesto_ref   Int64 DEFAULT 0,
    cierra            Date,
    usuario           String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, version);

CREATE OR REPLACE VIEW convocatorias_vigentes AS
SELECT * FROM (SELECT * FROM convocatorias ORDER BY id, version DESC) LIMIT 1 BY id;

-- postulaciones: cotizacion de un proveedor a una convocatoria. Volver a postular es
-- una fila nueva, vale la ultima por (convocatoria, NIT).
CREATE TABLE IF NOT EXISTS postulaciones
(
    id                String,
    emergencia_id     LowCardinality(String),
    convocatoria_id   String,
    proveedor_nit     String,
    objeto            String,
    monto             Int64,
    soporte_nombre    String DEFAULT '',
    soporte_sha256    String DEFAULT '',
    usuario           String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_post_monto CHECK monto > 0
)
ENGINE = MergeTree
ORDER BY (emergencia_id, convocatoria_id, proveedor_nit, ts);

-- donaciones: compromiso de un actor donante. Solo la CONCILIADA suma, y lo hace con
-- una ADICION por la compuerta (actor VERIFICADO). El destino queda registrado.
CREATE TABLE IF NOT EXISTS donaciones
(
    id                String,
    emergencia_id     LowCardinality(String),
    version           UInt32,
    estado            Enum8('ANUNCIADA' = 1, 'RECIBIDA' = 2, 'CONCILIADA' = 3),
    actor_id          String,
    donante           String,                        -- razon social; PII si fuera persona natural
    donante_nit       String DEFAULT '',
    monto             Int64,
    moneda            LowCardinality(String) DEFAULT 'COP',
    tasa_cop          Decimal(18, 4) DEFAULT 1,
    monto_cop         Int64,
    destino_rubro     LowCardinality(String) DEFAULT '',
    evidencia_nombre  String DEFAULT '',
    evidencia_sha256  String DEFAULT '',
    antecedentes      String DEFAULT '',             -- JSON de decidirAntecedentes (fuentes, simulada)
    usuario           String,
    motivo            String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_don_monto CHECK monto > 0 AND monto_cop > 0
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, version);

CREATE OR REPLACE VIEW donaciones_vigentes AS
SELECT * FROM (SELECT * FROM donaciones ORDER BY id, version DESC) LIMIT 1 BY id;

-- ciudadanos: cuenta de veeduria. Unicidad por HMAC de cedula y celular (Ley 1581:
-- el dato en claro solo vive en personas_pii, relacion CIUDADANO).
CREATE TABLE IF NOT EXISTS ciudadanos
(
    id                String,
    version           UInt32,
    clave_cc          String,
    clave_cel         String,
    pii_id            String,
    celular_mascara   String,
    estado            Enum8('PENDIENTE_OTP' = 1, 'ACTIVO' = 2, 'SUSPENDIDO' = 3),
    acepta_ley1581_ts DateTime64(3, 'UTC'),
    creado_ts         DateTime64(3, 'UTC'),
    motivo            String DEFAULT '',
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (id, version);

CREATE OR REPLACE VIEW ciudadanos_vigentes AS
SELECT * FROM (SELECT * FROM ciudadanos ORDER BY id, version DESC) LIMIT 1 BY id;

-- reportes_ciudadanos: hallazgo con evidencia. Entra SIN_VERIFICAR, el publico solo
-- ve los CONFIRMADO. hash encadena con el reporte anterior de la emergencia (version 1).
CREATE TABLE IF NOT EXISTS reportes_ciudadanos
(
    id                String,
    emergencia_id     LowCardinality(String),
    version           UInt32,
    radicado          String,
    ciudadano_id      String,
    objetivo          String,                        -- asignacion, solicitud o contrato SECOP
    rubro             LowCardinality(String) DEFAULT '',
    tipo              Enum8('HALLAZGO' = 1, 'EVIDENCIA' = 2, 'OTRO' = 3),
    descripcion       String,
    evidencia_nombre  String DEFAULT '',
    evidencia_tipo    LowCardinality(String) DEFAULT '',
    evidencia_sha256  String DEFAULT '',
    exif_fecha        Nullable(DateTime64(3, 'UTC')),
    exif_lat          Nullable(Float64),
    exif_lon          Nullable(Float64),
    geo_lat           Nullable(Float64),             -- del dispositivo al enviar
    geo_lon           Nullable(Float64),
    marcas            Array(String),
    estado            Enum8('SIN_VERIFICAR' = 1, 'EN_REVISION' = 2, 'CONFIRMADO' = 3, 'DESCARTADO' = 4),
    revisado_por      String DEFAULT '',
    motivo            String DEFAULT '',
    hash              String,
    hash_anterior     String,
    ts_servidor       DateTime64(3, 'UTC'),
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, version);

CREATE OR REPLACE VIEW reportes_vigentes AS
SELECT * FROM (SELECT * FROM reportes_ciudadanos ORDER BY id, version DESC) LIMIT 1 BY id;

-- respuestas_reporte: derecho de respuesta del contratista o proveedor senalado,
-- sin saber quien reporto.
CREATE TABLE IF NOT EXISTS respuestas_reporte
(
    id                String,
    emergencia_id     LowCardinality(String),
    reporte_id        String,
    respondido_por    String,
    texto             String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, reporte_id, ts);

-- sincronizaciones: una fila por contrato cruzado en cada corrida, y una fila CORRIDA
-- con el resumen (aunque no haya contratos nuevos).
CREATE TABLE IF NOT EXISTS sincronizaciones
(
    corrida_id        String,
    emergencia_id     LowCardinality(String),
    origen            Enum8('CRON' = 1, 'MANUAL' = 2),
    resultado         Enum8('CORRIDA' = 0, 'OK' = 1, 'NO_REGISTRADO' = 2, 'FUERA_DE_RUBRO' = 3, 'RUBRO_MAL_ASIGNADO' = 4, 'SOBRECUPO' = 5, 'DIFERENCIA_VALOR' = 6),
    id_contrato       String DEFAULT '',
    proveedor_nit     String DEFAULT '',
    asignacion_id     String DEFAULT '',
    rubro             LowCardinality(String) DEFAULT '',
    detalle           String,
    usuario           String,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, ts, corrida_id, id_contrato);
-- Hallazgos que no son de conciliacion (valor atipico, antecedentes, facturas) y huella del contrato evaluado
-- (valor|facturado|pagado|estado): una corrida solo vuelve a evaluar un contrato si su huella cambio.
ALTER TABLE sincronizaciones MODIFY COLUMN resultado Enum8('CORRIDA' = 0, 'OK' = 1, 'NO_REGISTRADO' = 2, 'FUERA_DE_RUBRO' = 3, 'RUBRO_MAL_ASIGNADO' = 4, 'SOBRECUPO' = 5, 'DIFERENCIA_VALOR' = 6, 'VALOR_ATIPICO' = 7, 'ANTECEDENTES' = 8, 'FACTURADO_SIN_SOPORTE' = 9, 'FACTURA_PENDIENTE' = 10);
ALTER TABLE sincronizaciones ADD COLUMN IF NOT EXISTS huella String DEFAULT '' AFTER detalle;

-- huellas_diarias: ultimo hash encadenado del libro de cada dia, publicado una vez.
CREATE TABLE IF NOT EXISTS huellas_diarias
(
    emergencia_id     LowCardinality(String),
    dia               Date,
    eventos           UInt32,
    ultimo_id         String,
    hash              String,
    usuario           String,
    publicada_ts      DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, dia, publicada_ts);
-- ======================================================================
-- HISTORICO DE CONTRATACION Y PRECIOS (docs/HISTORICO.md, PARAMETROS §22)
-- Todo lo que sigue es aditivo: columnas nuevas con ADD COLUMN IF NOT EXISTS, tablas nuevas y vistas.
-- Ninguna fila de contratos_observados se corrige con UPDATE o DELETE: la estandarizacion vive en v_contratos_std.
-- =============================================================================

-- Columnas utiles de jbjy-vk9h que la ingesta no traia (nombres verificados en el dataset el 12-dic-2026).
-- Sin PII: no se traen representante legal, ordenador del gasto ni supervisor.
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS modalidad LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS fecha_inicio Nullable(DateTime64(3, 'UTC'));
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS dias_adicionados Int32 DEFAULT 0;
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS orden_entidad LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS sector LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS origen_recursos LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS destino_gasto LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS es_pyme LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS valor_pendiente_ejecucion Int64 DEFAULT 0;
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS duracion String DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS localizacion String DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS ultima_actualizacion Nullable(DateTime64(3, 'UTC'));
-- Que dijo SECOP del proveedor y por que una entidad no es persona natural (ADR 0029). Ninguna es PII: tipo de documento, si es
-- grupo (consorcio, union temporal) y la senal que saco al proveedor de la ruta de persona natural.
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS tipo_doc_proveedor LowCardinality(String) DEFAULT '';
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS es_grupo UInt8 DEFAULT 0;
ALTER TABLE contratos_observados ADD COLUMN IF NOT EXISTS proveedor_entidad_motivo LowCardinality(String) DEFAULT '';

-- -----------------------------------------------------------------------------
-- divipola_departamentos: codigo DANE de departamento y las grafias con que lo escriben SECOP y la TVEC.
-- clave = nombre en minusculas, sin tildes ni signos (la misma funcion que aplica v_contratos_std).
-- ReplacingMergeTree(version): corregir una grafia es una version nueva, no un UPDATE.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS divipola_departamentos
(
    codigo   String,
    nombre   String,
    claves   Array(String),
    version  UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY codigo;

INSERT INTO divipola_departamentos (codigo, nombre, claves, version)
SELECT codigo, nombre, claves, 1
FROM values('codigo String, nombre String, claves Array(String)',
    ('05', 'Antioquia', ['antioquia']), ('08', 'Atlántico', ['atlantico']),
    ('11', 'Bogotá, D.C.', ['bogota d c', 'bogota', 'distrito capital de bogota', 'bogota distrito capital']),
    ('13', 'Bolívar', ['bolivar']), ('15', 'Boyacá', ['boyaca']), ('17', 'Caldas', ['caldas']), ('18', 'Caquetá', ['caqueta']),
    ('19', 'Cauca', ['cauca']), ('20', 'Cesar', ['cesar']), ('23', 'Córdoba', ['cordoba']), ('25', 'Cundinamarca', ['cundinamarca']),
    ('27', 'Chocó', ['choco']), ('41', 'Huila', ['huila']), ('44', 'La Guajira', ['la guajira', 'guajira']), ('47', 'Magdalena', ['magdalena']),
    ('50', 'Meta', ['meta']), ('52', 'Nariño', ['narino']), ('54', 'Norte de Santander', ['norte de santander']), ('63', 'Quindío', ['quindio']),
    ('66', 'Risaralda', ['risaralda']), ('68', 'Santander', ['santander']), ('70', 'Sucre', ['sucre']), ('73', 'Tolima', ['tolima']),
    ('76', 'Valle del Cauca', ['valle del cauca', 'valle']), ('81', 'Arauca', ['arauca']), ('85', 'Casanare', ['casanare']),
    ('86', 'Putumayo', ['putumayo']),
    ('88', 'San Andrés, Providencia y Santa Catalina', ['san andres providencia y santa catalina', 'san andres', 'archipielago de san andres providencia y santa catalina']),
    ('91', 'Amazonas', ['amazonas']), ('94', 'Guainía', ['guainia']), ('95', 'Guaviare', ['guaviare']), ('97', 'Vaupés', ['vaupes']),
    ('99', 'Vichada', ['vichada']))
WHERE codigo NOT IN (SELECT codigo FROM divipola_departamentos);

-- -----------------------------------------------------------------------------
-- emergencia_ambito: departamentos del ambito territorial de una declaratoria, con la norma que los pone o los saca.
-- Sismo del 10-ago-2026: Decreto Legislativo 1261 de 2026, art. 1, adicionado por el 1348 (Caqueta y Santander) y con
-- Putumayo excluido por el art. 2 del 1348. Texto leido via Croma funcion-publica/norm id 280116 el 12-dic-2026.
-- El decreto no lista los 471 municipios (remite al Reporte Situacional 36 de la UNGRD): el ambito es departamental.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS emergencia_ambito
(
    ambito_id      LowCardinality(String),
    departamento   String,                              -- codigo DANE de 2 digitos
    incluido       UInt8,
    norma          String,
    version        UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (ambito_id, departamento);

INSERT INTO emergencia_ambito (ambito_id, departamento, incluido, norma, version)
SELECT 'sismo-2026-08-10', departamento, incluido, norma, 1
FROM values('departamento String, incluido UInt8, norma String',
    ('05', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('17', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('19', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('27', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('63', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('25', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('66', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('41', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('76', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('73', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('54', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('13', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('52', 1, 'Decreto Legislativo 1261 de 2026, art. 1'), ('70', 1, 'Decreto Legislativo 1261 de 2026, art. 1'),
    ('18', 1, 'Decreto Legislativo 1348 de 2026, art. 1 (adiciona al 1261)'), ('68', 1, 'Decreto Legislativo 1348 de 2026, art. 1 (adiciona al 1261)'),
    ('86', 0, 'Decreto Legislativo 1348 de 2026, art. 2 (excluye Putumayo)'))
WHERE (SELECT count() FROM emergencia_ambito WHERE ambito_id = 'sismo-2026-08-10') = 0;

-- -----------------------------------------------------------------------------
-- Parametros del historico (PARAMETROS §22). Mismo patron que la semilla de arriba: version 1, global '*', solo si
-- la clave no existe. Las claves de texto (fecha y patrones) no se editan desde /parametros.
-- -----------------------------------------------------------------------------
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('hist_crisis_desde', 0, '2026-08-10', 'fecha', '§20'),
    ('hist_crisis_ambito', 0, 'sismo-2026-08-10', '', '§20'),
    ('hist_crisis_patron', 0, '(?i)sismo|terremoto|tel[uú]ric|s[ií]smic|10 de agosto de 2026', 'regex', '§20'),
    ('hist_otra_emergencia_patron', 0, '(?i)lluvi|invern|inundaci|torrencial|desliza|remoci[oó]n en masa|hidrometeorol|creciente|incendio forestal|frente fr[ií]o|climatol[oó]gic', 'regex', '§20'),
    ('hist_valor_absurdo_cop', 500000000000, '', 'COP', '§20'),
    ('hist_ref_min_obs', 5, '', 'obs', '§20'),
    ('hist_ref_min_proveedores', 3, '', 'obs', '§20'),
    ('hist_croma_presupuesto', 20, '', 'creditos', '§20'),
    ('hist_linea_base_desde', 0, '2023-01-01', 'fecha', '§20'),
    ('hist_dl1420_desde', 0, '2026-09-17', 'fecha', '§20'),
    ('hist_sngrd_nits', 0, '^(900978341|860525148|900478966)$', 'regex', '§20'),
    ('hist_sngrd_entidad_patron', 0, 'gestion del riesgo|gestion de riesgos', 'regex', '§20'),
    ('hist_regimen_especial_modalidad', 0, '(?i)r[eé]gimen especial', 'regex', '§20'),
    ('hist_fondo_sismo_patron', 0, 'fondo milagro', 'regex', '§20'),
    ('hist_entidad_territorial_patron', 0, '^(alcaldia|municipio|gobernacion|departamento|distrito) |distrito especial', 'regex', '§20'),
    ('hist_regimen_esal_justificacion', 0, '(?i)decreto 092', 'regex', '§20'),
    ('hist_proceso_unidad_ajena', 0, '(?i)^(fomag|ppl|contrataci[oó]n foneca|contrataci[oó]n derivada oxi|gerencia de adquisiciones y contratos|fiduciaria la previsora s\\.a\\.)$', 'regex', '§20'),
    ('hist_proceso_transferencia_patron', 0, '(?i)transferencia de recursos|transferir (a t[ií]tulo gratuito|recursos|los recursos)|fngrd transferir|traslado de recursos', 'regex', '§20'),
    ('hist_proceso_convenio_patron', 0, '(?i)aunar esfuerzos|convenio interadministrativo', 'regex', '§20'),
    ('hist_proceso_no_contractual', 0, '(?i)solicitud de informaci|subasta de prueba', 'regex', '§20'),
    ('hist_proceso_estado_excluido', 0, '(?i)^(cancelado|borrador)$', 'regex', '§20'),
    ('hist_procesos_croma_presupuesto', 300, '', 'creditos', '§20'),
    ('pub_pn_documento_patron', 0, '^[0-9]{6,10}$', 'regex', '§18'),
    ('pub_pn_nit_empresa_patron', 0, '^[89][0-9]{8,9}$', 'regex', '§18'),
    ('pub_pn_nit_sociedad_patron', 0, '^([89][0-9]{9}|90[0-2][0-9]{6})$', 'regex', '§18'),
    ('pub_pn_razon_social_patron', 0, '(^| )(s a s|sas|s a|sa|ltda|limitada|sociedad|cia|compania|fundacion|corporacion|corp|asociacion|consorcio|union temporal|ut|e s p|esp|e s e|ese|e u|eu|cooperativa|coop|s en c|s c a|sca|inc|llc)( |$)', 'regex', '§18'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- Migracion (ADR 0016): hist_otra_emergencia_patron suma «frente frio» y «climatologico» (Decreto 464 de 2026: el FNGRD
-- transfiere para el Frente Frio, no para el sismo; HISTORICO §12). Una base sembrada antes tiene la version 1 sin esas
-- raices: se agrega la version 2 global. Idempotente: no inserta si ya hay una version con ese valor.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, 0, t, 'regex', 2, now64(3), 'sistema', motivo, 'PARAMETROS.md §20'
FROM values('clave String, t String, motivo String',
    ('hist_otra_emergencia_patron', '(?i)lluvi|invern|inundaci|torrencial|desliza|remoci[oó]n en masa|hidrometeorol|creciente|incendio forestal|frente fr[ií]o|climatol[oó]gic',
     'ADR 0016: el Frente Frio (Decreto 464 de 2026) es otra emergencia'))
WHERE (clave, t) NOT IN (SELECT clave, valor_txt FROM parametros WHERE emergencia_id = '*');

-- -----------------------------------------------------------------------------
-- pn_efectiva: persona natural efectiva (Ley 1581, ADR 0024, PARAMETROS §18). Unica definicion: la usan v_contratos_std
-- (contratos SECOP) y v_proveedores_publico (proveedores de la compuerta en vivo). pn = la fuente ya dice persona natural;
-- doc = documento; nombre = nombre o razon social, normalizado como clave_txt (sin tildes, minuscula, signos como espacio).
-- Los tres patrones (pub_pn_*) se pasan desde parametros_vigentes(emergencia_id = 'historico').
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pn_efectiva AS (pn, doc, nombre, p_doc, p_nit, p_razon) ->
    toUInt8(pn = 1 OR (match(doc, p_doc) AND NOT match(doc, p_nit)
                       AND NOT match(trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(nombre), '\\p{Mn}', '')), '[^a-z]+', ' ')), p_razon)));

-- -----------------------------------------------------------------------------
-- pn_entidad_motivo: la ingesta (db/ingesta_secop.sh) la usa ANTES de guardar el proveedor como PN-<hash> (ADR 0029, PARAMETROS §18).
-- SECOP llama persona natural a todo proveedor cuyo tipo de documento no es NIT, tambien a consorcios, uniones temporales,
-- sociedades que firman con otro tipo de documento y a la contraparte de un convenio del Decreto 092. Devuelve la senal que prueba
-- que es una entidad, o '' (queda persona natural). Una sola senal basta; en este orden:
--   GRUPO          SECOP marca es_grupo = Si (consorcio o union temporal: no es una persona).
--   RAZON_SOCIAL   el nombre trae una forma de sociedad o ESAL (pub_pn_razon_social_patron, la misma de pn_efectiva).
--   NIT_SOCIEDAD   el documento es un NIT de sociedad (pub_pn_nit_sociedad_patron): 10 digitos que empiezan por 8 o 9, o 9 digitos
--                  900-902. Un NIT de 9 digitos 800-899 o 903-999 puede ser la cedula mas el DV de una persona: no basta.
--   DECRETO_092    convenio del Decreto 092 (hist_regimen_esal_justificacion: contraparte ESAL) con un documento que no es cedula.
--                  Con cedula y nombre de persona sigue siendo persona natural: se oculta, y es una rareza que se ve aparte.
-- Los patrones se pasan desde parametros_vigentes(emergencia_id = 'historico'). nombre se normaliza como en pn_efectiva.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION pn_entidad_motivo AS (tipodoc, doc, nombre, grupo, tipo_contrato, justificacion, p_razon, p_nit_sociedad, p_esal) ->
    multiIf(grupo = 1, 'GRUPO',
            match(trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(nombre), '\\p{Mn}', '')), '[^a-z]+', ' ')), p_razon), 'RAZON_SOCIAL',
            match(replaceRegexpAll(doc, '[^0-9]', ''), p_nit_sociedad), 'NIT_SOCIEDAD',
            tipodoc NOT IN ('Cédula de Ciudadanía', 'Cédula de Extranjería') AND match(concat(tipo_contrato, ' ', justificacion), p_esal), 'DECRETO_092',
            '');

-- -----------------------------------------------------------------------------
-- v_contratos_std: contratos_observados estandarizado, sin tocar la tabla (reglas en docs/HISTORICO.md §2).
--   nit_entidad_std   NIT de 10 digitos cuyo ultimo digito es el digito de verificacion DIAN de los 9 primeros -> 9 digitos.
--   entidad_std       nombre mas frecuente del NIT estandarizado, sin signos sueltos al principio o al final.
--   departamento_std  codigo DANE por grafia (divipola_departamentos). Si SECOP dice No Definido se toma el departamento
--                     mas frecuente de la misma entidad (fuente ENTIDAD), si no el departamento que nombra la entidad
--                     (Gobernacion del Choco, fuente NOMBRE_ENTIDAD) y si no, queda vacio (SIN_DATO).
--   estado_std        estado en mayuscula inicial (terminado y Terminado son el mismo), grupo EN_CURSO, CERRADO, PREVIO, SUSPENDIDO.
--   fecha_ref         fecha de firma, o de inicio si la firma falta (fecha_ref_fuente lo dice).
--   plazo_dias        fin - (inicio o firma); NULL si el fin es anterior (marca FIN_ANTES_DE_INICIO).
--   calidad           marcas de calidad; apto_linea_base = valor > 0, < hist_valor_absurdo_cop y con fecha_ref.
--   crisis_estado     CONFIRMADO (objeto del sismo desde hist_crisis_desde) / CANDIDATO (desde esa fecha, departamento
--                     del ambito, objeto sin otra emergencia) / DESCARTADO (desde esa fecha pero otra emergencia o fuera
--                     del ambito, o regimen ORDINARIO sin mencion) / PRE_CRISIS / SIN_FECHA. crisis_motivo lo explica.
--   regimen           ESPECIAL_DESASTRE (Ley 1523 art. 66: modalidad hist_regimen_especial_modalidad, no es un convenio
--                     con ESAL -hist_regimen_esal_justificacion- y la entidad es del SNGRD -hist_sngrd_nits o
--                     hist_sngrd_entidad_patron- o una entidad
--                     territorial -hist_entidad_territorial_patron- del ambito que contrata desde hist_crisis_desde con
--                     un objeto del sismo) / URGENCIA_MANIFIESTA_DL1420 (urgencia desde hist_dl1420_desde en un
--                     departamento del ambito) / URGENCIA_MANIFIESTA_ORDINARIA / ESPECIAL_PROPIO (regimen especial que
--                     no es el art. 66: ESE, empresas de servicios publicos o de desarrollo, convenios con ESAL del
--                     Decreto 092 de 2017, el fondo del sismo -hist_fondo_sismo_patron, Fondo Milagro, derecho privado del
--                     DL 1379 de 2026, ADR 0018-; Ley 1150 arts. 13 y 14) / ORDINARIO. regimen_motivo lo explica (NORMATIVA §7.2,
--                     ADR 0016).
-- Sin JOIN: las tablas chicas (departamentos, ambito, UNSPSC, nombre y departamento por entidad) entran como Map
-- escalar calculado una vez por consulta (clickhouse-best-practices query-join-consider-alternatives).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_contratos_std AS
WITH
    (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '[^a-z]+', ' '))) AS clave_txt,
    (s -> arraySum(arrayMap((d, w) -> toUInt32(d) * w, arrayMap(ch -> toUInt32(ch), splitByString('', reverse(s))),
                            [3, 7, 13, 17, 19, 23, 29, 37, 41])) % 11) AS dv_resto,
    (s -> if(dv_resto(s) < 2, dv_resto(s), 11 - dv_resto(s))) AS dv,
    (n -> if(length(n) = 10 AND match(n, '^[89][0-9]{9}$') AND toUInt32(substring(n, 10, 1)) = dv(substring(n, 1, 9)),
             substring(n, 1, 9), n)) AS nit_std,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS p_desde,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_ambito') AS p_ambito,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_patron') AS p_patron,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_otra_emergencia_patron') AS p_otra,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_valor_absurdo_cop') AS p_absurdo,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_dl1420_desde') AS p_dl1420,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits') AS p_sngrd_nits,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_entidad_patron') AS p_sngrd_ent,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_especial_modalidad') AS p_especial,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron') AS p_fondo_sismo,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_entidad_territorial_patron') AS p_territorial,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion') AS p_esal,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_documento_patron') AS p_pn_doc,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_empresa_patron') AS p_pn_nit,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron') AS p_pn_razon,
    (SELECT CAST((groupArray(clave), groupArray(codigo)), 'Map(String, String)')
     FROM (SELECT codigo, arrayJoin(claves) AS clave FROM divipola_departamentos FINAL)) AS m_dep,
    (SELECT CAST((groupArray(codigo), groupArray(nombre)), 'Map(String, String)') FROM divipola_departamentos FINAL) AS m_dep_nombre,
    (SELECT arraySort(k -> -length(k), groupArray(clave))
     FROM (SELECT arrayJoin(claves) AS clave FROM divipola_departamentos FINAL) WHERE clave != 'valle') AS a_dep_claves,
    (SELECT groupArray(departamento) FROM emergencia_ambito FINAL WHERE ambito_id = p_ambito AND incluido = 1) AS a_ambito,
    (SELECT CAST((groupArray(segmento), groupArray(rubro)), 'Map(String, String)') FROM unspsc_rubro FINAL) AS m_rubro,
    (SELECT CAST((groupArray(k), groupArray(v)), 'Map(String, String)')
     FROM (SELECT k, argMax(nombre, n) AS v
           FROM (SELECT nit_std(nit_entidad) AS k, trimBoth(replaceRegexpAll(entidad, '^[^[:alnum:](]+|[^[:alnum:])]+$', '')) AS nombre, count() AS n
                 FROM contratos_observados FINAL GROUP BY k, nombre)
           GROUP BY k)) AS m_ent,
    (SELECT CAST((groupArray(k), groupArray(v)), 'Map(String, String)')
     FROM (SELECT k, argMax(d, n) AS v
           FROM (SELECT nit_std(nit_entidad) AS k, m_dep[clave_txt(departamento)] AS d, count() AS n
                 FROM contratos_observados FINAL WHERE d != '' GROUP BY k, d)
           GROUP BY k)) AS m_ent_dep
SELECT
    id_contrato, proceso_de_compra, nit_entidad, nit_std(nit_entidad) AS nit_entidad_std, entidad, m_ent[nit_entidad_std] AS entidad_std,
    departamento AS departamento_secop, m_dep[clave_txt(departamento)] AS dep_secop, m_ent_dep[nit_entidad_std] AS dep_entidad,
    m_dep[arrayFirst(k -> position(concat(' ', clave_txt(entidad), ' '), concat(' ', k, ' ')) > 0, a_dep_claves)] AS dep_nombre_entidad,
    multiIf(dep_secop != '', dep_secop, dep_entidad != '', dep_entidad, dep_nombre_entidad) AS departamento_std,
    m_dep_nombre[departamento_std] AS departamento_std_nombre,
    multiIf(dep_secop != '', 'SECOP', dep_entidad != '', 'ENTIDAD', dep_nombre_entidad != '', 'NOMBRE_ENTIDAD', 'SIN_DATO') AS departamento_fuente,
    ciudad, if(ciudad IN ('No Definido', 'No definido', ''), '', ciudad) AS ciudad_std,
    estado_contrato, concat(upper(substring(estado_contrato, 1, 1)), lower(substring(estado_contrato, 2))) AS estado_std,
    multiIf(lower(estado_contrato) IN ('en ejecución', 'modificado', 'cedido'), 'EN_CURSO',
            lower(estado_contrato) IN ('terminado', 'cerrado'), 'CERRADO',
            lower(estado_contrato) = 'suspendido', 'SUSPENDIDO', 'PREVIO') AS estado_grupo,
    tipo_de_contrato, modalidad, justificacion,
    unspsc, substring(unspsc, 1, 2) AS unspsc_segmento, substring(unspsc, 1, 4) AS unspsc_familia, substring(unspsc, 1, 6) AS unspsc_clase,
    if(m_rubro[unspsc_segmento] = '', 'OTRO', m_rubro[unspsc_segmento]) AS rubro_sugerido,
    objeto, fecha_firma, fecha_inicio, fecha_fin,
    coalesce(fecha_firma, fecha_inicio) AS fecha_ref,
    multiIf(fecha_firma IS NOT NULL, 'FIRMA', fecha_inicio IS NOT NULL, 'INICIO', 'SIN_FECHA') AS fecha_ref_fuente,
    dateDiff('day', coalesce(fecha_inicio, fecha_firma), fecha_fin) AS plazo_bruto,
    if(plazo_bruto >= 0, plazo_bruto, NULL) AS plazo_dias, dias_adicionados,
    persona_natural, tipo_doc_proveedor, es_grupo, proveedor_entidad_motivo, -- ADR 0029: que dijo SECOP y por que no es PN
    proveedor_id, nit_std(proveedor_id) AS proveedor_nit_std, -- sin DV: 37 proveedores aparecian con y sin el (ADR 0013)
    -- Persona natural efectiva (Ley 1581, ADR 0024): SECOP marca como juridica a quien firma con su cedula como NIT. Unica
    -- definicion; las vistas publicas ocultan NIT y nombre si es 1. persona_natural no cambia (lo usan las reglas).
    pn_efectiva(persona_natural, proveedor_id, proveedor, p_pn_doc, p_pn_nit, p_pn_razon) AS persona_natural_efectiva,
    proveedor, valor, valor_facturado, valor_pagado, valor_pendiente_ejecucion,
    orden_entidad, sector, origen_recursos, destino_gasto, es_pyme, url,
    arrayFilter(x -> x != '', [
        if(valor = 0, 'VALOR_CERO', ''),
        if(valor >= p_absurdo, 'VALOR_ABSURDO', ''),
        if(fecha_firma IS NULL, 'SIN_FECHA_FIRMA', ''),
        if(plazo_bruto < 0, 'FIN_ANTES_DE_INICIO', ''),
        if(dep_secop = '' AND departamento_std != '', 'DEPTO_RECUPERADO', ''),
        if(departamento_std = '', 'SIN_DEPTO', ''),
        if(nit_entidad_std != nit_entidad, 'NIT_CON_DV', ''),
        if(entidad_std != entidad, 'NOMBRE_ENTIDAD_VARIANTE', ''),
        if(unspsc = '', 'SIN_UNSPSC', '')]) AS calidad,
    valor > 0 AND valor < p_absurdo AND fecha_ref IS NOT NULL AS apto_linea_base,
    match(objeto, p_patron) AS objeto_crisis,
    match(objeto, p_otra) AS objeto_otra_emergencia,
    has(a_ambito, departamento_std) AS en_ambito,
    CAST(justificacion = 'Urgencia manifiesta', 'UInt8') AS es_urgencia,
    match(toString(nit_entidad_std), p_sngrd_nits) OR match(toString(clave_txt(entidad)), p_sngrd_ent) AS entidad_sngrd,
    toUInt8(ifNull(match(toString(clave_txt(entidad)), p_fondo_sismo), 0)) AS entidad_fondo_sismo,
    toUInt8(ifNull(match(toString(clave_txt(entidad)), p_territorial), 0)) AS entidad_territorial,
    toUInt8(CAST(justificacion, 'String') != 'Urgencia manifiesta' AND ifNull(match(CAST(modalidad, 'String'), p_especial), 0)) AS es_regimen_especial,
    toUInt8(ifNull(match(CAST(justificacion, 'String'), p_esal), 0)) AS es_convenio_esal,
    toUInt8(entidad_territorial AND objeto_crisis AND en_ambito AND ifNull(toDate(fecha_ref) >= toDate(p_desde), 0)) AS territorial_sismo,
    multiIf(es_regimen_especial AND NOT es_convenio_esal AND NOT entidad_fondo_sismo AND (entidad_sngrd OR territorial_sismo), 'ESPECIAL_DESASTRE',
            es_urgencia AND fecha_ref IS NOT NULL AND toDate(fecha_ref) >= toDate(p_dl1420) AND en_ambito, 'URGENCIA_MANIFIESTA_DL1420',
            es_urgencia, 'URGENCIA_MANIFIESTA_ORDINARIA',
            es_regimen_especial, 'ESPECIAL_PROPIO', 'ORDINARIO') AS regimen,
    multiIf(regimen = 'ESPECIAL_DESASTRE' AND entidad_sngrd,
                concat('Ley 1523 art. 66, derecho privado + Ley 1150 art. 13: entidad del SNGRD (', entidad_std, ') con modalidad «', modalidad, '»'),
            regimen = 'ESPECIAL_DESASTRE',
                concat('Ley 1523 art. 66 (presunto), derecho privado + Ley 1150 art. 13: entidad territorial del ambito (', entidad_std,
                       ') con modalidad «', modalidad, '» y objeto del sismo desde ', p_desde, '. El art. 66 solo cubre recursos de su fondo de gestion del riesgo (CCE C-1624 de 2026, regla A24)'),
            regimen = 'ESPECIAL_PROPIO',
                concat('regimen especial propio de la entidad, no el art. 66 de la Ley 1523 (Ley 1150 arts. 13 y 14',
                       multiIf(entidad_fondo_sismo, '; fondo del sismo con derecho privado del Decreto Legislativo 1379 de 2026, hist_fondo_sismo_patron',
                               es_convenio_esal, '; convenio con entidad sin animo de lucro, CP art. 355 y Decreto 092 de 2017', ''), '): modalidad «', modalidad, '»'),
            regimen = 'URGENCIA_MANIFIESTA_DL1420',
                concat('urgencia manifiesta comprobada por el Decreto Legislativo 1420 (desde ', p_dl1420, ', hist_dl1420_desde): ', departamento_std_nombre, ' esta en el ambito ', p_ambito),
            regimen = 'URGENCIA_MANIFIESTA_ORDINARIA',
                concat('urgencia manifiesta de la Ley 80 art. 42 con acto propio: ',
                       multiIf(fecha_ref IS NULL, 'sin fecha',
                               toDate(fecha_ref) < toDate(p_dl1420), concat('firmada antes de ', p_dl1420, ' (hist_dl1420_desde)'),
                               concat('departamento ', if(departamento_std = '', 'sin dato', departamento_std_nombre), ' fuera del ambito ', p_ambito))),
            entidad_sngrd, concat('entidad del SNGRD con modalidad «', modalidad, '»: Estatuto General de Contratacion'),
            concat('modalidad «', modalidad, '»: Estatuto General de Contratacion')) AS regimen_motivo,
    multiIf(fecha_ref IS NULL, 'SIN_FECHA',
            toDate(fecha_ref) < toDate(p_desde), 'PRE_CRISIS',
            objeto_crisis, 'CONFIRMADO',
            objeto_otra_emergencia, 'DESCARTADO',
            en_ambito AND regimen NOT IN ('ORDINARIO', 'ESPECIAL_PROPIO'), 'CANDIDATO', 'DESCARTADO') AS crisis_estado,
    crisis_estado IN ('CONFIRMADO', 'CANDIDATO') AS es_crisis,
    multiIf(fecha_ref IS NULL, 'sin fecha de firma ni de inicio: no se puede ubicar en el tiempo',
            toDate(fecha_ref) < toDate(p_desde), concat('firmado antes de ', p_desde, ' (hist_crisis_desde)'),
            objeto_crisis, concat('desde ', p_desde, ' y el objeto nombra el sismo (hist_crisis_patron)'),
            objeto_otra_emergencia, concat('desde ', p_desde, ' pero el objeto nombra otra emergencia (hist_otra_emergencia_patron)'),
            en_ambito AND regimen NOT IN ('ORDINARIO', 'ESPECIAL_PROPIO'), concat('desde ', p_desde, ', departamento ', departamento_std_nombre, ' del ambito ', p_ambito, ' (emergencia_ambito), objeto sin mencion del sismo'),
            en_ambito, concat('desde ', p_desde, ', regimen ', if(regimen = 'ORDINARIO', 'ordinario', 'especial propio de la entidad'), ' y objeto sin mencion del sismo'),
            concat('desde ', p_desde, ', departamento ', if(departamento_std = '', 'sin dato', departamento_std_nombre), ' fuera del ambito ', p_ambito, ' y sin mencion del sismo')) AS crisis_motivo,
    multiIf(es_crisis, 'CRISIS', crisis_estado = 'PRE_CRISIS', 'PRE_CRISIS', 'OTRO') AS periodo
FROM contratos_observados FINAL;

-- -----------------------------------------------------------------------------
-- v_linea_base_unspsc: distribucion del VALOR TOTAL por contrato (no precio unitario) de los contratos de urgencia
-- (es_urgencia; los del SNGRD por otro regimen quedan fuera) aptos para linea base (v_contratos_std.apto_linea_base), por periodo (PRE_CRISIS, CRISIS), nivel de categoria
-- (UNSPSC de 8 digitos, CLASE de 6, RUBRO sugerido, TIPO de contrato) y region (codigo DANE de departamento o NAL).
-- Contrato publico para las reglas de monto atipico (C4 y criterios de auditoria): p50/p90/p99, n y n de proveedores.
-- suficiente = n >= hist_ref_min_obs y proveedores >= hist_ref_min_proveedores (PARAMETROS §22). Solo lectura.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_linea_base_unspsc AS
WITH
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_ref_min_obs') AS p_min_obs,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_ref_min_proveedores') AS p_min_prov
SELECT
    periodo, nivel, codigo, region,
    count() AS n, uniqExact(proveedor_id) AS proveedores, uniqExact(nit_entidad_std) AS entidades,
    toInt64(quantileExact(0.10)(valor)) AS p10, toInt64(quantileExact(0.25)(valor)) AS p25, toInt64(quantileExact(0.50)(valor)) AS p50,
    toInt64(quantileExact(0.75)(valor)) AS p75, toInt64(quantileExact(0.90)(valor)) AS p90, toInt64(quantileExact(0.95)(valor)) AS p95,
    toInt64(quantileExact(0.99)(valor)) AS p99, max(valor) AS maximo, toInt64(avg(valor)) AS media,
    toInt64(quantileExactIf(0.5)(plazo_dias, plazo_dias IS NOT NULL)) AS plazo_p50_dias,
    n >= p_min_obs AND proveedores >= p_min_prov AS suficiente,
    min(toDate(fecha_ref)) AS desde, max(toDate(fecha_ref)) AS hasta
FROM
(
    SELECT periodo, valor, proveedor_id, nit_entidad_std, plazo_dias, fecha_ref,
           arrayJoin([('UNSPSC', unspsc), ('CLASE', unspsc_clase), ('RUBRO', rubro_sugerido), ('TIPO', tipo_de_contrato)]) AS k,
           arrayJoin(arrayDistinct(['NAL', if(departamento_std = '', 'NAL', departamento_std)])) AS region,
           k.1 AS nivel, k.2 AS codigo
    FROM v_contratos_std
    WHERE apto_linea_base AND es_urgencia AND periodo IN ('PRE_CRISIS', 'CRISIS')
)
GROUP BY periodo, nivel, codigo, region;

-- -----------------------------------------------------------------------------
-- tvec_ordenes: ordenes de compra de la Tienda Virtual del Estado Colombiano (datos abiertos rgxm-mmea, Colombia
-- Compra Eficiente). Es la unica fuente abierta con cantidad y valor POR LINEA (items_solicitud_inicial): de ahi sale
-- el precio unitario que el indice de contratos de SECOP no trae. El Decreto 1420 de 2026 habilita las compras en
-- grandes superficies (acuerdo GSF01 de la TVEC) para el sismo. Fuera del libro: solo alimenta precios_referencia.
-- ReplacingMergeTree(ingestado_ts) por orden: reingestar no duplica. Sin PII: no se guarda el solicitante.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tvec_ordenes
(
    orden_id             String,
    fecha                Date,
    anio                 UInt16,
    entidad              String,
    nit_entidad          String,
    departamento         LowCardinality(String),
    ciudad               LowCardinality(String),
    proveedor            String,
    nit_proveedor        String,
    estado               LowCardinality(String),
    agregacion           LowCardinality(String),
    items_inicial        String CODEC(ZSTD(3)),
    total                Int64,
    total_inicial        Int64,
    ingestado_ts         DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY orden_id;

-- -----------------------------------------------------------------------------
-- precio_item_regla: como se reconoce un item del catalogo (catalogo_items) en la descripcion de una linea de la TVEC.
-- filtro_fuente = palabras para filtrar en el servidor de datos abiertos; patron / excluir = expresiones RE2 sobre la
-- descripcion normalizada (minusculas, sin tildes); unidades = unidades de la linea aceptadas. Reglas explicables y
-- versionadas (ReplacingMergeTree): corregir una regla es una version nueva. docs/HISTORICO.md §3.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS precio_item_regla
(
    item_catalogo   LowCardinality(String),
    filtro_fuente   Array(String),
    patron          String,
    excluir         String DEFAULT '',
    unidades        Array(String),
    activo          UInt8 DEFAULT 1,
    version         UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY item_catalogo;

INSERT INTO precio_item_regla (item_catalogo, filtro_fuente, patron, excluir, unidades, version)
SELECT item_catalogo, filtro_fuente, patron, excluir, unidades, 1
FROM values('item_catalogo String, filtro_fuente Array(String), patron String, excluir String, unidades Array(String)',
    ('COLCHONETA', ['colchoneta'], '^colchoneta|colchoneta de campana', 'yoga|gimnasi|protector|forro|funda|combo|cambio|antireflujo|articulos deportivos', ['unidad']),
    ('COBIJA', ['cobija', 'frazada'], '^cobija|cobija termica|^frazada', 'isotermica|antifuego|imantad|bebe|cuna', ['unidad']),
    ('KIT_PAUX', ['botiqu'], 'botiquin|botiqu.{1,6}n tipo', 'silbato|insumos para botiquin|automotor|gabinete|pared|camilla|veterinari', ['unidad']),
    ('FILTRO_AGUA', ['purificador'], 'purificador de agua', 'grifo|repuesto|cartucho|membrana', ['unidad']),
    ('KIT_COCINA', ['ollas', 'bateria de cocina', 'bateria cocina', 'kit de cocina', 'kit cocina'], 'bateria (de )?cocina|juego de ollas|kit (de )?cocina', 'mueble|gabinete|mesa|poceta', ['unidad']),
    ('CARPA_4P', ['carpa'], 'carpa.*\\b(4|cuatro) personas', 'kiosco|kiosko|toldo|pabellon', ['unidad']),
    ('MERCADO', ['mercado', 'alimentari'], 'kit mercado|mercado familiar|ayuda alimentaria|kit alimentari', '', ['unidad']),
    ('BOLSA_AGUA', ['bolsa'], 'agua (potable )?(en )?bolsa|bolsa de agua potable', 'destilada|caliente|bulgara|empacadora|espalda', ['unidad', 'bolsa']),
    ('FLETE_10T', ['flete'], 'flete', '', ['viaje', 'servicio', 'unidad']))
WHERE item_catalogo NOT IN (SELECT item_catalogo FROM precio_item_regla);

-- -----------------------------------------------------------------------------
-- v_tvec_lineas: cada linea de items_inicial de una orden de la TVEC, partida y con su precio unitario.
-- Formato de la fuente por linea: «<cantidad>;<dec> <unidad> <acuerdo>-<descripcion> de <proveedor> para <total>;<dec> COP»,
-- lineas separadas por « COP; ». La fuente trunca a 10 lineas («N lineas mas»): esas no se leen. Precio unitario =
-- total de la linea / cantidad, tal como lo publica la orden (con IVA en grandes superficies; las ordenes de acuerdos con
-- linea de IVA aparte quedan sin IVA). item_catalogo sale de precio_item_regla (patron, excluir, unidad); sin regla = ''.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_tvec_lineas AS
WITH
    (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '\\s+', ' '))) AS norm,
    (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '[^a-z]+', ' '))) AS clave_txt,
    (SELECT CAST((groupArray(clave), groupArray(codigo)), 'Map(String, String)')
     FROM (SELECT codigo, arrayJoin(claves) AS clave FROM divipola_departamentos FINAL)) AS m_dep,
    (SELECT groupArray((item_catalogo, patron, excluir, unidades)) FROM precio_item_regla FINAL WHERE activo = 1 AND item_catalogo != 'TMP') AS reglas
SELECT
    o.orden_id AS orden_id, i AS linea, o.fecha AS fecha, o.anio AS anio, o.entidad AS entidad, o.nit_entidad AS nit_entidad,
    o.departamento AS departamento, if(m_dep[clave_txt(o.departamento)] = '', 'NAL', m_dep[clave_txt(o.departamento)]) AS region,
    o.ciudad AS ciudad, o.proveedor AS proveedor, o.nit_proveedor AS nit_proveedor, o.estado AS estado,
    upper(g[4]) AS acuerdo, norm(g[3]) AS unidad, norm(g[5]) AS descripcion,
    toFloat64(concat(replaceAll(g[1], '.', ''), '.', g[2])) AS cantidad,
    toFloat64(concat(replaceAll(g[6], '.', ''), '.', g[7])) AS total_linea,
    toInt64(round(total_linea / cantidad)) AS precio_unitario,
    arrayFirst(r -> match(descripcion, r.2) AND (r.3 = '' OR NOT match(descripcion, r.3)) AND has(r.4, unidad), reglas).1 AS item_catalogo
FROM tvec_ordenes AS o FINAL
ARRAY JOIN arrayEnumerate(splitByString(' COP; ', o.items_inicial)) AS i
WHERE length(extractGroups(replaceRegexpOne(splitByString(' COP; ', o.items_inicial)[i], ' COP$', ''),
          '^([0-9.]+);([0-9]+) (.*?) ([A-Za-z]{2,4}[0-9]{2})\\s*-*\\s*(.*) para ([0-9.]+);([0-9]+)$') AS g) = 7
  AND cantidad > 0 AND total_linea > 0;

-- -----------------------------------------------------------------------------
-- v_precio_referencia_item: precio UNITARIO por item del catalogo, region (DANE o NAL) y periodo (PRE_CRISIS antes de
-- hist_crisis_desde, CRISIS desde esa fecha), sobre las lineas de la TVEC reconocidas por precio_item_regla.
-- Percentiles, MAD, proveedores distintos, participacion del proveedor mas frecuente y razon mediana / precio techo del
-- catalogo. suficiente = n >= hist_ref_min_obs y proveedores >= hist_ref_min_proveedores (PARAMETROS §22).
-- Contrato publico para la regla de sobreprecio (junto con precios_referencia, que guarda cada observacion).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_precio_referencia_item AS
WITH
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS p_desde,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_ref_min_obs') AS p_min_obs,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_ref_min_proveedores') AS p_min_prov,
    (SELECT CAST((groupArray(codigo), groupArray(ifNull(precio_techo, 0))), 'Map(String, Int64)') FROM catalogo_items FINAL) AS m_techo
SELECT
    item_catalogo, periodo, region,
    count() AS n, uniqExact(nit_proveedor) AS proveedores, uniqExact(nit_entidad) AS entidades,
    round(max(n_prov) / n, 2) AS participacion_max_proveedor,
    toInt64(quantileExact(0.10)(precio_unitario)) AS p10, toInt64(quantileExact(0.25)(precio_unitario)) AS p25,
    toInt64(quantileExact(0.50)(precio_unitario)) AS p50, toInt64(quantileExact(0.75)(precio_unitario)) AS p75,
    toInt64(quantileExact(0.90)(precio_unitario)) AS p90,
    toInt64(quantileExact(0.5)(abs(precio_unitario - p50_item))) AS mad,
    round(p90 / p50, 2) AS razon_p90_p50,
    m_techo[item_catalogo] AS precio_techo,
    if(precio_techo > 0, round(p50 / precio_techo, 2), NULL) AS razon_p50_techo,
    n >= p_min_obs AND proveedores >= p_min_prov AS suficiente,
    min(fecha) AS desde, max(fecha) AS hasta
FROM
(
    SELECT l.item_catalogo AS item_catalogo, l.precio_unitario AS precio_unitario, l.nit_proveedor AS nit_proveedor,
           l.nit_entidad AS nit_entidad, l.fecha AS fecha,
           if(l.fecha < toDate(p_desde), 'PRE_CRISIS', 'CRISIS') AS periodo,
           arrayJoin(arrayDistinct(['NAL', l.region])) AS region,
           count() OVER (PARTITION BY l.item_catalogo, periodo, region, l.nit_proveedor) AS n_prov,
           quantileExact(0.5)(l.precio_unitario) OVER (PARTITION BY l.item_catalogo, periodo, region) AS p50_item
    FROM v_tvec_lineas AS l
    WHERE l.item_catalogo != ''
)
GROUP BY item_catalogo, periodo, region;

-- Migracion (ADR 0009): C2 y C4 calibrados con el historico pre-crisis (docs/HISTORICO.md §7). Una base sembrada antes
-- tiene la version 1 en 0.30 y 5; la semilla de arriba no la toca: se agrega la version 2 global. Idempotente.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, v, '', unidad, 2, now64(3), 'sistema', motivo, 'PARAMETROS.md §14'
FROM values('clave String, v Decimal(18, 6), unidad String, motivo String',
    ('oc_concentracion', 0.70, 'ratio', 'ADR 0009: con 0.30 alertaba el 76,6 por ciento de las entidades-ano pre-crisis'),
    ('oc_monto_multiplo', 15, 'veces', 'ADR 0009: con 5 alertaba el 12,9 por ciento de los contratos pre-crisis'))
WHERE (clave, v) NOT IN (SELECT clave, valor_num FROM parametros WHERE emergencia_id = '*');

-- =============================================================================
-- Auditoria historica de la crisis (docs/AUDITORIA_CRISIS.md, PARAMETROS §21, ADR 0010). Solo agrega objetos al final.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- contratos_modificaciones  (OBSERVACION EXTERNA, como contratos_observados)
-- Adiciones, prorrogas y otras modificaciones de contratos de SECOP II leidas con Croma
-- (secop/modifications-search, 1 credito por pagina de 100). Fuera del libro: no mueve cupo.
-- ReplacingMergeTree(ingestado_ts): releer la misma modificacion no duplica (insert-mutation-avoid-update).
-- Una fila con id_modificacion = '' y tipo 'SIN_MODIFICACIONES' marca un contrato consultado uno a uno que no
-- tiene modificaciones: asi la regla A1 distingue "cumple" de "no evaluado".
-- Adicion estimada = max(valor reportado, valor publicado) - min(valor reportado): cota inferior.
-- ORDER BY (id_contrato, id_modificacion): la regla agrega por contrato (schema-pk-filter-on-orderby).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contratos_modificaciones
(
    id_contrato      String,                            -- CO1.PCCNTR..., sin el prefijo secop_ii:
    id_modificacion  String,                            -- CO1.CTRMOD..., '' = consultado sin modificaciones
    tipo             String DEFAULT '',                 -- texto de SECOP (kind)
    descripcion      String DEFAULT '',                 -- objeto del contrato segun SECOP
    valor_reportado  Int64 DEFAULT 0,                   -- added_value de Croma: en SECOP II es el VALOR DEL CONTRATO tras la
                                                        -- modificacion, no el delta (verificado: coincide con el valor publicado)
    dias_agregados   Int32 DEFAULT 0,
    fecha_registro   Nullable(Date),
    consulta         String DEFAULT '',                 -- busqueda de Croma que la trajo (request_hash en croma_cache)
    fuente           LowCardinality(String) DEFAULT 'CROMA_SECOP_MODIFICACIONES',
    ingestado_ts     DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY (id_contrato, id_modificacion);

-- -----------------------------------------------------------------------------
-- ciiu_rubro: division CIIU Rev. 4 A.C. (2 digitos) a rubros de respuesta compatibles, para la senal S2
-- (PARAMETROS §5) en la auditoria de proveedores. Una division puede servir a varios rubros (comercio, asistencia social).
-- Mapa de DISENO, corregible sin UPDATE: ReplacingMergeTree(version).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ciiu_rubro
(
    division   String,
    rubro      LowCardinality(String),
    nombre     String,
    version    UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (division, rubro);

INSERT INTO ciiu_rubro (division, rubro, nombre, version)
SELECT division, rubro, nombre, 1
FROM values('division String, rubro String, nombre String',
    ('10', 'ALI', 'Elaboracion de productos alimenticios'), ('11', 'ALI', 'Elaboracion de bebidas'), ('56', 'ALI', 'Expendio de comidas'),
    ('36', 'AGUA', 'Captacion y suministro de agua'), ('37', 'AGUA', 'Evacuacion de aguas residuales'), ('38', 'AGUA', 'Recoleccion de desechos'), ('39', 'AGUA', 'Saneamiento ambiental'),
    ('41', 'ALB', 'Construccion de edificios'), ('42', 'ALB', 'Obras de ingenieria civil'), ('43', 'ALB', 'Actividades especializadas de construccion'),
    ('71', 'ALB', 'Arquitectura e ingenieria'), ('13', 'ALB', 'Productos textiles'), ('31', 'ALB', 'Muebles y colchones'), ('22', 'ALB', 'Productos de caucho y plastico'),
    ('42', 'AGUA', 'Obras de ingenieria civil (acueducto)'), ('43', 'AGUA', 'Actividades especializadas de construccion (redes)'),
    ('21', 'SAL', 'Productos farmaceuticos'), ('32', 'SAL', 'Otras industrias (instrumentos medicos)'), ('86', 'SAL', 'Atencion de la salud humana'), ('87', 'SAL', 'Atencion residencial medicalizada'),
    ('19', 'LOG', 'Combustibles'), ('49', 'LOG', 'Transporte terrestre'), ('50', 'LOG', 'Transporte acuatico'), ('51', 'LOG', 'Transporte aereo'), ('52', 'LOG', 'Almacenamiento'), ('77', 'LOG', 'Alquiler de maquinaria y vehiculos'),
    ('46', 'AGUA', 'Comercio al por mayor'), ('46', 'ALB', 'Comercio al por mayor'), ('46', 'SAL', 'Comercio al por mayor'), ('46', 'ALI', 'Comercio al por mayor'), ('46', 'LOG', 'Comercio al por mayor'),
    ('47', 'AGUA', 'Comercio al por menor'), ('47', 'ALB', 'Comercio al por menor'), ('47', 'SAL', 'Comercio al por menor'), ('47', 'ALI', 'Comercio al por menor'), ('47', 'LOG', 'Comercio al por menor'),
    ('88', 'AGUA', 'Asistencia social sin alojamiento'), ('88', 'ALB', 'Asistencia social sin alojamiento'), ('88', 'SAL', 'Asistencia social sin alojamiento'), ('88', 'ALI', 'Asistencia social sin alojamiento'), ('88', 'LOG', 'Asistencia social sin alojamiento'),
    ('94', 'AGUA', 'Asociaciones (socorro)'), ('94', 'ALB', 'Asociaciones (socorro)'), ('94', 'SAL', 'Asociaciones (socorro)'), ('94', 'ALI', 'Asociaciones (socorro)'), ('94', 'LOG', 'Asociaciones (socorro)'))
WHERE (division, rubro) NOT IN (SELECT division, rubro FROM ciiu_rubro);


-- -----------------------------------------------------------------------------
-- auditoria_corridas + hallazgos_contrato  (ADR 0010, PARAMETROS §21)
-- Una corrida de db/auditoria/correr.sh evalua TODOS los contratos de contratos_observados contra las reglas A1-A26
-- y deja una fila por contrato x regla incumplida. Append-only como el libro: cada corrida agrega filas con su
-- corrida_id y nunca hace UPDATE/DELETE (insert-mutation-avoid-update). La version de los parametros usados queda en
-- cada fila (version_parametros = hash de las claves aud_*, oc_* y hist_* vigentes) para reproducir el puntaje.
-- MergeTree plano. hallazgos_contrato ORDER BY (corrida_id, id_contrato, regla): la vista lee una corrida y agrega
-- por contrato, lectura de rango contigua (schema-pk-filter-on-orderby). severidad es Enum8 (schema-types-enum).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS auditoria_corridas
(
    corrida_id          String,
    ts                  DateTime64(3, 'UTC'),
    contratos           UInt32,                         -- contratos evaluados (todo contratos_observados)
    hallazgos           UInt32,
    version_parametros  String,
    usuario             String DEFAULT 'auditoria'
)
ENGINE = MergeTree
ORDER BY (ts, corrida_id);

CREATE TABLE IF NOT EXISTS hallazgos_contrato
(
    corrida_id          String,
    ts                  DateTime64(3, 'UTC'),
    id_contrato         String,
    regla               LowCardinality(String),         -- A1..A26 (PARAMETROS §21)
    tipo_regla          LowCardinality(String),         -- PROCEDIMIENTO_LEY80, PRINCIPIO, CONTRATISTA, CALIDAD_DATO
    aplicacion          LowCardinality(String),         -- APLICA (incumplimiento) o CONDICIONADA (indicador)
    regimen             LowCardinality(String),         -- v_contratos_std.regimen: ESPECIAL_DESASTRE, URGENCIA_MANIFIESTA_DL1420, URGENCIA_MANIFIESTA_ORDINARIA, ORDINARIO
    condicion           String,                         -- texto legible de lo que no se cumplio, con el numero
    valor_observado     Decimal(18, 4),
    umbral              Decimal(18, 4),
    unidad              LowCardinality(String),
    severidad           Enum8('BAJA' = 1, 'MEDIA' = 2, 'ALTA' = 3, 'CRITICA' = 4),
    puntos              UInt8,                          -- los que suman al score: 0 si la regla no aplica al regimen
    puntos_ordinario    UInt8,                          -- los que sumaria en regimen ordinario (analisis ingenuo)
    fuente              LowCardinality(String),         -- SECOP_DATOS_ABIERTOS o CROMA:<herramienta>
    url                 String DEFAULT '',
    version_parametros  String
)
ENGINE = MergeTree
ORDER BY (corrida_id, id_contrato, regla);

-- Semilla de PARAMETROS §21 (criterios de auditoria): mismas reglas que la semilla principal (version 1, global '*').
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_vigencia_desastre_meses', 12, '', 'meses', '§21'),
    ('aud_prorroga_desastre_meses', 12, '', 'meses', '§21'),
    ('aud_plazo_max_dias', 180, '', 'dias', '§21'),
    ('aud_adicion_max', 0.50, '', 'ratio', '§21'),
    ('aud_monto_percentil', 0.95, '', 'ratio', '§21'),
    ('aud_matricula_min_dias', 90, '', 'dias', '§21'),
    ('aud_capacidad_multiplo', 10, '', 'veces', '§21'),
    ('aud_capacidad_multiplo_grave', 50, '', 'veces', '§21'),
    ('aud_experiencia_multiplo', 10, '', 'veces', '§21'),
    ('aud_experiencia_min_anios', 1, '', 'anios', '§21'),
    ('aud_nomina_salto_min', 10, '', 'veces', '§21'),
    ('aud_nomina_min_contratos_mes', 20, '', 'contratos', '§21'),
    ('aud_nomina_base_meses', 12, '', 'meses', '§21'),
    ('aud_smmlv_cop', 1750905, '', 'COP', '§21'),
    ('aud_menor_cuantia_max_smmlv', 1000, '', 'SMMLV', '§21'),
    ('aud_score_tope', 100, '', 'puntos', '§21'),
    ('aud_nivel_critico_min', 60, '', 'puntos', '§21'),
    ('aud_nivel_alto_min', 40, '', 'puntos', '§21'),
    ('aud_nivel_medio_min', 20, '', 'puntos', '§21'),
    ('aud_inicio_crisis', 0, '2026-08-10', 'fecha', '§21'),
    ('aud_fecha_decreto_desastre', 0, '2026-08-11', 'fecha', '§21'),
    ('aud_objeto_palabras_emergencia', 0, 'sism,sísm,terremot,emergencia,calamidad,desastre,urgencia,damnificad,afectad,albergue,humanitari,mitiga,riesgo', '', '§21'),
    ('aud_objeto_palabras_sismo', 0, 'sism,sísm,terremot,10 de agosto', '', '§21'),
    ('aud_nombre_A1', 0, 'Adición mayor al 50 %', '', '§21'),
    ('aud_base_legal_A1', 0, 'Ley 80 art. 40 par.; el DL 1420 de 2026 lo exceptúa con conexidad', '', '§21'),
    ('aud_tipo_A1', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A1', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A1', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A1', 20, '', 'puntos', '§21'),
    ('aud_nombre_A2', 0, 'Facturado o pagado sobre el valor', '', '§21'),
    ('aud_base_legal_A2', 0, 'Ley 80 art. 23 (economía); invariantes de §2 vistas desde fuera', '', '§21'),
    ('aud_tipo_A2', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A2', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A2', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A2', 10, '', 'puntos', '§21'),
    ('aud_nombre_A3', 0, 'Plazo de urgencia mayor a seis meses', '', '§21'),
    ('aud_base_legal_A3', 0, 'Ley 80 art. 42 (solo lo necesario para conjurar la crisis) [DISEÑO]', '', '§21'),
    ('aud_tipo_A3', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A3', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A3', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A3', 5, '', 'puntos', '§21'),
    ('aud_nombre_A4', 0, 'Termina después de la vigencia del desastre', '', '§21'),
    ('aud_base_legal_A4', 0, 'Ley 1523 art. 64 par.', '', '§21'),
    ('aud_tipo_A4', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A4', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A4', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A4', 15, '', 'puntos', '§21'),
    ('aud_nombre_A5', 0, 'Objeto fuera de los rubros de respuesta', '', '§21'),
    ('aud_base_legal_A5', 0, 'Ley 80 art. 42 [DISEÑO]', '', '§21'),
    ('aud_tipo_A5', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A5', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A5', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A5', 0, '', 'puntos', '§21'),
    ('aud_nombre_A6', 0, 'Objeto sin mención de la emergencia', '', '§21'),
    ('aud_base_legal_A6', 0, 'Ley 80 art. 42 [DISEÑO]', '', '§21'),
    ('aud_tipo_A6', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A6', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A6', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A6', 5, '', 'puntos', '§21'),
    ('aud_nombre_A7', 0, 'Fraccionamiento', '', '§21'),
    ('aud_base_legal_A7', 0, 'Ley 1150 art. 2 [DISEÑO]', '', '§21'),
    ('aud_tipo_A7', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A7', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A7', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A7', 5, '', 'puntos', '§21'),
    ('aud_nombre_A8', 0, 'Concentración en un proveedor', '', '§21'),
    ('aud_base_legal_A8', 0, '[DISEÑO], banderas rojas OCP', '', '§21'),
    ('aud_tipo_A8', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A8', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A8', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A8', 5, '', 'puntos', '§21'),
    ('aud_nombre_A9', 0, 'Monto muy atípico para su UNSPSC', '', '§21'),
    ('aud_base_legal_A9', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A9', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A9', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A9', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A9', 10, '', 'puntos', '§21'),
    ('aud_nombre_A10', 0, 'Monto alto para su UNSPSC', '', '§21'),
    ('aud_base_legal_A10', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A10', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A10', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A10', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A10', 5, '', 'puntos', '§21'),
    ('aud_nombre_A11', 0, 'Sanción o inhabilidad en firme', '', '§21'),
    ('aud_base_legal_A11', 0, 'Ley 80 art. 8; Ley 1474 de 2011', '', '§21'),
    ('aud_tipo_A11', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A11', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A11', 0, 'CRITICA', '', '§21'),
    ('aud_puntos_A11', 60, '', 'puntos', '§21'),
    ('aud_nombre_A12', 0, 'Matrícula mercantil reciente', '', '§21'),
    ('aud_base_legal_A12', 0, 'el DL 1420 admite proveedores nuevos', '', '§21'),
    ('aud_tipo_A12', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A12', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A12', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A12', 10, '', 'puntos', '§21'),
    ('aud_nombre_A13', 0, 'Fecha o valor faltante', '', '§21'),
    ('aud_base_legal_A13', 0, 'Ley 1712 de 2014; Decreto 1082 (publicación)', '', '§21'),
    ('aud_tipo_A13', 0, 'CALIDAD_DATO', '', '§21'),
    ('aud_aplicacion_A13', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A13', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A13', 5, '', 'puntos', '§21'),
    ('aud_nombre_A14', 0, 'Precio unitario sobre la referencia', '', '§21'),
    ('aud_base_legal_A14', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A14', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A14', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A14', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A14', 0, '', 'puntos', '§21'),
    ('aud_nombre_A15', 0, 'Contrato desproporcionado a su experiencia', '', '§21'),
    ('aud_base_legal_A15', 0, 'Ley 80 art. 23 (responsabilidad); Ley 1150 art. 5 (experiencia)', '', '§21'),
    ('aud_tipo_A15', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A15', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A15', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A15', 15, '', 'puntos', '§21'),
    ('aud_nombre_A16', 0, 'Representante legal compartido', '', '§21'),
    ('aud_base_legal_A16', 0, 'Ley 80 art. 8; Ley 1340 de 2009 (colusión)', '', '§21'),
    ('aud_tipo_A16', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A16', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A16', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A16', 10, '', 'puntos', '§21'),
    ('aud_nombre_A17', 0, 'Contrato desproporcionado a su patrimonio', '', '§21'),
    ('aud_base_legal_A17', 0, 'Ley 1150 art. 5 (capacidad financiera)', '', '§21'),
    ('aud_tipo_A17', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A17', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A17', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A17', 20, '', 'puntos', '§21'),
    ('aud_nombre_A18', 0, 'Contratación directa sobre la menor cuantía', '', '§21'),
    ('aud_base_legal_A18', 0, 'Ley 1150 art. 2 (solo suma en régimen ordinario)', '', '§21'),
    ('aud_tipo_A18', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A18', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A18', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A18', 10, '', 'puntos', '§21'),
    ('aud_nombre_A19', 0, 'Conexidad con el sismo no documentada en el objeto', '', '§21'),
    ('aud_base_legal_A19', 0, 'DL 1420 de 2026 (conexidad directa con el sismo)', '', '§21'),
    ('aud_tipo_A19', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A19', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A19', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A19', 5, '', 'puntos', '§21'),
    ('aud_nombre_A20', 0, 'Investigación abierta', '', '§21'),
    ('aud_base_legal_A20', 0, 'CP art. 29 (presunción de inocencia): solo informa', '', '§21'),
    ('aud_tipo_A20', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A20', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A20', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A20', 0, '', 'puntos', '§21'),
    ('aud_nombre_A21', 0, 'Matrícula no renovada', '', '§21'),
    ('aud_base_legal_A21', 0, 'Código de Comercio arts. 19 y 33', '', '§21'),
    ('aud_tipo_A21', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A21', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A21', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A21', 30, '', 'puntos', '§21'),
    ('aud_nombre_A22', 0, 'Poco historial en SECOP', '', '§21'),
    ('aud_base_legal_A22', 0, 'el DL 1420 admite proveedores nuevos', '', '§21'),
    ('aud_tipo_A22', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A22', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A22', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A22', 5, '', 'puntos', '§21'),
    ('aud_nombre_A23', 0, 'Proceso sin contrato publicado', '', '§21'),
    ('aud_base_legal_A23', 0, 'Ley 1150 art. 13 inc. 2; Decreto 1082, art. 2.2.1.1.1.7.1 (publicidad)', '', '§21'),
    ('aud_tipo_A23', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A23', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A23', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A23', 0, '', 'puntos', '§21'),
    ('aud_nombre_A24', 0, 'Artículo 66 sin recursos del FNGRD', '', '§21'),
    ('aud_base_legal_A24', 0, 'Ley 1523 art. 66', '', '§21'),
    ('aud_tipo_A24', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A24', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A24', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A24', 0, '', 'puntos', '§21'),
    ('aud_nombre_A25', 0, 'Adición sin justificación publicada', '', '§21'),
    ('aud_base_legal_A25', 0, 'DL 1420 de 2026', '', '§21'),
    ('aud_tipo_A25', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A25', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A25', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A25', 0, '', 'puntos', '§21'),
    ('aud_nombre_A26', 0, 'Sin envío a la Contraloría', '', '§21'),
    ('aud_base_legal_A26', 0, 'Ley 80 art. 43', '', '§21'),
    ('aud_tipo_A26', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A26', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A26', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A26', 0, '', 'puntos', '§21'),
    ('aud_nombre_A27', 0, 'Contrato muy desproporcionado a su patrimonio', '', '§21'),
    ('aud_base_legal_A27', 0, 'Ley 1150 art. 5 (capacidad financiera)', '', '§21'),
    ('aud_tipo_A27', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A27', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A27', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A27', 40, '', 'puntos', '§21'),
    ('aud_nombre_A28', 0, 'Proceso de insolvencia activo', '', '§21'),
    ('aud_base_legal_A28', 0, 'Ley 1116 de 2006', '', '§21'),
    ('aud_tipo_A28', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A28', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A28', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A28', 5, '', 'puntos', '§21'),
    ('aud_nombre_A29', 0, 'Entidad con procesos sin contrato publicado', '', '§21'),
    ('aud_base_legal_A29', 0, 'Ley 1150 art. 13 inc. 2, mod. Ley 2195 art. 53 (publicidad)', '', '§21'),
    ('aud_tipo_A29', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A29', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A29', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A29', 0, '', 'puntos', '§21'),
    ('aud_nombre_A30', 0, 'Urgencia usada para nómina de servicios', '', '§21'),
    ('aud_base_legal_A30', 0, 'Ley 80 art. 42 (la urgencia es para conjurar la crisis)', '', '§21'),
    ('aud_tipo_A30', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A30', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A30', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A30', 0, '', 'puntos', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- Recalibracion append-only (patron ADR 0008/0009; ADR 0013): en una base ya sembrada, cada clave de §21 cuyo valor
-- vigente global difiere del md recibe una version nueva. En una base nueva no inserta nada (la semilla ya trae el md).
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', d.clave, d.valor_num, d.valor_txt, cur.unidad, cur.ver + 1, now64(3), 'sistema',
       'ADR 0013: recalibracion de PARAMETROS §21 (version nueva, append-only)', 'PARAMETROS.md §21'
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_vigencia_desastre_meses', 12, '', 'meses', '§21'),
    ('aud_prorroga_desastre_meses', 12, '', 'meses', '§21'),
    ('aud_plazo_max_dias', 180, '', 'dias', '§21'),
    ('aud_adicion_max', 0.50, '', 'ratio', '§21'),
    ('aud_monto_percentil', 0.95, '', 'ratio', '§21'),
    ('aud_matricula_min_dias', 90, '', 'dias', '§21'),
    ('aud_capacidad_multiplo', 10, '', 'veces', '§21'),
    ('aud_capacidad_multiplo_grave', 50, '', 'veces', '§21'),
    ('aud_experiencia_multiplo', 10, '', 'veces', '§21'),
    ('aud_experiencia_min_anios', 1, '', 'anios', '§21'),
    ('aud_nomina_salto_min', 10, '', 'veces', '§21'),
    ('aud_nomina_min_contratos_mes', 20, '', 'contratos', '§21'),
    ('aud_nomina_base_meses', 12, '', 'meses', '§21'),
    ('aud_smmlv_cop', 1750905, '', 'COP', '§21'),
    ('aud_menor_cuantia_max_smmlv', 1000, '', 'SMMLV', '§21'),
    ('aud_score_tope', 100, '', 'puntos', '§21'),
    ('aud_nivel_critico_min', 60, '', 'puntos', '§21'),
    ('aud_nivel_alto_min', 40, '', 'puntos', '§21'),
    ('aud_nivel_medio_min', 20, '', 'puntos', '§21'),
    ('aud_inicio_crisis', 0, '2026-08-10', 'fecha', '§21'),
    ('aud_fecha_decreto_desastre', 0, '2026-08-11', 'fecha', '§21'),
    ('aud_objeto_palabras_emergencia', 0, 'sism,sísm,terremot,emergencia,calamidad,desastre,urgencia,damnificad,afectad,albergue,humanitari,mitiga,riesgo', '', '§21'),
    ('aud_objeto_palabras_sismo', 0, 'sism,sísm,terremot,10 de agosto', '', '§21'),
    ('aud_nombre_A1', 0, 'Adición mayor al 50 %', '', '§21'),
    ('aud_base_legal_A1', 0, 'Ley 80 art. 40 par.; el DL 1420 de 2026 lo exceptúa con conexidad', '', '§21'),
    ('aud_tipo_A1', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A1', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A1', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A1', 20, '', 'puntos', '§21'),
    ('aud_nombre_A2', 0, 'Facturado o pagado sobre el valor', '', '§21'),
    ('aud_base_legal_A2', 0, 'Ley 80 art. 23 (economía); invariantes de §2 vistas desde fuera', '', '§21'),
    ('aud_tipo_A2', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A2', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A2', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A2', 10, '', 'puntos', '§21'),
    ('aud_nombre_A3', 0, 'Plazo de urgencia mayor a seis meses', '', '§21'),
    ('aud_base_legal_A3', 0, 'Ley 80 art. 42 (solo lo necesario para conjurar la crisis) [DISEÑO]', '', '§21'),
    ('aud_tipo_A3', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A3', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A3', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A3', 5, '', 'puntos', '§21'),
    ('aud_nombre_A4', 0, 'Termina después de la vigencia del desastre', '', '§21'),
    ('aud_base_legal_A4', 0, 'Ley 1523 art. 64 par.', '', '§21'),
    ('aud_tipo_A4', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A4', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A4', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A4', 15, '', 'puntos', '§21'),
    ('aud_nombre_A5', 0, 'Objeto fuera de los rubros de respuesta', '', '§21'),
    ('aud_base_legal_A5', 0, 'Ley 80 art. 42 [DISEÑO]', '', '§21'),
    ('aud_tipo_A5', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A5', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A5', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A5', 0, '', 'puntos', '§21'),
    ('aud_nombre_A6', 0, 'Objeto sin mención de la emergencia', '', '§21'),
    ('aud_base_legal_A6', 0, 'Ley 80 art. 42 [DISEÑO]', '', '§21'),
    ('aud_tipo_A6', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A6', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A6', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A6', 5, '', 'puntos', '§21'),
    ('aud_nombre_A7', 0, 'Fraccionamiento', '', '§21'),
    ('aud_base_legal_A7', 0, 'Ley 1150 art. 2 [DISEÑO]', '', '§21'),
    ('aud_tipo_A7', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A7', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A7', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A7', 5, '', 'puntos', '§21'),
    ('aud_nombre_A8', 0, 'Concentración en un proveedor', '', '§21'),
    ('aud_base_legal_A8', 0, '[DISEÑO], banderas rojas OCP', '', '§21'),
    ('aud_tipo_A8', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A8', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A8', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A8', 5, '', 'puntos', '§21'),
    ('aud_nombre_A9', 0, 'Monto muy atípico para su UNSPSC', '', '§21'),
    ('aud_base_legal_A9', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A9', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A9', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A9', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A9', 10, '', 'puntos', '§21'),
    ('aud_nombre_A10', 0, 'Monto alto para su UNSPSC', '', '§21'),
    ('aud_base_legal_A10', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A10', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A10', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A10', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A10', 5, '', 'puntos', '§21'),
    ('aud_nombre_A11', 0, 'Sanción o inhabilidad en firme', '', '§21'),
    ('aud_base_legal_A11', 0, 'Ley 80 art. 8; Ley 1474 de 2011', '', '§21'),
    ('aud_tipo_A11', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A11', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A11', 0, 'CRITICA', '', '§21'),
    ('aud_puntos_A11', 60, '', 'puntos', '§21'),
    ('aud_nombre_A12', 0, 'Matrícula mercantil reciente', '', '§21'),
    ('aud_base_legal_A12', 0, 'el DL 1420 admite proveedores nuevos', '', '§21'),
    ('aud_tipo_A12', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A12', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A12', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A12', 10, '', 'puntos', '§21'),
    ('aud_nombre_A13', 0, 'Fecha o valor faltante', '', '§21'),
    ('aud_base_legal_A13', 0, 'Ley 1712 de 2014; Decreto 1082 (publicación)', '', '§21'),
    ('aud_tipo_A13', 0, 'CALIDAD_DATO', '', '§21'),
    ('aud_aplicacion_A13', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A13', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A13', 5, '', 'puntos', '§21'),
    ('aud_nombre_A14', 0, 'Precio unitario sobre la referencia', '', '§21'),
    ('aud_base_legal_A14', 0, 'Ley 80 art. 23 (economía)', '', '§21'),
    ('aud_tipo_A14', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A14', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A14', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A14', 0, '', 'puntos', '§21'),
    ('aud_nombre_A15', 0, 'Contrato desproporcionado a su experiencia', '', '§21'),
    ('aud_base_legal_A15', 0, 'Ley 80 art. 23 (responsabilidad); Ley 1150 art. 5 (experiencia)', '', '§21'),
    ('aud_tipo_A15', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A15', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A15', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A15', 15, '', 'puntos', '§21'),
    ('aud_nombre_A16', 0, 'Representante legal compartido', '', '§21'),
    ('aud_base_legal_A16', 0, 'Ley 80 art. 8; Ley 1340 de 2009 (colusión)', '', '§21'),
    ('aud_tipo_A16', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A16', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A16', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A16', 10, '', 'puntos', '§21'),
    ('aud_nombre_A17', 0, 'Contrato desproporcionado a su patrimonio', '', '§21'),
    ('aud_base_legal_A17', 0, 'Ley 1150 art. 5 (capacidad financiera)', '', '§21'),
    ('aud_tipo_A17', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A17', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A17', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A17', 20, '', 'puntos', '§21'),
    ('aud_nombre_A18', 0, 'Contratación directa sobre la menor cuantía', '', '§21'),
    ('aud_base_legal_A18', 0, 'Ley 1150 art. 2 (solo suma en régimen ordinario)', '', '§21'),
    ('aud_tipo_A18', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A18', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A18', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A18', 10, '', 'puntos', '§21'),
    ('aud_nombre_A19', 0, 'Conexidad con el sismo no documentada en el objeto', '', '§21'),
    ('aud_base_legal_A19', 0, 'DL 1420 de 2026 (conexidad directa con el sismo)', '', '§21'),
    ('aud_tipo_A19', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A19', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A19', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A19', 5, '', 'puntos', '§21'),
    ('aud_nombre_A20', 0, 'Investigación abierta', '', '§21'),
    ('aud_base_legal_A20', 0, 'CP art. 29 (presunción de inocencia): solo informa', '', '§21'),
    ('aud_tipo_A20', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A20', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A20', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A20', 0, '', 'puntos', '§21'),
    ('aud_nombre_A21', 0, 'Matrícula no renovada', '', '§21'),
    ('aud_base_legal_A21', 0, 'Código de Comercio arts. 19 y 33', '', '§21'),
    ('aud_tipo_A21', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A21', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A21', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A21', 30, '', 'puntos', '§21'),
    ('aud_nombre_A22', 0, 'Poco historial en SECOP', '', '§21'),
    ('aud_base_legal_A22', 0, 'el DL 1420 admite proveedores nuevos', '', '§21'),
    ('aud_tipo_A22', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A22', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A22', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A22', 5, '', 'puntos', '§21'),
    ('aud_nombre_A23', 0, 'Proceso sin contrato publicado', '', '§21'),
    ('aud_base_legal_A23', 0, 'Ley 1150 art. 13 inc. 2; Decreto 1082, art. 2.2.1.1.1.7.1 (publicidad)', '', '§21'),
    ('aud_tipo_A23', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A23', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A23', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A23', 0, '', 'puntos', '§21'),
    ('aud_nombre_A24', 0, 'Artículo 66 sin recursos del FNGRD', '', '§21'),
    ('aud_base_legal_A24', 0, 'Ley 1523 art. 66', '', '§21'),
    ('aud_tipo_A24', 0, 'PROCEDIMIENTO_LEY80', '', '§21'),
    ('aud_aplicacion_A24', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A24', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A24', 0, '', 'puntos', '§21'),
    ('aud_nombre_A25', 0, 'Adición sin justificación publicada', '', '§21'),
    ('aud_base_legal_A25', 0, 'DL 1420 de 2026', '', '§21'),
    ('aud_tipo_A25', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A25', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A25', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A25', 0, '', 'puntos', '§21'),
    ('aud_nombre_A26', 0, 'Sin envío a la Contraloría', '', '§21'),
    ('aud_base_legal_A26', 0, 'Ley 80 art. 43', '', '§21'),
    ('aud_tipo_A26', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A26', 0, 'PENDIENTE', '', '§21'),
    ('aud_severidad_A26', 0, 'PENDIENTE', '', '§21'),
    ('aud_puntos_A26', 0, '', 'puntos', '§21'),
    ('aud_nombre_A27', 0, 'Contrato muy desproporcionado a su patrimonio', '', '§21'),
    ('aud_base_legal_A27', 0, 'Ley 1150 art. 5 (capacidad financiera)', '', '§21'),
    ('aud_tipo_A27', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A27', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A27', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A27', 40, '', 'puntos', '§21'),
    ('aud_nombre_A28', 0, 'Proceso de insolvencia activo', '', '§21'),
    ('aud_base_legal_A28', 0, 'Ley 1116 de 2006', '', '§21'),
    ('aud_tipo_A28', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A28', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A28', 0, 'BAJA', '', '§21'),
    ('aud_puntos_A28', 5, '', 'puntos', '§21'),
    ('aud_nombre_A29', 0, 'Entidad con procesos sin contrato publicado', '', '§21'),
    ('aud_base_legal_A29', 0, 'Ley 1150 art. 13 inc. 2, mod. Ley 2195 art. 53 (publicidad)', '', '§21'),
    ('aud_tipo_A29', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A29', 0, 'APLICA', '', '§21'),
    ('aud_severidad_A29', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A29', 0, '', 'puntos', '§21'),
    ('aud_nombre_A30', 0, 'Urgencia usada para nómina de servicios', '', '§21'),
    ('aud_base_legal_A30', 0, 'Ley 80 art. 42 (la urgencia es para conjurar la crisis)', '', '§21'),
    ('aud_tipo_A30', 0, 'PRINCIPIO', '', '§21'),
    ('aud_aplicacion_A30', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A30', 0, 'MEDIA', '', '§21'),
    ('aud_puntos_A30', 0, '', 'puntos', '§21')) AS d
INNER JOIN (SELECT clave, max(version) AS ver, argMax(valor_num, version) AS cv, argMax(valor_txt, version) AS ct, argMax(unidad, version) AS unidad
            FROM parametros WHERE emergencia_id = '*' GROUP BY clave) AS cur ON cur.clave = d.clave
WHERE cur.cv != d.valor_num OR cur.ct != d.valor_txt;

-- -----------------------------------------------------------------------------
-- v_score_contrato: puntaje de auditoria de CADA contrato con la ultima corrida (ADR 0010). Todos los contratos de
-- contratos_observados aparecen (0 puntos si no tienen hallazgos). puntos_brutos = suma exacta de desglose.puntos;
-- score_ordinario = lo que daria un analisis ingenuo que aplica la Ley 80 tambien al regimen especial de desastre;
-- score = least(puntos_brutos, aud_score_tope); nivel por los cortes aud_nivel_*_min. Sin JOIN a parametros: entran
-- como escalares (query-join-consider-alternatives). evaluado = 0 si el contrato se ingesto despues de la corrida.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_score_contrato AS
WITH
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
    (SELECT max(ts) FROM auditoria_corridas) AS ultima_ts,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_score_tope') AS p_tope,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_critico_min') AS p_critico,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_alto_min') AS p_alto,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_medio_min') AS p_medio,
    -- Ley 1581 (ADR 0024): el documento de una persona natural no sale en el texto del hallazgo.
    ((t, id) -> replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(t, '(El p|P)roveedor [0-9][0-9.\\-]*', 'El contratista'), concat('(El p|P)roveedor ', id, '\\b'), 'El contratista'), concat('\\b', id, '\\b'), 'el contratista')) AS sin_documento
SELECT
    c.id_contrato AS id_contrato, c.url AS url, c.entidad_std AS entidad, c.nit_entidad_std AS nit_entidad,
    c.departamento_std_nombre AS departamento, c.proveedor_id AS proveedor_id, c.persona_natural AS persona_natural,
    -- Lo publico (Ley 1581, ADR 0024): persona natural efectiva sin NIT ni nombre. proveedor_id queda para uso interno.
    c.persona_natural_efectiva AS persona_natural_efectiva,
    if(persona_natural_efectiva = 1, '', c.proveedor_id) AS nit_proveedor,
    if(persona_natural_efectiva = 1, 'Persona natural', c.proveedor) AS proveedor,
    c.tipo_de_contrato AS tipo_de_contrato, c.rubro_sugerido AS rubro_sugerido, c.unspsc AS unspsc, c.objeto AS objeto,
    c.fecha_firma AS fecha_firma, c.fecha_fin AS fecha_fin, c.valor AS valor, c.valor_facturado AS valor_facturado, c.valor_pagado AS valor_pagado,
    c.periodo AS periodo, c.crisis_estado AS crisis_estado,
    c.regimen AS regimen,
    ultima AS corrida_id, c.ingestado_ts <= ultima_ts AS evaluado,
    toUInt32(ifNull(h.puntos_brutos, 0)) AS puntos_brutos,
    toUInt32(least(puntos_brutos, p_tope)) AS score,
    multiIf(score >= p_critico, 'CRITICO', score >= p_alto, 'ALTO', score >= p_medio, 'MEDIO', score > 0, 'BAJO', 'SIN_HALLAZGOS') AS nivel,
    toUInt32(least(ifNull(h.puntos_ord_brutos, 0), p_tope)) AS score_ordinario,
    multiIf(score_ordinario >= p_critico, 'CRITICO', score_ordinario >= p_alto, 'ALTO', score_ordinario >= p_medio, 'MEDIO', score_ordinario > 0, 'BAJO', 'SIN_HALLAZGOS') AS nivel_ordinario,
    ifNull(h.n_hallazgos, 0) AS n_hallazgos, h.reglas AS reglas,
    if(persona_natural_efectiva = 1 AND c.proveedor_id != '',
       arrayMap(x -> CAST((x.regla, x.tipo_regla, x.aplicacion, x.severidad, x.puntos, x.puntos_ordinario, sin_documento(x.condicion, c.proveedor_id),
                           x.valor_observado, x.umbral, x.unidad, x.fuente), 'Tuple(regla String, tipo_regla String, aplicacion String, severidad String, puntos UInt8, puntos_ordinario UInt8, condicion String, valor_observado Decimal(18, 4), umbral Decimal(18, 4), unidad String, fuente String)'), h.desglose),
       h.desglose) AS desglose,
    -- AUDITADO: su contratista se verifico con Croma (web/scripts/auditoria.ts): empresa en proveedores 'auditoria', o persona
    -- natural de A32 con antecedentes consultados (pn_antecedentes, ADR 0034). NO_AUDITADO no significa limpio: las reglas de
    -- contratista (A11, A12, A15-A17, A21, A22, A27, A28) no se evaluaron.
    if(c.proveedor_id IN (SELECT nit FROM proveedores FINAL WHERE emergencia_id = 'auditoria')
       OR c.proveedor_id IN (SELECT proveedor_id FROM pn_antecedentes), 'AUDITADO', 'NO_AUDITADO') AS cobertura_contratista
FROM (SELECT v.*, o.ingestado_ts AS ingestado_ts FROM v_contratos_std AS v
      INNER JOIN (SELECT id_contrato, ingestado_ts FROM contratos_observados FINAL) AS o ON o.id_contrato = v.id_contrato) AS c
LEFT JOIN
(
    SELECT id_contrato, sum(puntos) AS puntos_brutos, sum(puntos_ordinario) AS puntos_ord_brutos, count() AS n_hallazgos,
           arraySort(groupArrayIf(regla, puntos > 0)) AS reglas,   -- solo las que suman; las de 0 puntos estan en desglose
           arraySort(x -> -x.puntos, groupArray(CAST((regla, tipo_regla, aplicacion, toString(severidad), puntos, puntos_ordinario, condicion, valor_observado, umbral, unidad, fuente),
               'Tuple(regla String, tipo_regla String, aplicacion String, severidad String, puntos UInt8, puntos_ordinario UInt8, condicion String, valor_observado Decimal(18, 4), umbral Decimal(18, 4), unidad String, fuente String)'))) AS desglose
    FROM hallazgos_contrato WHERE corrida_id = ultima GROUP BY id_contrato
) AS h ON h.id_contrato = c.id_contrato;

-- -----------------------------------------------------------------------------
-- pqr: peticion/queja/denuncia a la Contraloria General de la Republica preparada desde una
-- anomalia (alerta o RECHAZO del libro). ADR 0012, PARAMETROS §22.
-- El sistema NUNCA radica nada: arma el borrador (deterministico, sin LLM), un SUPERVISOR lo
-- firma y una persona lo radica en el canal oficial y registra el numero de radicado.
-- Append-only como el libro: cada estado (BORRADOR -> FIRMADA -> RADICADA, o DESCARTADA) es una
-- fila nueva con quien, cuando y por que; nunca UPDATE/DELETE (insert-mutation-avoid-update).
-- Cada fila repite el contenido para que cualquier version se lea sola.
-- causantes: usuarios cuya accion origino la anomalia; ninguno puede firmar, radicar ni descartar (R1).
-- eventos_ids: eventos del libro citados como evidencia. Sin PII: personas solo por id.
-- ORDER BY (emergencia_id, id, ts): la pagina y la API leen por emergencia y por pqr
-- (schema-pk-filter-on-orderby).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS pqr
(
    id              String,
    emergencia_id   LowCardinality(String),
    estado          Enum8('BORRADOR' = 1, 'FIRMADA' = 2, 'RADICADA' = 3, 'DESCARTADA' = 4),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3),
    usuario         String,                                  -- quien registra este estado (id, no nombre)
    motivo          String DEFAULT '',                       -- justificacion; obligatoria al descartar
    origen          Enum8('ALERTA' = 1, 'RECHAZO' = 2),
    origen_id       String,                                  -- alertas.id o eventos_libro.id del RECHAZO
    regla           LowCardinality(String),
    nivel           LowCardinality(String),
    causantes       Array(String),
    eventos_ids     Array(String),
    preparada_por   String,
    firmada_por     String DEFAULT '',
    firmada_ts      Nullable(DateTime64(3, 'UTC')),
    radicado        String DEFAULT '',                       -- numero que devuelve el canal oficial
    radicado_fecha  Nullable(Date),
    destinatario    String,
    canal           String,                                  -- URL del canal oficial (parametro pqr_canal_url)
    asunto          String,
    texto           String,                                  -- borrador completo, generado de los datos
    datos           String DEFAULT '',                       -- JSON: hechos usados para el borrador
    CONSTRAINT c_pqr_quien CHECK usuario != '' AND preparada_por != '',
    CONSTRAINT c_pqr_descarte_motivo CHECK estado != 'DESCARTADA' OR motivo != '',
    CONSTRAINT c_pqr_firma CHECK estado NOT IN ('FIRMADA', 'RADICADA') OR (firmada_por != '' AND isNotNull(firmada_ts)),
    CONSTRAINT c_pqr_radicado CHECK estado != 'RADICADA' OR (radicado != '' AND isNotNull(radicado_fecha))
)
ENGINE = MergeTree
ORDER BY (emergencia_id, id, ts);

-- pqr_vigentes: el ultimo estado de cada pqr. Empate en el mismo instante: gana el Enum mayor
-- (DESCARTADA sobre RADICADA sobre FIRMADA sobre BORRADOR).
CREATE OR REPLACE VIEW pqr_vigentes AS
SELECT
    id,
    argMax(p_emergencia_id, (p_ts, p_estado)) AS emergencia_id,
    argMax(p_estado, (p_ts, p_estado)) AS estado,
    argMax(p_usuario, (p_ts, p_estado)) AS usuario,
    argMax(p_motivo, (p_ts, p_estado)) AS motivo,
    argMax(p_origen, (p_ts, p_estado)) AS origen,
    argMax(p_origen_id, (p_ts, p_estado)) AS origen_id,
    argMax(p_regla, (p_ts, p_estado)) AS regla,
    argMax(p_nivel, (p_ts, p_estado)) AS nivel,
    argMax(p_causantes, (p_ts, p_estado)) AS causantes,
    argMax(p_eventos_ids, (p_ts, p_estado)) AS eventos_ids,
    argMax(p_preparada_por, (p_ts, p_estado)) AS preparada_por,
    argMax(p_firmada_por, (p_ts, p_estado)) AS firmada_por,
    argMax(p_firmada_ts, (p_ts, p_estado)) AS firmada_ts,
    argMax(p_radicado, (p_ts, p_estado)) AS radicado,
    argMax(p_radicado_fecha, (p_ts, p_estado)) AS radicado_fecha,
    argMax(p_destinatario, (p_ts, p_estado)) AS destinatario,
    argMax(p_canal, (p_ts, p_estado)) AS canal,
    argMax(p_asunto, (p_ts, p_estado)) AS asunto,
    argMax(p_texto, (p_ts, p_estado)) AS texto,
    argMax(p_datos, (p_ts, p_estado)) AS datos,
    max(p_ts) AS ts,
    min(p_ts) AS preparada_ts
FROM
(
    SELECT id, ts AS p_ts, estado AS p_estado, emergencia_id AS p_emergencia_id, usuario AS p_usuario, motivo AS p_motivo,
           origen AS p_origen, origen_id AS p_origen_id, regla AS p_regla, nivel AS p_nivel, causantes AS p_causantes,
           eventos_ids AS p_eventos_ids, preparada_por AS p_preparada_por, firmada_por AS p_firmada_por, firmada_ts AS p_firmada_ts,
           radicado AS p_radicado, radicado_fecha AS p_radicado_fecha, destinatario AS p_destinatario, canal AS p_canal,
           asunto AS p_asunto, texto AS p_texto, datos AS p_datos
    FROM pqr
)
GROUP BY id;

-- Parametros de la PQR (PARAMETROS §22). Bloque propio para no tocar la semilla de arriba; idempotente.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, 0, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', 'PARAMETROS.md §22'
FROM values('clave String, valor_txt String, unidad String',
    ('pqr_nivel_minimo', 'BLOQUEA', 'nivel'),
    ('pqr_reglas_excluidas', 'R1,P1', 'reglas'),
    ('pqr_destinatario', 'Contraloría General de la República', 'texto'),
    ('pqr_canal_url', 'https://denuncie.contraloria.gov.co:8443/sipar/', 'url'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- -----------------------------------------------------------------------------
-- transferencias_fngrd (ADR 0018, docs/HISTORICO.md §11): el FNGRD no contrata el sismo en SECOP, transfiere. Cada fila es
-- un acto de la UNGRD como ordenadora del gasto del FNGRD que mueve plata a un Fondo de Inversion Colectiva (FIC) de
-- Fiduprevisora administrado por un departamento o distrito (Ley 1523 art. 80). Fuente: db/fuentes/fngrd_sismo_transferencias.csv,
-- leida a mano de cada resolucion. fuente_url = documento donde se leyo la cifra: la propia resolucion o, si su PDF no
-- esta en linea, la resolucion posterior que la transcribe (dice cual en sus considerandos). tipo: TRANSFERENCIA (abre el FIC), ADICION, CORRECCION (delta de una
-- correccion de cifra). acumulado_declarado = lo que la resolucion dice que suma el FIC: la consulta 22 lo cuadra.
-- Idempotente: ReplacingMergeTree por (resolucion, tipo); recargar el CSV no duplica.
CREATE TABLE IF NOT EXISTS transferencias_fngrd
(
    resolucion           String,
    tipo                 LowCardinality(String),
    fecha                Date,
    modifica             String,
    territorio           LowCardinality(String),
    departamento         LowCardinality(String),        -- codigo DANE de 2 digitos
    fic                  String,
    valor                Decimal(18, 2),
    acumulado_declarado  Nullable(Decimal(18, 2)),
    hogares              Nullable(UInt32),
    cdp                  String,
    rubro                String,                        -- '' = la resolucion leida no lo cita
    fuente_url           String,
    ingestado_ts         DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY (resolucion, tipo);
-- =============================================================================
-- Experiencia del contratista con datos abiertos y precio unitario contra el Acuerdo Marco de Ayudas Humanitarias 2026
-- (ADR 0015, PARAMETROS §20 y ampliacion de §21). Solo agrega objetos al final. 0 creditos de Croma.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- proveedor_historial  (OBSERVACION EXTERNA, fuera del libro)
-- Historial de contratacion de cada NIT de los contratos auditados ANTES de `corte` (hist_crisis_desde), leido de SECOP
-- Integrado (datos abiertos rpmr-utcd: SECOP I y SECOP II juntos; SECOP II solo no alcanza, hay contratistas con toda
-- su historia en SECOP I). Lo escribe db/ingesta_historial_proveedor.sh. Un NIT consultado sin contratos previos queda
-- con n_previos = 0: asi A22 distingue "sin historial" de "no consultado". Sin PII: solo NIT de proveedores con NIT,
-- cifras agregadas y la URL publica del mayor contrato.
-- Valores atipicos: un contrato previo con valor >= hist_valor_absurdo_cop no entra al mayor ni al acumulado (queda en
-- n_descartados / max_descartado, p. ej. ICSSA con un contrato de SECOP I de $957.042 millones). Estados sin experiencia
-- (hist_estados_sin_experiencia: borrador, cancelado...) no se cuentan.
-- ReplacingMergeTree(version): reingestar reemplaza la lectura anterior del mismo NIT y corte, sin UPDATE
-- (insert-mutation-avoid-update). ORDER BY (nit, corte): las reglas A15/A22 buscan por NIT (schema-pk-filter-on-orderby).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS proveedor_historial
(
    nit                  String,                            -- NIT sin digito de verificacion ni puntos
    corte                Date,                              -- contratos firmados antes de esta fecha
    n_previos            UInt32,                            -- contratos distintos antes del corte (con los descartados)
    n_secop_i            UInt32,
    n_secop_ii           UInt32,
    valor_previo_total   Int64,                             -- sin los descartados
    mayor_previo         Int64,                             -- mayor valor de contrato previo, sin los descartados
    mayor_previo_id      String DEFAULT '',
    mayor_previo_fecha   Nullable(Date),
    primer_contrato      Nullable(Date),
    ultimo_previo        Nullable(Date),
    n_descartados        UInt32 DEFAULT 0,                  -- valor >= hist_valor_absurdo_cop
    max_descartado       Int64 DEFAULT 0,
    fuente               LowCardinality(String) DEFAULT 'SECOP_INTEGRADO_DATOS_ABIERTOS',
    dataset              LowCardinality(String) DEFAULT 'rpmr-utcd',
    url                  String DEFAULT '',                 -- URL publica del mayor contrato previo
    version              UInt64,
    ingestado_ts         DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (nit, corte);

-- -----------------------------------------------------------------------------
-- amp_producto: los 27 productos del Acuerdo Marco de Ayudas Humanitarias 2026 de Colombia Compra Eficiente y como se
-- reconocen en la descripcion de una linea (TVEC o factura). Mismo esquema que precio_item_regla: filtro_fuente para el
-- servidor de datos abiertos; patron / excluir RE2 sobre la descripcion normalizada (minusculas, sin tildes, la enie
-- queda n). base_cantidad y base_unidad = presentacion del catalogo CCE (g, ml o und): el precio de la linea se lleva a
-- esa presentacion antes de comparar. Reglas explicables y versionadas (ReplacingMergeTree).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS amp_producto
(
    codigo          String,                             -- AMP:<PRODUCTO>, igual a precios_referencia.item_catalogo
    nombre          String,
    presentacion    String,
    base_cantidad   Float64,
    base_unidad     LowCardinality(String),             -- g, ml, und
    filtro_fuente   Array(String),
    patron          String,
    excluir         String DEFAULT '',
    activo          UInt8 DEFAULT 1,
    version         UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY codigo;

INSERT INTO amp_producto (codigo, nombre, presentacion, base_cantidad, base_unidad, filtro_fuente, patron, excluir, version)
SELECT codigo, nombre, presentacion, base_cantidad, base_unidad, filtro_fuente, patron, excluir, 1
FROM values('codigo String, nombre String, presentacion String, base_cantidad Float64, base_unidad String, filtro_fuente Array(String), patron String, excluir String',
    ('AMP:ACEITE', 'Aceite Vegetal', '1000 Centimetros Cubicos', 1000, 'ml', ['aceite'], '\\baceite\\b', 'motor|lubric|esencial|corporal|bebe|oliva|hidraul|ambientador|varitas|aromatic|almendra|coco|mineral|cabello|capilar|2t|4t|automo|maquina'),
    ('AMP:ARROZ', 'Arroz', '500 Gramos', 500, 'g', ['arroz'], '\\barroz\\b', 'galleta|cereal|inflad|torta|pudin|bebida|leche|harina|preparad|con pollo|tostad'),
    ('AMP:AZUCAR', 'Azucar', '500 Gramos', 500, 'g', ['az%car'], '\\bazucar\\b', 'sin azucar|edulcorante|stevia|sobre|sachet|splenda|dispensador|azucarera'),
    ('AMP:CAFE', 'Cafe', '500 Gramos', 500, 'g', ['caf'], '^cafe\\b', 'cafeter|cafetera|vaso|mezclador|termo|greca|maquina|descafeinad|capsula|sobre|sachet|stick|crema|azucar'),
    ('AMP:CHOCOLATE', 'Chocolate', '500 Gramos', 500, 'g', ['chocolate'], '\\bchocolate\\b', 'bebida|leche|galleta|cobertura|chocolatina|torta|helado|cereal|cacao en polvo|sobre|sachet'),
    ('AMP:FRIJOL', 'Frijol', '500 Gramos', 500, 'g', ['fr%jol'], '\\bfrijol', 'lata|enlatad|conserva|preparad|harina|sopa'),
    ('AMP:LENTEJA', 'Lenteja', '500 Gramos', 500, 'g', ['lenteja'], '\\blenteja', 'lata|conserva|preparad|sopa'),
    ('AMP:HARINA_MAIZ', 'Harina de maiz', '500 Gramos', 500, 'g', ['harina'], 'harina (precocida )?de maiz', 'mezcla|tortilla'),
    ('AMP:LECHE_POLVO', 'Leche en polvo', '360 Gramos', 360, 'g', ['leche en polvo'], 'leche en polvo', 'formula|infantil|etapa|bebe|deslactosad'),
    ('AMP:ATUN', 'Lomito de atun', '160 Gramos', 160, 'g', ['at%n ', 'atun'], '\\batun\\b', 'salsa|pate|pastel|ensalada'),
    ('AMP:PANELA', 'Panela', '250 Gramos', 250, 'g', ['panela'], '\\bpanela\\b', 'bebida|limonada|agua de panela|aromatica'),
    ('AMP:PASTA', 'Pasta', '500 Gramos', 500, 'g', ['pasta', 'espagueti', 'spaghetti', 'macarr', 'fideo'], '\\bpastas? (larga|corta|alimenticia|spaghetti|espagueti|tornillo|macarron|conchita|fideo)|\\bespagueti|\\bspaghetti|\\bmacarron|\\bfideo', 'dental|dientes|muro|lija|resane|sopa|instantanea|ramen|pintura'),
    ('AMP:SAL', 'Sal', '500 Gramos', 500, 'g', ['sal refinada', 'sal yodada', 'sal marina', 'sal de cocina', 'refisal'], '\\bsal (refinada|yodada|marina|de cocina|fina)|\\brefisal', 'sales|frutas|mineralizad|ganad|bovino|piscina|suavizador|rehidrat|epsom'),
    ('AMP:HARINA_TRIGO', 'Harina de Trigo Fortificada', '500 Gramos', 500, 'g', ['harina'], 'harina de trigo', 'mezcla|tortilla|premezcla'),
    ('AMP:CEPILLO_ADULTO', 'Cepillo de Dientes en Cerda Suave para Adulto', '1 Unidad', 1, 'und', ['cepillo'], 'cepillo (de )?(dientes|dental)', 'nino|infantil|kids|electric|protesis|interdental|limpieza|ropa|pelo|cabello|inodoro|bano|piso'),
    ('AMP:CEPILLO_NINO', 'Cepillo de Dientes en Cerda Suave para Nino', '1 Unidad', 1, 'und', ['cepillo'], 'cepillo (de )?(dientes|dental).*(nino|infantil|kids)', 'electric'),
    ('AMP:CREMA_DENTAL', 'Crema de Dientes', '75 Centimetros cubicos', 75, 'ml', ['dental', 'dientes', 'dent%frico'], 'crema (de )?dient|crema dental|pasta dental|dentifrico', 'cepillo|kit'),
    ('AMP:DESODORANTE', 'Desodorante en Crema', '50 Gramos', 50, 'g', ['desodorante'], '\\bdesodorante\\b', 'ambient|calzado|pies|sanitario|inodoro|kit'),
    ('AMP:JABON_BANO', 'Jabon de Bano', '110 Gramos', 110, 'g', ['jab'], 'jabon (en barra )?(de )?(bano|tocador)', 'liquido|ropa|loza|lavaplatos|dispensador|espuma|kit'),
    ('AMP:JABON_ROPA', 'Jabon en Barra para Lavar Ropa', '235 Gramos', 235, 'g', ['jab'], 'jabon (en barra )?(para )?(lavar )?(la )?ropa|jabon (en )?barra (para )?(lavar|ropa)', 'polvo|liquido|detergente|kit'),
    ('AMP:PEINILLA', 'Peinilla Plastica tamano grande', '1 Unidad', 1, 'und', ['peinilla'], '\\bpeinilla', 'piojos|metal|mascota|perro|kit'),
    ('AMP:PAPEL_HIGIENICO', 'Rollo de Papel Higienico x 25 metros doble hoja Color Blanco', '1 Unidad', 1, 'und', ['higi%nico'], 'papel higienico', 'industrial|jumbo|dispensador|institucional|kit|250 m|500 m'),
    ('AMP:TOALLA', 'Toalla en Hilo de 0.50x0.90 Metros', '1 Unidad', 1, 'und', ['toalla'], 'toalla (de |en )?(hilo|algodon|bano|cuerpo)', 'papel|higienic|interfoliad|cocina|nube|desechable|manos|mano|dispensador'),
    ('AMP:TOALLAS_HIGIENICAS', 'Toallas higienicas medianas', '10 Unidades', 10, 'und', ['toalla'], 'toallas? higienic', 'kit|protector'),
    ('AMP:PANAL', 'Panal desechable', '10 Unidades', 10, 'und', ['pañal', 'panal'], '\\bpanal(es)?\\b', 'adulto|tela|mascota|cambiador|panalera|kit|humedos?|pomada|crema'),
    ('AMP:CAJA_EMPAQUE', 'Caja de empaque', '1 Unidad', 1, 'und', ['caja de cart', 'caja de empaque'], 'caja (de )?(carton|empaque)', 'archivo|herramient|plastica|organizador|seguridad|fuerte|ref|torta|ponque|pizza|resma|guantes'),
    ('AMP:MANO_OBRA_EMPAQUE', 'Mano de obra empaquetar', '1 Unidad', 1, 'und', ['mano de obra'], 'mano de obra (de |para )?empaq', ''))
WHERE codigo NOT IN (SELECT codigo FROM amp_producto);

-- -----------------------------------------------------------------------------
-- amp_region_departamento: region del Acuerdo Marco de Ayudas Humanitarias 2026 a codigo DANE, con el porcentaje maximo
-- de distribucion que el catalogo CCE permite sumar en ese departamento (hojas «Region N - Dist» del catalogo de
-- precios 2026). La region 2 no tiene oferta en el catalogo 2026. Mapa de datos del catalogo, corregible sin UPDATE.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS amp_region_departamento
(
    acuerdo            LowCardinality(String),           -- CCE_AMP_2026
    region             LowCardinality(String),           -- texto del catalogo: «Región 3»
    departamento       String,                           -- codigo DANE de 2 digitos
    distribucion_max   Decimal(9, 4),                    -- ratio sobre el precio del producto
    version            UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY (acuerdo, departamento);

INSERT INTO amp_region_departamento (acuerdo, region, departamento, distribucion_max, version)
SELECT 'CCE_AMP_2026', region, departamento, distribucion_max, 1
FROM values('region String, departamento String, distribucion_max Decimal(9, 4)',
    ('Región 1', '11', 0.17), ('Región 1', '15', 0.17), ('Región 1', '85', 0.38), ('Región 1', '25', 0.17), ('Región 1', '94', 0.17),
    ('Región 1', '95', 0.17), ('Región 1', '50', 0.38), ('Región 1', '97', 0.17), ('Región 1', '99', 0.38),
    ('Región 3', '05', 0.17), ('Región 3', '17', 0.17), ('Región 3', '27', 0.17), ('Región 3', '63', 0.17), ('Región 3', '66', 0.17),
    ('Región 4', '91', 0.17), ('Región 4', '18', 0.17), ('Región 4', '19', 0.24), ('Región 4', '41', 0.17), ('Región 4', '52', 0.24),
    ('Región 4', '86', 0.17), ('Región 4', '73', 0.17), ('Región 4', '76', 0.17),
    ('Región 5', '08', 0.25), ('Región 5', '13', 0.25), ('Región 5', '20', 0.17), ('Región 5', '23', 0.37), ('Región 5', '44', 0.17),
    ('Región 5', '47', 0.25), ('Región 5', '88', 0.29), ('Región 5', '70', 0.37))
WHERE (SELECT count() FROM amp_region_departamento WHERE acuerdo = 'CCE_AMP_2026') = 0;

-- -----------------------------------------------------------------------------
-- v_lineas_amp: lineas de compra con precio unitario (TVEC y facturas del libro) reconocidas como un producto del Acuerdo
-- Marco de Ayudas Humanitarias, con la cantidad de la presentacion leida de la descripcion (500 g, 1 kg, 900 ml, x 12 und)
-- y el precio llevado a la presentacion del catalogo CCE. medida_ok = 0 si el producto se mide en g o ml y la linea no
-- dice cuanto trae: esa linea no se evalua (no se adivina el tamano). Grano: una linea.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_lineas_amp AS
WITH
    (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '\\s+', ' '))) AS norm,
    (SELECT groupArray((codigo, patron, excluir, base_cantidad, base_unidad)) FROM amp_producto FINAL WHERE activo = 1) AS reglas
SELECT
    l.origen AS origen, l.documento_id AS documento_id, l.linea AS linea, l.emergencia_id AS emergencia_id, l.fecha AS fecha,
    l.region AS region, l.nit AS nit, l.descripcion AS descripcion, l.unidad AS unidad, l.cantidad AS cantidad,
    l.precio_unitario AS precio_unitario,
    arrayFirst(r -> match(l.descripcion, r.2) AND (r.3 = '' OR NOT match(l.descripcion, r.3)), reglas) AS regla,
    regla.1 AS producto, regla.4 AS base_cantidad, regla.5 AS base_unidad,
    -- medida de la presentacion: primer «<numero> <unidad>» de peso o volumen; kg y litros a g y ml (g y ml se tratan igual).
    -- «libra» sin numero = 500 g (libra comercial colombiana)
    extractGroups(l.descripcion, '(\\d+(?:[.,]\\d+)?)\\s*(kg|kilos?|kilogramos?|grms?|grs?|gramos?|gm|g|ml|cc|cm3|litros?|lts?|l|libras?|lbs?)(?:\\b|x\\d)') AS m,
    multiIf(length(m) = 2, toFloat64OrZero(replaceAll(m[1], ',', '.')) * multiIf(match(m[2], '^(kg|kilo|litro|lt|l$)'), 1000, match(m[2], '^(libra|lb)'), 500, 1),
            match(l.descripcion, '\\blibras?\\b'), 500, 0) AS medida,
    -- unidades por paquete: «x 12 und», «500gx3u», «paquete por 10 unidades», «pqx6», «x 4 rollos»
    extractGroups(l.descripcion, '(?:x|\\bpor|\\bpa?q(?:uete)?(?: ?x| por)?)\\s*(\\d+)\\s*(?:und|unid|unidades|u\\b|rollos?|paquetes?|bolsas?)') AS p,
    if(length(p) = 1, greatest(toFloat64OrZero(p[1]), 1), 1) AS por_paquete,
    multiIf(base_unidad = 'und', por_paquete, medida > 0, medida * por_paquete, 0) AS cantidad_en_linea,
    cantidad_en_linea > 0 AS medida_ok,
    if(medida_ok, toInt64(round(l.precio_unitario * base_cantidad / cantidad_en_linea)), 0) AS precio_presentacion
FROM
(
    SELECT 'TVEC' AS origen, orden_id AS documento_id, linea, '' AS emergencia_id, fecha, region, nit_proveedor AS nit,
           descripcion, unidad, cantidad, precio_unitario
    FROM v_tvec_lineas
    UNION ALL
    SELECT 'FACTURA', factura_id, linea, emergencia_id, fecha,
           if(length(municipio_dane) >= 2, substring(municipio_dane, 1, 2), 'NAL'), nit, norm(descripcion), norm(unidad),
           toFloat64(cantidad), precio_unitario
    FROM factura_items
) AS l
WHERE producto != '';

-- -----------------------------------------------------------------------------
-- hallazgos_precio: A14 (PARAMETROS §21, ampliacion; ADR 0015). Una fila por linea de compra cuyo precio unitario supera
-- la referencia del Acuerdo Marco de Ayudas Humanitarias 2026 ajustada. Mismo patron que hallazgos_contrato:
-- append-only, cada corrida de db/auditoria/correr.sh agrega filas con su corrida_id y el hash de los parametros.
-- Va aparte porque el grano es la linea de una orden de la TVEC o de una factura, no un contrato del indice SECOP:
-- no suma al score de ningun contrato (como A29, que es por entidad).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hallazgos_precio
(
    corrida_id           String,
    ts                   DateTime64(3, 'UTC'),
    regla                LowCardinality(String),            -- A14
    origen               LowCardinality(String),            -- TVEC o FACTURA
    documento_id         String,                            -- orden de la TVEC o factura del libro
    linea                UInt16,
    emergencia_id        LowCardinality(String) DEFAULT '',
    fecha                Date,
    region               LowCardinality(String),            -- codigo DANE del departamento
    nit                  String DEFAULT '',
    descripcion          String,
    producto             LowCardinality(String),            -- AMP:<PRODUCTO>
    precio_unitario      Int64,                             -- tal como lo publica la linea
    precio_presentacion  Int64,                             -- llevado a la presentacion del catalogo CCE
    referencia           Int64,                             -- minimo de la region en el catalogo CCE, sin IVA
    referencia_ajustada  Int64,                             -- x (1 + distribucion) x (1 + amp_iva_max) x prima_emergencia
    razon                Decimal(18, 4),                    -- precio_presentacion / referencia_ajustada
    nivel                Enum8('ALERTA' = 1, 'RETENCION' = 2),
    severidad            Enum8('BAJA' = 1, 'MEDIA' = 2, 'ALTA' = 3, 'CRITICA' = 4),
    condicion            String,
    fuente               LowCardinality(String),            -- CCE_AMP_2026
    version_parametros   String
)
ENGINE = MergeTree
ORDER BY (corrida_id, origen, documento_id, linea);

-- Parametros nuevos (PARAMETROS §20): mismo patron que las semillas de arriba (version 1, global '*', solo si falta la clave).
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('hist_estados_sin_experiencia', 0, '(?i)^(borrador|cancelado|anulado|en aprobaci[oó]n|enviado proveedor)$', 'regex', '§20'),
    ('amp_iva_max', 0.19, '', 'ratio', '§20'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- =============================================================================
-- Procesos de SECOP II del SNGRD y publicidad (ADR 0016, HISTORICO §12, PARAMETROS §20 y §21 ampliacion). Solo agrega al final.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- procesos_observados  (OBSERVACION EXTERNA, como contratos_observados; ADR 0016, HISTORICO §12)
-- Procesos de contratacion de SECOP II (datos abiertos p6dx-8zbt) de las entidades del SNGRD (hist_sngrd_nits,
-- hist_sngrd_entidad_patron) y del fondo del sismo (hist_fondo_sismo_patron: Fondo Milagro, DL 1379), publicados desde
-- hist_linea_base_desde. Un proceso es la convocatoria o la solicitud; el contrato que sale de el vive en
-- contratos_observados y se cruza por id_portafolio = contratos_observados.proceso_de_compra (CO1.BDOS...).
-- Fuera del libro: no mueve cupo. ReplacingMergeTree(ingestado_ts): reingestar no duplica, gana la ultima lectura
-- (insert-mutation-avoid-update). ORDER BY id_proceso: es la clave natural y la de dedup (schema-pk-filter-on-orderby).
-- Ley 1581: el adjudicatario persona natural (documento que no es un NIT de 9 digitos que empieza por 8 o 9) se guarda
-- como hash PN-...; nombre_del_procedimiento y nombre_del_adjudicador (suelen ser nombres de personas) no se ingestan.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS procesos_observados
(
    id_proceso               String,                    -- CO1.REQ... (id_del_proceso)
    id_portafolio            String DEFAULT '',         -- CO1.BDOS...: igual a contratos_observados.proceso_de_compra
    referencia               String DEFAULT '',
    nit_entidad              String,
    entidad                  String,
    departamento_entidad     LowCardinality(String) DEFAULT '',
    ciudad_entidad           LowCardinality(String) DEFAULT '',
    orden_entidad            LowCardinality(String) DEFAULT '',
    unidad_contratacion      LowCardinality(String) DEFAULT '',  -- nombre_de_la_unidad_de: en Fiduprevisora separa los patrimonios que administra
    descripcion              String DEFAULT '',
    fase                     LowCardinality(String) DEFAULT '',
    fecha_publicacion        Nullable(DateTime64(3, 'UTC')),
    fecha_ultima_publicacion Nullable(DateTime64(3, 'UTC')),
    id_contrato              String DEFAULT '',         -- 'No definido' casi siempre: el cruce va por id_portafolio
    precio_base              Int64 DEFAULT 0,
    modalidad                LowCardinality(String) DEFAULT '',
    justificacion            LowCardinality(String) DEFAULT '',
    duracion                 String DEFAULT '',
    unidad_duracion          LowCardinality(String) DEFAULT '',
    proveedores_invitados    UInt32 DEFAULT 0,
    respuestas               UInt32 DEFAULT 0,
    estado_procedimiento     LowCardinality(String) DEFAULT '',
    estado_apertura          LowCardinality(String) DEFAULT '',
    estado_resumen           LowCardinality(String) DEFAULT '',
    adjudicado               UInt8 DEFAULT 0,
    id_adjudicacion          String DEFAULT '',
    persona_natural          UInt8 DEFAULT 0,
    proveedor_id             String DEFAULT '',         -- NIT, PN-hash si es persona natural, '' si no hay adjudicatario
    proveedor                String DEFAULT '',
    valor_adjudicado         Int64 DEFAULT 0,
    unspsc                   String DEFAULT '',         -- 8 digitos, sin el prefijo V1.
    tipo_de_contrato         LowCardinality(String) DEFAULT '',
    url                      String DEFAULT '',
    fuente                   LowCardinality(String) DEFAULT 'SECOP_II_PROCESOS_DATOS_ABIERTOS',
    ingestado_ts             DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY id_proceso;

-- Parametros de la ampliacion de §21 (A23 por proceso, A29 procesos contra contratos). Mismo patron que la semilla de §21.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_proceso_sin_contrato_dias', 30, '', 'dias', '§21'),
    ('aud_publicidad_max_sin_contrato', 0.50, '', 'ratio', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- -----------------------------------------------------------------------------
-- v_procesos_std: procesos_observados clasificado y cruzado con sus contratos (HISTORICO §12, PARAMETROS §20).
--   ambito_proceso  SNGRD (hist_sngrd_nits o hist_sngrd_entidad_patron) / FONDO_SISMO (hist_fondo_sismo_patron) /
--                   AJENO (unidad de contratacion de la fiduciaria que administra otro patrimonio o su propio
--                   funcionamiento: hist_proceso_unidad_ajena, p. ej. FOMAG) / OTRO.
--   clase_gasto     NO_CONTRACTUAL (modalidad hist_proceso_no_contractual: solicitud de informacion) / TRANSFERENCIA
--                   (hist_proceso_transferencia_patron: giro de recursos o de bienes a otra entidad publica, no es una
--                   compra) / CONVENIO (hist_proceso_convenio_patron) / COMPRA. clase_motivo dice que patron coincidio.
--   relacion_sismo  PRE_CRISIS / SISMO (descripcion con hist_crisis_patron) / FONDO_SISMO (fondo creado para el
--                   sismo, aunque la descripcion no lo nombre) / OTRA_EMERGENCIA (hist_otra_emergencia_patron) / SIN_MENCION.
--   regimen         ESPECIAL_DESASTRE (regimen especial del SNGRD, no convenio con ESAL) / ESPECIAL_PROPIO (incluye el fondo del sismo) /
--                   URGENCIA_MANIFIESTA / ORDINARIO: como v_contratos_std, sin partir la urgencia por el DL 1420 (el
--                   proceso no trae el departamento de ejecucion).
--   contratos       contratos de contratos_observados con proceso_de_compra = id_portafolio (cruce exacto, sin creditos;
--                   sin cruce, 0: LEFT JOIN con join_use_nulls = 0 por defecto).
--   sin_contrato    proceso que deberia tener contrato (no excluido por estado -hist_proceso_estado_excluido-, no
--                   NO_CONTRACTUAL ni TRANSFERENCIA) y no lo tiene en SECOP II. dias_publicado lo fecha contra hoy.
-- Sin parametros de entrada. El cruce con contratos agrega antes de unir (query-join-filter-before).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_procesos_std AS
WITH
    (x -> trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(x), '\\p{Mn}', '')), '[^a-z]+', ' '))) AS clave_txt,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS p_desde,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_crisis_patron') AS p_patron,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_otra_emergencia_patron') AS p_otra,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_nits') AS p_sngrd_nits,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_sngrd_entidad_patron') AS p_sngrd_ent,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_especial_modalidad') AS p_especial,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_fondo_sismo_patron') AS p_fondo_sismo,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_regimen_esal_justificacion') AS p_esal,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_proceso_unidad_ajena') AS p_ajena,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_proceso_transferencia_patron') AS p_transf,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_proceso_convenio_patron') AS p_convenio,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_proceso_no_contractual') AS p_no_contractual,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'hist_proceso_estado_excluido') AS p_estado_excl
SELECT
    p.id_proceso AS id_proceso, p.id_portafolio AS id_portafolio, p.referencia AS referencia, p.nit_entidad AS nit_entidad,
    p.entidad AS entidad, p.departamento_entidad AS departamento_entidad, p.orden_entidad AS orden_entidad,
    p.unidad_contratacion AS unidad_contratacion, p.descripcion AS descripcion, p.fecha_publicacion AS fecha_publicacion,
    p.precio_base AS precio_base, p.modalidad AS modalidad, p.justificacion AS justificacion, p.tipo_de_contrato AS tipo_de_contrato,
    p.unspsc AS unspsc, p.estado_procedimiento AS estado_procedimiento, p.fase AS fase, p.adjudicado AS adjudicado,
    p.proveedor_id AS proveedor_id, p.proveedor AS proveedor, p.persona_natural AS persona_natural,
    p.valor_adjudicado AS valor_adjudicado, p.url AS url,
    match(CAST(p.unidad_contratacion, 'String'), p_ajena) AS unidad_ajena,
    match(p.nit_entidad, p_sngrd_nits) OR match(clave_txt(p.entidad), p_sngrd_ent) AS entidad_sngrd,
    match(clave_txt(p.entidad), p_fondo_sismo) AS entidad_fondo_sismo,
    multiIf(unidad_ajena, 'AJENO', entidad_fondo_sismo, 'FONDO_SISMO', entidad_sngrd, 'SNGRD', 'OTRO') AS ambito_proceso,
    multiIf(match(CAST(p.modalidad, 'String'), p_no_contractual), 'NO_CONTRACTUAL', match(p.descripcion, p_transf), 'TRANSFERENCIA',
            match(p.descripcion, p_convenio), 'CONVENIO', 'COMPRA') AS clase_gasto,
    multiIf(clase_gasto = 'NO_CONTRACTUAL', concat('modalidad «', p.modalidad, '» (hist_proceso_no_contractual): no termina en contrato'),
            clase_gasto = 'TRANSFERENCIA', concat('la descripcion coincide con hist_proceso_transferencia_patron («',
                                                  extract(p.descripcion, p_transf), '»): giro de recursos o bienes a otra entidad, no es una compra'),
            clase_gasto = 'CONVENIO', concat('la descripcion coincide con hist_proceso_convenio_patron («', extract(p.descripcion, p_convenio), '»)'),
            'compra de bienes, obras o servicios: no coincide con transferencia ni convenio') AS clase_motivo,
    ifNull(toDate(p.fecha_publicacion) >= toDate(p_desde), 0) AS es_crisis,
    if(es_crisis, 'CRISIS', 'PRE_CRISIS') AS periodo,
    multiIf(NOT es_crisis, 'PRE_CRISIS', match(p.descripcion, p_patron), 'SISMO', entidad_fondo_sismo, 'FONDO_SISMO',
            match(p.descripcion, p_otra), 'OTRA_EMERGENCIA', 'SIN_MENCION') AS relacion_sismo,
    multiIf(match(CAST(p.modalidad, 'String'), p_especial) AND NOT match(CAST(p.justificacion, 'String'), p_esal) AND entidad_sngrd AND NOT unidad_ajena, 'ESPECIAL_DESASTRE',
            positionCaseInsensitiveUTF8(CAST(p.justificacion, 'String'), 'urgencia manifiesta') > 0, 'URGENCIA_MANIFIESTA',
            match(CAST(p.modalidad, 'String'), p_especial), 'ESPECIAL_PROPIO', 'ORDINARIO') AS regimen,
    k.contratos AS contratos, k.valor_contratos AS valor_contratos, k.ids AS ids_contratos,
    match(CAST(p.estado_procedimiento, 'String'), p_estado_excl) AS estado_excluido,
    NOT estado_excluido AND clase_gasto IN ('COMPRA', 'CONVENIO') AS espera_contrato,
    espera_contrato AND contratos = 0 AS sin_contrato,
    dateDiff('day', p.fecha_publicacion, now64(3)) AS dias_publicado
FROM procesos_observados AS p FINAL
LEFT JOIN
(
    SELECT proceso_de_compra, toUInt32(count()) AS contratos, sum(valor) AS valor_contratos, groupArray(id_contrato) AS ids
    FROM contratos_observados FINAL WHERE proceso_de_compra != '' GROUP BY proceso_de_compra
) AS k ON k.proceso_de_compra = p.id_portafolio;

-- -----------------------------------------------------------------------------
-- operadores_fngrd (ADR 0018, docs/HISTORICO.md §11): procesos de SECOP II (p6dx-8zbt) con los que cada territorio
-- contrata al operador que dispersa el apoyo economico del FIC a los hogares. El vinculo FIC -> id_proceso se cura a mano
-- (db/fuentes/fngrd_sismo_operadores.csv); estado, precio base y adjudicacion se releen en cada ingesta
-- (db/ingesta_fngrd.sh). id_portafolio = contratos_observados.proceso_de_compra: por ahi la consulta 23 encuentra el contrato.
CREATE TABLE IF NOT EXISTS operadores_fngrd
(
    fic                  String,
    territorio           LowCardinality(String),
    operador             String,
    id_proceso           String,
    id_portafolio        String,
    nit_entidad          String,
    entidad              String,
    estado               LowCardinality(String),
    adjudicado           LowCardinality(String),
    precio_base          Int64,
    valor_adjudicado     Int64,
    fecha_publicacion    Nullable(DateTime64(3, 'UTC')),
    url                  String,
    ingestado_ts         DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY (fic, id_proceso);

-- -----------------------------------------------------------------------------
-- evaluaciones_semanticas  (docs/JEV.md, ADR 0020)
-- Juicios de un modelo System One (Jev de TypeSafe o Snap de SubQ) sobre un contrato, en modo OBSERVACION: no cambian
-- puntos, hallazgos ni el libro. Hoy un caso: 'vinculacion' (¿qué necesidad describe el objeto de un contrato marcado
-- por A19?). Append-only como hallazgos_contrato: cada corrida agrega filas con su corrida_id; nada de UPDATE/DELETE
-- (insert-mutation-avoid-update). Guarda la distribución completa y la versión de preguntas, proveedor y modelo para
-- reproducir la prioridad sin volver a llamar al modelo. ORDER BY (caso, corrida_id, id_contrato): la página lee la
-- última corrida de un caso, lectura de rango contigua (schema-pk-filter-on-orderby).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS evaluaciones_semanticas
(
    corrida_id          String,
    ts                  DateTime64(3, 'UTC'),
    caso                LowCardinality(String),         -- vinculacion (lib/jev/vinculacion.ts)
    version_preguntas   LowCardinality(String),         -- p. ej. vinculacion-v3; el texto exacto vive en el repo con ese nombre
    proveedor           LowCardinality(String),         -- typesafe | subq
    modelo              LowCardinality(String),         -- versión fijada devuelta por la API (jev-1.14.0, subq-snap-1.3)
    id_contrato         String,
    objeto_hash         String,                         -- sha256 corto del objeto evaluado: si SECOP lo cambia, la fila queda vieja
    eleccion            LowCardinality(String),         -- opción elegida (ATENCION_DESASTRE, OTRO_EVENTO, GENERICO_RIESGO, FUNCIONAMIENTO)
    probabilidad        Float64,                        -- de la opción elegida
    probabilidades      Map(LowCardinality(String), Float64),
    prioridad           LowCardinality(String),         -- composición en código: PRIORIDAD_ALTA, REVISAR_REGIMEN, REVISAR_ESTUDIOS_PREVIOS, CONEXIDAD_PLAUSIBLE
    motivo              String,
    efecto_operativo    LowCardinality(String) DEFAULT 'NINGUNO'
)
ENGINE = MergeTree
ORDER BY (caso, corrida_id, id_contrato);

-- Ciclo de auditoria (ADR 0022, PARAMETROS §21 «Ciclo de auditoria»). db/ciclo.sh corre en orden ingestas, agentes C1-C5,
-- Croma para contratistas nuevos y la corrida de auditoria. ciclo_corridas es append-only como el libro: cada paso deja
-- una fila INICIADO al empezar y otra OK / ERROR / OMITIDO al terminar (nunca UPDATE, insert-mutation-avoid-update).
-- MergeTree plano ORDER BY (ciclo_id, orden, ts): se lee un ciclo entero con un rango contiguo (schema-pk-filter-on-orderby).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS ciclo_corridas
(
    ciclo_id        String,                                    -- ciclo-<epoch ms>
    orden           UInt8,                                     -- posicion del paso en el ciclo
    paso            LowCardinality(String),                    -- schema, secop_contratos, secop_procesos, tvec, amp, historico, historial_proveedor, agentes, croma_contratistas, auditoria, bogota
    estado          Enum8('INICIADO' = 1, 'OK' = 2, 'ERROR' = 3, 'OMITIDO' = 4),
    ts              DateTime64(3, 'UTC') DEFAULT now64(3),
    inicio          DateTime64(3, 'UTC'),
    fin             Nullable(DateTime64(3, 'UTC')),
    duracion_ms     UInt64 DEFAULT 0,
    tabla           LowCardinality(String) DEFAULT '',         -- tabla cuyo conteo mide las filas nuevas del paso
    filas_antes     UInt64 DEFAULT 0,
    filas_despues   UInt64 DEFAULT 0,
    filas_nuevas    Int64 DEFAULT 0,                           -- despues - antes (FINAL en las ReplacingMergeTree: claves nuevas)
    corrida_id      String DEFAULT '',                         -- corrida de auditoria que dejo el paso auditoria
    detalle         String DEFAULT '',
    error           String DEFAULT '',
    origen          LowCardinality(String) DEFAULT 'manual',   -- manual o github-actions
    CONSTRAINT c_ciclo_error_explicado CHECK estado != 'ERROR' OR error != '',
    CONSTRAINT c_ciclo_omitido_explicado CHECK estado != 'OMITIDO' OR detalle != ''
)
ENGINE = MergeTree
ORDER BY (ciclo_id, orden, ts);

-- Estado vigente de cada paso de cada ciclo: la ultima fila por (ciclo, paso). Un paso que se quedo en INICIADO murio a mitad.
CREATE OR REPLACE VIEW v_ciclo_pasos AS
SELECT ciclo_id, orden, paso, argMax(estado, ts) AS estado, min(inicio) AS inicio, argMax(fin, ts) AS fin,
       argMax(duracion_ms, ts) AS duracion_ms, argMax(tabla, ts) AS tabla, argMax(filas_nuevas, ts) AS filas_nuevas,
       argMax(corrida_id, ts) AS corrida_id, argMax(detalle, ts) AS detalle, argMax(error, ts) AS error, any(origen) AS origen
FROM ciclo_corridas
GROUP BY ciclo_id, orden, paso;

-- -----------------------------------------------------------------------------
-- v_auditoria_delta: que cambio entre la ultima corrida de auditoria y la anterior (ADR 0022). Una fila por cambio:
--   ENTRA_MEDIO_O_MAS / SALE_MEDIO_O_MAS / CAMBIO_NIVEL  contrato cuyo nivel cambio (critico_nuevo = llega a CRITICO)
--   HALLAZGO_NUEVO / HALLAZGO_DESAPARECIDO               (contrato, regla) que esta en una corrida y no en la otra
--   CONTRATISTA_AUDITADO                                 NIT verificado con Croma por primera vez entre las dos corridas
-- Los dos niveles se cortan con los aud_nivel_*_min VIGENTES (mismo corte para comparar); los puntos son los que dejo cada
-- corrida con sus parametros (hallazgos_contrato.version_parametros). Sin corrida anterior la vista esta vacia.
-- Sin PII (Ley 1581, ADR 0024): si el contratista es persona natural efectiva (v_contratos_std.persona_natural_efectiva, tambien
-- en CONTRATISTA_AUDITADO) nit_proveedor sale vacio, proveedor 'Persona natural' y su documento no aparece en condicion.
-- Sin JOIN a parametros: escalares (query-join-consider-alternatives).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_auditoria_delta AS
WITH
    (SELECT max(ts) FROM auditoria_corridas) AS ts_act,
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS c_act,
    (SELECT max(ts) FROM auditoria_corridas WHERE ts < ts_act) AS ts_ant,
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas WHERE ts < ts_act) AS c_ant,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_score_tope') AS p_tope,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_critico_min') AS p_critico,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_alto_min') AS p_alto,
    (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_nivel_medio_min') AS p_medio,
    (SELECT groupUniqArray(proveedor_id) FROM v_contratos_std WHERE persona_natural_efectiva = 1 AND persona_natural = 0) AS a_pn,
    ((t, id) -> replaceRegexpAll(replaceRegexpAll(replaceRegexpAll(t, '(El p|P)roveedor [0-9][0-9.\\-]*', 'El contratista'), concat('(El p|P)roveedor ', id, '\\b'), 'El contratista'), concat('\\b', id, '\\b'), 'el contratista')) AS sin_documento
SELECT
    c_act AS corrida_actual, ts_act AS ts_actual, c_ant AS corrida_anterior, ts_ant AS ts_anterior,
    d.tipo AS tipo, d.id_contrato AS id_contrato, d.regla AS regla,
    if(d.tipo = 'CONTRATISTA_AUDITADO', has(a_pn, d.nit), c.persona_natural_efectiva = 1) AS es_pn,
    if(es_pn, '', if(d.tipo = 'CONTRATISTA_AUDITADO', d.nit, c.proveedor_id)) AS nit_proveedor,
    if(es_pn, 'Persona natural', if(d.tipo = 'CONTRATISTA_AUDITADO', d.proveedor, c.proveedor)) AS proveedor,
    c.entidad_std AS entidad, c.periodo AS periodo, c.valor AS valor,
    d.nivel_anterior AS nivel_anterior, d.nivel_actual AS nivel_actual, d.score_anterior AS score_anterior, d.score_actual AS score_actual,
    d.puntos AS puntos, d.nivel_actual = 'CRITICO' AND d.nivel_anterior != 'CRITICO' AS critico_nuevo,
    if(es_pn AND c.proveedor_id != '', sin_documento(d.condicion, c.proveedor_id), d.condicion) AS condicion
FROM
(
    SELECT multiIf(ra >= 3 AND rp < 3, 'ENTRA_MEDIO_O_MAS', rp >= 3 AND ra < 3, 'SALE_MEDIO_O_MAS', 'CAMBIO_NIVEL') AS tipo,
           id_contrato, '' AS regla, '' AS nit, '' AS proveedor, np AS nivel_anterior, na AS nivel_actual,
           toUInt32(least(pp, p_tope)) AS score_anterior, toUInt32(least(pa, p_tope)) AS score_actual,
           toInt32(pa) - toInt32(pp) AS puntos, '' AS condicion
    FROM
    (
        SELECT id_contrato, sumIf(puntos, corrida_id = c_act) AS pa, sumIf(puntos, corrida_id = c_ant) AS pp,
               multiIf(least(pa, p_tope) >= p_critico, 'CRITICO', least(pa, p_tope) >= p_alto, 'ALTO', least(pa, p_tope) >= p_medio, 'MEDIO', pa > 0, 'BAJO', 'SIN_HALLAZGOS') AS na,
               multiIf(least(pp, p_tope) >= p_critico, 'CRITICO', least(pp, p_tope) >= p_alto, 'ALTO', least(pp, p_tope) >= p_medio, 'MEDIO', pp > 0, 'BAJO', 'SIN_HALLAZGOS') AS np,
               indexOf(['SIN_HALLAZGOS', 'BAJO', 'MEDIO', 'ALTO', 'CRITICO'], na) AS ra,
               indexOf(['SIN_HALLAZGOS', 'BAJO', 'MEDIO', 'ALTO', 'CRITICO'], np) AS rp
        FROM hallazgos_contrato WHERE corrida_id IN (c_act, c_ant)
        GROUP BY id_contrato
    )
    WHERE na != np
    UNION ALL
    SELECT if(en_act, 'HALLAZGO_NUEVO', 'HALLAZGO_DESAPARECIDO') AS tipo, id_contrato, regla, '' AS nit, '' AS proveedor,
           '' AS nivel_anterior, '' AS nivel_actual, toUInt32(0) AS score_anterior, toUInt32(0) AS score_actual, puntos, condicion
    FROM
    (
        SELECT id_contrato, toString(regla) AS regla, toInt32(argMax(puntos, ts)) AS puntos, argMax(condicion, ts) AS condicion,
               countIf(corrida_id = c_act) > 0 AS en_act, countIf(corrida_id = c_ant) > 0 AS en_ant
        FROM hallazgos_contrato WHERE corrida_id IN (c_act, c_ant)
        GROUP BY id_contrato, regla
    )
    WHERE en_act != en_ant
    UNION ALL
    SELECT 'CONTRATISTA_AUDITADO' AS tipo, '' AS id_contrato, '' AS regla, s.nit AS nit, ifNull(p.razon_social, '') AS proveedor,
           'NO_AUDITADO' AS nivel_anterior, 'AUDITADO' AS nivel_actual, toUInt32(0) AS score_anterior, toUInt32(0) AS score_actual,
           toInt32(0) AS puntos, '' AS condicion
    FROM (SELECT nit, min(ts) AS primero FROM proveedor_senales WHERE emergencia_id = 'auditoria' GROUP BY nit) AS s
    LEFT JOIN (SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = 'auditoria') AS p ON p.nit = s.nit
    WHERE s.primero > ts_ant AND s.primero <= ts_act
) AS d
LEFT JOIN (SELECT id_contrato, entidad_std, periodo, valor, proveedor_id, proveedor, persona_natural_efectiva FROM v_contratos_std) AS c
    ON c.id_contrato = d.id_contrato
WHERE c_ant != '';

-- Parametros del ciclo (PARAMETROS §21 «Ciclo de auditoria»): mismo patron que las semillas de arriba.
-- Parametros de la reputacion de los contratistas de la crisis (ADR 0023, PARAMETROS §21): presupuesto propio de Croma,
-- TTL de la cache de esa corrida y participacion minima para que un socio cuente en A16. Mismo patron que la semilla de §21.
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('ciclo_croma_presupuesto', 22, '', 'creditos', '§21'),
    ('aud_reputacion_croma_presupuesto', 5000, '', 'creditos', '§21'),
    ('aud_reputacion_cache_ttl_horas', 168, '', 'horas', '§21'),
    ('aud_reputacion_corrida_presupuesto', 15000, '', 'creditos', '§21'),
    ('aud_socio_participacion_min', 0.05, '', 'ratio', '§21'),
    ('aud_evidencia_vigencia_meses', 24, '', 'meses', '§21'),
    ('aud_puntos_evidencia_vencida', 0, '', 'puntos', '§21'),
    ('aud_alcance_A3', 0, 'CRISIS', '', '§21'),
    ('aud_alcance_A6', 0, 'CRISIS', '', '§21'),
    ('aud_alcance_A13', 0, 'CRISIS', '', '§21'),
    ('aud_regla_ruidosa_pct', 10, '', 'porcentaje', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- A31, contratista sin identificacion (ADR 0028, PARAMETROS §21): mismo patron. Solo agrega claves nuevas (version 1).
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_nombre_A31', 0, 'Contratista sin identificación', '', '§21'),
    ('aud_base_legal_A31', 0, 'Ley 1712 de 2014 (transparencia activa de la contratación); Ley 80 art. 22 y Ley 1150 art. 6 (el contratista debe estar identificado y registrado)', '', '§21'),
    ('aud_tipo_A31', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A31', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A31', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A31', 30, '', 'puntos', '§21'),
    ('aud_alcance_A31', 0, 'CRISIS', '', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- A32, persona natural con contrato de cuantia atipica (ADR 0029, PARAMETROS §21): mismo patron. Solo agrega claves nuevas (version 1).
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_nombre_A32', 0, 'Persona natural con contrato de cuantía atípica', '', '§21'),
    ('aud_base_legal_A32', 0, 'Ley 80 art. 5 y Ley 1150 art. 5 (capacidad del contratista y selección objetiva); CP art. 209 (principios de la función administrativa)', '', '§21'),
    ('aud_tipo_A32', 0, 'CONTRATISTA', '', '§21'),
    ('aud_aplicacion_A32', 0, 'CONDICIONADA', '', '§21'),
    ('aud_severidad_A32', 0, 'ALTA', '', '§21'),
    ('aud_puntos_A32', 20, '', 'puntos', '§21'),
    ('aud_pn_cuantia_min_cop', 1000000000, '', 'COP', '§21'),
    ('aud_alcance_A32', 0, 'CRISIS', '', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- Reputacion de los contratistas historicos (ADR 0035, PARAMETROS §21): tope de creditos de Croma (contado sobre el ledger
-- con el motivo de la corrida) y cuantas empresas historicas, las de mayor valor, se consultan. Mismo patron. Solo agrega claves nuevas (version 1).
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('aud_reputacion_historico_croma_presupuesto', 10000, '', 'creditos', '§21'),
    ('aud_reputacion_historico_top_empresas', 100, '', 'empresas', '§21'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- -----------------------------------------------------------------------------
-- v_tasa_regla: tasa de acierto de cada regla de contrato sobre el universo puntuado (ADR 0025). Para cada regla de la ultima
-- corrida y cada periodo (CRISIS, PRE_CRISIS, OTRO y TODO): contratos con hallazgo, universo, % y los que suman puntos. ruidosa = la
-- regla marca a mas de aud_regla_ruidosa_pct % de TODO el universo: una regla que marca a casi todos no discrimina. Sin JOIN a
-- parametros: el umbral entra como escalar (query-join-consider-alternatives).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_tasa_regla AS
WITH (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
     (SELECT valor_num FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'aud_regla_ruidosa_pct') AS p_ruido,
     u AS (SELECT periodo, count() AS universo FROM v_score_contrato GROUP BY periodo),
     h AS (SELECT h.regla AS regla, c.periodo AS periodo, uniqExact(h.id_contrato) AS contratos, uniqExactIf(h.id_contrato, h.puntos > 0) AS con_puntos,
                  uniqExactIf(h.id_contrato, h.aplicacion = 'EVIDENCIA_VENCIDA') AS evidencia_vencida
           FROM hallazgos_contrato AS h INNER JOIN (SELECT id_contrato, periodo FROM v_score_contrato) AS c ON c.id_contrato = h.id_contrato
           WHERE h.corrida_id = ultima GROUP BY h.regla, c.periodo),
     t AS (SELECT regla, sum(contratos) AS contratos, sum(con_puntos) AS con_puntos, sum(evidencia_vencida) AS evidencia_vencida,
                  round(100 * contratos / (SELECT sum(universo) FROM u), 2) AS tasa_pct FROM h GROUP BY regla)
SELECT t.regla AS regla, 'TODO' AS periodo, t.contratos AS contratos, (SELECT sum(universo) FROM u) AS universo, t.tasa_pct AS tasa_pct,
       t.con_puntos AS con_puntos, t.evidencia_vencida AS evidencia_vencida, t.tasa_pct > p_ruido AS ruidosa
FROM t
UNION ALL
SELECT h.regla, h.periodo, h.contratos, u.universo, round(100 * h.contratos / u.universo, 2), h.con_puntos, h.evidencia_vencida, t.tasa_pct > p_ruido
FROM h INNER JOIN u ON u.periodo = h.periodo INNER JOIN t ON t.regla = h.regla;

-- Correccion Ley 1581 (ADR 0024): las alertas C2 escritas antes nombraban a la persona natural efectiva. Se agrega una version
-- nueva de cada una con el texto sin nombre (ReplacingMergeTree(version), sin UPDATE). Idempotente: corregida no vuelve a entrar.
INSERT INTO alertas (id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad, detalle, evidencia,
                     fuente_simulada, estado, resuelta_por, version, ts)
SELECT id, emergencia_id, regla, nivel, entidad_tipo, entidad_id, valor, umbral, unidad,
       concat('Una persona natural', substring(detalle, position(detalle, ' tiene '))), evidencia,
       fuente_simulada, estado, resuelta_por, version + 1, now64(3)
FROM alertas FINAL
WHERE emergencia_id = 'observacion' AND regla = 'C2' AND position(detalle, ' tiene ') > 0
  AND NOT startsWith(detalle, 'Una persona natural')
  AND entidad_id IN (SELECT id_contrato FROM v_contratos_std WHERE persona_natural_efectiva = 1);

-- =============================================================================
-- Destilado de la auditoria y cobertura por tipo de irregularidad (AUDITORIA_CRISIS.md §9). Solo agrega al final.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- tipos_irregularidad: catalogo de los tipos de irregularidad que la auditoria deberia encontrar, con las reglas que los
-- cubren (A*, C*, D*, S*, R1, SOBREPRECIO, CONSTANCIA), la fuente de datos y el estado de cobertura declarado:
-- COBERTURA, PARCIAL (motivo = por que) o SIN_COBERTURA (motivo = que dato falta). Sin numeros: las cifras salen de
-- v_cobertura_regla y v_cobertura_irregularidad. La tabla y su justificacion estan en AUDITORIA_CRISIS.md §9: cambiar un
-- estado es una fila nueva con version mayor (ReplacingMergeTree(version), insert-mutation-avoid-update), nunca un UPDATE.
-- ORDER BY codigo: la vista lee el catalogo entero (pocas filas).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS tipos_irregularidad
(
    codigo   LowCardinality(String),
    orden    UInt8,
    nombre   String,
    reglas   Array(LowCardinality(String)),
    fuente   String,
    estado   Enum8('COBERTURA' = 1, 'PARCIAL' = 2, 'SIN_COBERTURA' = 3),
    motivo   String,
    version  UInt64
)
ENGINE = ReplacingMergeTree(version)
ORDER BY codigo;

INSERT INTO tipos_irregularidad (codigo, orden, nombre, reglas, fuente, estado, motivo, version)
SELECT codigo, orden, nombre, reglas, fuente, estado, motivo, 1
FROM values('codigo String, orden UInt8, nombre String, reglas Array(String), fuente String, estado String, motivo String',
    ('FRACCIONAMIENTO', 1, 'Fraccionamiento', ['A7', 'C1', 'D5'], 'SECOP II datos abiertos (jbjy-vk9h); facturas y asignaciones de la compuerta', 'COBERTURA',
     'Se mide en todos los contratos de urgencia y en todas las facturas de la compuerta. En contratación directa por urgencia no hay cuantía que evadir: es un indicador, no un incumplimiento (NORMATIVA §7.7).'),
    ('SOBREPRECIO', 2, 'Sobreprecio: precio unitario frente al precio de referencia del Gobierno', ['A14', 'SOBREPRECIO'], 'Acuerdo Marco de Ayudas Humanitarias 2026 (CCE); órdenes de la TVEC; facturas y precio techo de la compuerta', 'PARCIAL',
     'Los contratos de SECOP no traen ítems ni precios unitarios: A14 solo evalúa las líneas de la TVEC y de facturas que nombran un producto del Acuerdo Marco. No hay lista oficial de precios ni APU de la UNGRD, MinVivienda o INVÍAS para la obra del sismo (NORMATIVA §7.6, X5).'),
    ('MONTO_ATIPICO', 3, 'Monto atípico para lo que se compra', ['A9', 'A10', 'C4'], 'SECOP II datos abiertos; línea base pre-crisis por UNSPSC (v_linea_base_unspsc)', 'COBERTURA',
     'Compara el total del contrato con los de su mismo UNSPSC antes de la crisis, no precios unitarios. Solo contratos de urgencia, la población con que se calibró (ADR 0009).'),
    ('EXPERIENCIA', 4, 'Falta de experiencia', ['A15', 'A22', 'S3', 'S4'], 'Croma secop_profile; SECOP Integrado de datos abiertos (rpmr-utcd, proveedor_historial)', 'PARCIAL',
     'Compara el monto con su mayor contrato previo, no el objeto (UNSPSC) de esos contratos. Solo contratos de la crisis con persona jurídica: la persona natural no tiene NIT consultable (Ley 1581).'),
    ('CAPACIDAD', 5, 'Capacidad frente al patrimonio del registro mercantil', ['A17', 'A27', 'S9'], 'RUES por Croma (estados financieros de la renovación); compuerta al asignar (S9)', 'PARCIAL',
     'Solo contratistas verificados con Croma. El patrimonio es el del año fiscal anterior a la renovación: si el balance es viejo, el hallazgo queda como EVIDENCIA_VENCIDA y no suma (ADR 0025). Consorcios y uniones temporales no tienen matrícula.'),
    ('ANTECEDENTES', 6, 'Sanciones, antecedentes e investigaciones por incumplimiento', ['A11', 'A20', 'S8'], 'Croma: secop_sanctions_search, contraloria_fiscal_records y procuraduria_disciplinary_records (NIT y cédula del representante legal)', 'PARCIAL',
     'Solo contratistas verificados con Croma. Las investigaciones abiertas (A20) no tienen fuente. La inhabilidad por incumplimiento reiterado (Ley 1474 art. 90: multas e incumplimientos en tres años) no se cuenta: solo se ve la sanción en firme.'),
    ('VINCULOS', 7, 'Cartelización, vínculos y principales accionistas', ['A16', 'S5'], 'RUES (representantes); Supersociedades (socios de las vigiladas); SECOP (teléfono y domicilio)', 'PARCIAL',
     'Socios solo de sociedades vigiladas por Supersociedades; el registro de beneficiario final (RUB) no es consultable (Ley 2195 art. 13). No se comparan los oferentes de un mismo proceso: compartir representante no prueba colusión (NORMATIVA §7.6, X3).'),
    ('MATRICULA', 8, 'Matrícula mercantil y existencia', ['A12', 'A21', 'S1', 'S7'], 'RUES por Croma', 'PARCIAL',
     'Solo contratistas verificados con Croma. Organismos internacionales y entidades especiales no tienen matrícula mercantil: S7 los marca y es un falso positivo conocido.'),
    ('INSOLVENCIA', 9, 'Insolvencia', ['A28'], 'Supersociedades (procesos de la Ley 1116 de 2006)', 'PARCIAL',
     'Solo contratistas verificados con Croma. La reorganización no inhabilita para contratar: es un indicador.'),
    ('CONCENTRACION', 10, 'Concentración en un proveedor', ['A8', 'C2', 'S6'], 'SECOP II datos abiertos; asignaciones de la compuerta', 'COBERTURA',
     'Contratar directo con un mismo proveedor es legal: es un indicador de riesgo, no una falta.'),
    ('REGIMEN', 11, 'Régimen de contratación o urgencia mal usados', ['A18', 'A30', 'A24'], 'SECOP II datos abiertos (modalidad y justificación); v_contratos_std.regimen', 'PARCIAL',
     'A24 (art. 66 invocado sin recursos del FNGRD) no tiene fuente: SECOP no dice de qué fondo sale la plata. A30 se mide por entidad, no por contrato.'),
    ('CONEXIDAD', 12, 'Objeto sin conexidad con el sismo', ['A19', 'A6', 'A5'], 'Objeto del contrato en SECOP II; prioridad de A19 por Jev (OBSERVACION)', 'PARCIAL',
     'Solo lee el texto del objeto. La conexidad puede estar en los estudios previos, que no se ingestan.'),
    ('PLAZO', 13, 'Plazo o vigencia fuera del desastre', ['A3', 'A4'], 'SECOP II datos abiertos (fechas de firma y de fin)', 'COBERTURA',
     'Se mide en todos los contratos de urgencia de la crisis. El decreto de retorno a la normalidad puede mantener las normas especiales: A4 es un indicador.'),
    ('ADICIONES', 14, 'Adiciones y modificaciones', ['A1', 'A2', 'A25', 'C5'], 'Croma secop_modifications_search; SECOP II datos abiertos (facturado y pagado)', 'PARCIAL',
     'Las modificaciones se leyeron para una parte de los contratos (búsquedas por texto y por contrato) y el monto adicionado es una cota inferior. A25 (adición sin justificación publicada) no tiene fuente: los documentos del proceso no se leen.'),
    ('PAGOS_SIN_CONTRATO', 15, 'Pagos y procesos sin contrato publicado (FNGRD)', ['A23', 'A29'], 'Procesos de SECOP II (p6dx-8zbt) contra contratos (jbjy-vk9h); resoluciones de transferencia del FNGRD (ADR 0018)', 'PARCIAL',
     'No encontrar el contrato electrónico no prueba que no exista: puede estar como documento del proceso. La plata del sismo del FNGRD sale por transferencias a fondos territoriales, que se cuadran aparte (consultas 22 y 23); el gasto final de esos fondos no está en SECOP.'),
    ('CALIDAD_DATO', 16, 'Contrato publicado sin fecha o sin valor', ['A13'], 'SECOP II datos abiertos', 'COBERTURA',
     'Se mide en todos los contratos de la crisis. La calidad del histórico la mide la consulta 17.'),
    ('FACTURA_DUPLICADA', 17, 'Factura duplicada o contrato duplicado', ['D1', 'D2', 'D3', 'D4', 'C3'], 'Facturas de la compuerta (CUFE DIAN, NIT y número, hash del PDF); SECOP II (C3)', 'PARCIAL',
     'Cubre las facturas que pasan por la compuerta. Las facturas de los contratos de SECOP no son públicas: ahí solo se busca el contrato duplicado (C3).'),
    ('DOBLE_FINANCIACION', 18, 'Gasto duplicado entre actores', ['D6'], 'Asignaciones de la compuerta por actor', 'PARCIAL',
     'Solo entre los actores que registran en la compuerta; lo que cooperantes y privados gastan por fuera no se ve.'),
    ('ENTREGA', 19, 'Pago sin entrega comprobada', ['CONSTANCIA'], 'Constancias de recibido de la compuerta', 'PARCIAL',
     'En la compuerta no hay pago sin constancia de recibido. Para los contratos de SECOP no hay una fuente pública de la entrega.'),
    ('OBJETO_SOCIAL', 20, 'Objeto social (CIIU) ajeno a lo contratado', ['S2'], 'RUES por Croma (CIIU) contra el rubro sugerido por UNSPSC', 'PARCIAL',
     'Solo contratistas verificados con Croma.'),
    ('SEPARACION_FUNCIONES', 21, 'Misma persona solicita y aprueba, o recibe y paga', ['R1'], 'Libro de la compuerta (roles y firmas)', 'COBERTURA',
     'Dentro de la compuerta, siempre. Fuera de ella no hay fuente de quién firmó qué.'),
    ('CONTROL_FISCAL', 22, 'Urgencia sin envío a la Contraloría', ['A26'], 'Ninguna', 'SIN_COBERTURA',
     'No hay fuente pública que diga si el contrato de urgencia ordinaria se envió a la Contraloría (Ley 80 art. 43). Haría falta el registro de la Contraloría o el acto de urgencia publicado.'),
    ('ANTICIPO', 23, 'Anticipo mayor al 50 % o sin fiducia', [], 'Ninguna', 'SIN_COBERTURA',
     'Los datos abiertos de SECOP que se ingestan no traen el anticipo ni la fiducia (NORMATIVA §3.3).'),
    ('CONFLICTO_INTERES', 24, 'Conflicto de interés con funcionarios de la entidad', [], 'Ninguna', 'SIN_COBERTURA',
     'No se cruzan los funcionarios de la entidad (SIGEP, declaraciones de PEP) con los socios y representantes del contratista.'),
    ('CONTRATISTA_NO_IDENTIFICABLE', 25, 'Contratista no identificable', ['A31'], 'SECOP II datos abiertos (documento del proveedor)', 'PARCIAL',
     'Solo detecta el identificador ausente («No Definido», vacío, ceros) en los contratos de la crisis (ADR 0028). No verifica que un NIT bien formado exista ni que su dígito de verificación sea correcto, y los 33 contratos históricos sin identificador quedan fuera del puntaje (alcance CRISIS).'))
WHERE codigo NOT IN (SELECT codigo FROM tipos_irregularidad);

-- ADR 0029: CAPACIDAD suma A32 (persona natural con contrato de cuantia atipica). Version 2 del tipo, sin UPDATE; idempotente.
INSERT INTO tipos_irregularidad (codigo, orden, nombre, reglas, fuente, estado, motivo, version)
SELECT 'CAPACIDAD', 5, 'Capacidad frente al patrimonio del registro mercantil', ['A17', 'A27', 'A32', 'S9'],
       'RUES por Croma (estados financieros de la renovación); SECOP II datos abiertos (A32, cuantía de la persona natural); compuerta al asignar (S9)', 'PARCIAL',
       'Empresas: solo contratistas verificados con Croma. El patrimonio es el del año fiscal anterior a la renovación: si el balance es viejo, el hallazgo queda como EVIDENCIA_VENCIDA y no suma (ADR 0025). Consorcios y uniones temporales no tienen matrícula. Personas naturales: no se consultan (Ley 1581); A32 solo marca la cuantía atípica de su contrato, no mide su patrimonio (ADR 0029).',
       2
WHERE 'A32' NOT IN (SELECT arrayJoin(reglas) FROM tipos_irregularidad FINAL WHERE codigo = 'CAPACIDAD');

-- -----------------------------------------------------------------------------
-- v_cobertura_regla: cuantos hallazgos deja hoy cada regla del catalogo y sobre que universo, con el grano de la regla.
--   CONTRATO (A de contrato)  v_tasa_regla de la ultima corrida (periodo TODO), sobre todo el universo puntuado
--   LINEA_DE_COMPRA (A14)     hallazgos_precio de la ultima corrida, sobre las lineas del Acuerdo Marco evaluables
--   CONTRATO (C1-C5)          alertas de la pseudo-emergencia observacion, sobre los contratos de urgencia
--   CONTRATISTA (S1-S8)       proveedor_senales de la reputacion (emergencia auditoria), sobre los contratistas evaluados
--   ASIGNACION (S9, S10)      proveedor_senales de la compuerta, sobre las evaluaciones al asignar (sin SIMULACION)
--   FACTURA, EVENTO_LIBRO     alertas y rechazos de la compuerta (sin las emergencias SIMULACION)
--   PROCESO / ENTIDAD (A23, A29, A30): hallazgos NULL. Su grano no es un contrato y no se guardan por corrida: la API los
--   cuenta con db/queries/36 y 37 (web/lib/publico/datos.ts auditoriaCobertura).
-- tasa_pct = 100 x hallazgos / universo. aplicacion = aud_aplicacion_<regla>: una regla PENDIENTE (reservada, sin fuente) sale
-- con hallazgos y universo NULL, no con 0: no se evaluo, no es que nadie la incumpla.
-- Sin JOIN a parametros: escalares (query-join-consider-alternatives).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_cobertura_regla AS
WITH
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
    (SELECT CAST((groupArray(clave), groupArray(valor_txt)), 'Map(String, String)')
     FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3))) AS pt,
    (SELECT count() FROM v_score_contrato) AS u_contratos,
    (SELECT countIf(es_urgencia) FROM v_contratos_std) AS u_urgencia,
    (SELECT count() FROM facturas WHERE emergencia_id NOT IN (SELECT id FROM emergencias FINAL WHERE origen = 'SIMULACION')) AS u_facturas,
    (SELECT toDate(valor_txt) FROM parametros_vigentes(emergencia_id = 'auditoria', a_fecha = now64(3)) WHERE clave = 'hist_crisis_desde') AS desde,
    (SELECT count() FROM hallazgos_precio WHERE corrida_id = ultima) AS a14,
    (SELECT count() FROM v_lineas_amp
     WHERE medida_ok AND (origen = 'FACTURA' OR fecha >= desde)
       AND (producto, region) IN (SELECT item_catalogo, region FROM precios_referencia FINAL WHERE fuente = 'CCE_AMP_2026')
       AND region IN (SELECT departamento FROM amp_region_departamento FINAL WHERE acuerdo = 'CCE_AMP_2026')) AS u_a14,
    sim AS (SELECT id FROM emergencias FINAL WHERE origen = 'SIMULACION'),
    r AS (SELECT DISTINCT toString(arrayJoin(reglas)) AS regla FROM tipos_irregularidad FINAL),
    tasa AS (SELECT regla, contratos, con_puntos, evidencia_vencida FROM v_tasa_regla WHERE periodo = 'TODO'),
    obs AS (SELECT regla, uniqExact(entidad_id) AS n FROM alertas FINAL WHERE emergencia_id = 'observacion' GROUP BY regla),
    lib AS (SELECT regla, uniqExact((emergencia_id, entidad_id)) AS n FROM alertas FINAL
            WHERE emergencia_id NOT IN ('observacion', 'auditoria') AND emergencia_id NOT IN (SELECT id FROM sim) GROUP BY regla),
    rech AS (SELECT regla, count() AS n FROM eventos_libro WHERE tipo = 'RECHAZO' AND emergencia_id NOT IN (SELECT id FROM sim) GROUP BY regla),
    sa AS (SELECT toString(codigo) AS regla, uniqExactIf(nit, disparada = 1) AS n, uniqExact(nit) AS u FROM proveedor_senales
           WHERE emergencia_id = 'auditoria' GROUP BY regla),
    sc AS (SELECT toString(codigo) AS regla, uniqExactIf(evaluacion_id, disparada = 1) AS n, uniqExact(evaluacion_id) AS u FROM proveedor_senales
           WHERE emergencia_id != 'auditoria' AND emergencia_id NOT IN (SELECT id FROM sim) GROUP BY regla)
SELECT
    r.regla AS regla,
    multiIf(r.regla = 'A14', 'LINEA_DE_COMPRA', r.regla = 'A23', 'PROCESO', r.regla IN ('A29', 'A30'), 'ENTIDAD',
            match(r.regla, '^[AC][0-9]+$'), 'CONTRATO', r.regla IN ('S9', 'S10'), 'ASIGNACION', match(r.regla, '^S[0-9]+$'), 'CONTRATISTA',
            match(r.regla, '^D[0-9]+$') OR r.regla = 'SOBREPRECIO', 'FACTURA', 'EVENTO_LIBRO') AS grano,
    if(startsWith(r.regla, 'A'), pt[concat('aud_aplicacion_', r.regla)], '') AS aplicacion,
    CAST(multiIf(grano IN ('PROCESO', 'ENTIDAD') OR aplicacion = 'PENDIENTE', NULL, r.regla = 'A14', a14, startsWith(r.regla, 'A'), tasa.contratos,
                 match(r.regla, '^C[0-9]+$'), obs.n, grano = 'CONTRATISTA', sa.n, grano = 'ASIGNACION', sc.n,
                 r.regla = 'CONSTANCIA', rech.n, lib.n), 'Nullable(UInt64)') AS hallazgos,
    CAST(multiIf(grano IN ('PROCESO', 'ENTIDAD', 'EVENTO_LIBRO') OR aplicacion = 'PENDIENTE', NULL, r.regla = 'A14', u_a14,
                 startsWith(r.regla, 'A'), u_contratos, match(r.regla, '^C[0-9]+$'), u_urgencia, grano = 'CONTRATISTA', sa.u, grano = 'ASIGNACION', sc.u, u_facturas), 'Nullable(UInt64)') AS universo,
    if(universo > 0, round(100 * hallazgos / universo, 2), NULL) AS tasa_pct,
    CAST(if(grano = 'CONTRATO' AND startsWith(r.regla, 'A') AND aplicacion != 'PENDIENTE', tasa.con_puntos, NULL), 'Nullable(UInt64)') AS con_puntos,
    CAST(if(grano = 'CONTRATO' AND startsWith(r.regla, 'A') AND aplicacion != 'PENDIENTE', tasa.evidencia_vencida, NULL), 'Nullable(UInt64)') AS evidencia_vencida,
    multiIf(r.regla = 'A14', 'hallazgos_precio', r.regla IN ('A23', 'A29'), 'db/queries/36_publicidad_entidades.sql',
            r.regla = 'A30', 'db/queries/37_urgencia_nomina_entidades.sql', aplicacion = 'PENDIENTE', 'ninguna: regla reservada sin fuente',
            startsWith(r.regla, 'A'), 'hallazgos_contrato (v_tasa_regla)', match(r.regla, '^C[0-9]+$'), 'alertas (observacion)', grano = 'CONTRATISTA', 'proveedor_senales (auditoria, Croma)',
            grano = 'ASIGNACION', 'proveedor_senales (compuerta)', r.regla = 'CONSTANCIA', 'eventos_libro (RECHAZO)',
            'alertas (compuerta)') AS fuente_conteo,
    ultima AS corrida_id
FROM r
LEFT JOIN tasa ON tasa.regla = r.regla
LEFT JOIN obs ON obs.regla = r.regla
LEFT JOIN lib ON lib.regla = r.regla
LEFT JOIN rech ON rech.regla = r.regla
LEFT JOIN sa ON sa.regla = r.regla
LEFT JOIN sc ON sc.regla = r.regla;

-- -----------------------------------------------------------------------------
-- v_cobertura_irregularidad: una fila por tipo de irregularidad (tipos_irregularidad) con su estado de cobertura y, si
-- alguna de sus reglas es de grano contrato (A de contrato en la ultima corrida, C1-C5), cuantos contratos distintos marca
-- al menos una de ellas, cuantos suman puntos, su valor en COP y la tasa sobre todo el universo puntuado. contratos = NULL
-- si ninguna regla del tipo es de grano contrato o todas estan PENDIENTE (el detalle por regla esta en v_cobertura_regla).
-- Sin PII: solo conteos.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_cobertura_irregularidad AS
WITH
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
    (SELECT count() FROM v_score_contrato) AS u_contratos,
    (SELECT groupArray(regla) FROM v_cobertura_regla WHERE grano = 'CONTRATO' AND aplicacion != 'PENDIENTE') AS de_contrato,
    t AS (SELECT codigo, orden, nombre, arrayMap(x -> toString(x), reglas) AS reglas, fuente, toString(estado) AS estado, motivo
          FROM tipos_irregularidad FINAL),
    m AS (SELECT regla, id_contrato, puntos > 0 AS suma FROM hallazgos_contrato WHERE corrida_id = ultima
          UNION ALL
          SELECT regla, entidad_id, 0 FROM alertas FINAL WHERE emergencia_id = 'observacion' AND entidad_tipo = 'CONTRATO'),
    k AS (SELECT x.codigo AS codigo, count() AS contratos, countIf(x.suma) AS con_puntos, sum(c.valor) AS valor
          FROM (SELECT t.codigo AS codigo, m.id_contrato AS id_contrato, max(m.suma) AS suma
                FROM t ARRAY JOIN t.reglas AS regla INNER JOIN m ON m.regla = regla GROUP BY codigo, id_contrato) AS x
          INNER JOIN (SELECT id_contrato, valor FROM v_score_contrato) AS c ON c.id_contrato = x.id_contrato
          GROUP BY x.codigo)
SELECT
    t.orden AS orden, t.codigo AS codigo, t.nombre AS nombre, t.reglas AS reglas, t.fuente AS fuente, t.estado AS estado, t.motivo AS motivo,
    hasAny(t.reglas, de_contrato) AS mide_contratos,
    CAST(if(mide_contratos, ifNull(k.contratos, 0), NULL), 'Nullable(UInt64)') AS contratos,
    CAST(if(mide_contratos, ifNull(k.con_puntos, 0), NULL), 'Nullable(UInt64)') AS con_puntos,
    CAST(if(mide_contratos, toInt64(ifNull(k.valor, 0)), NULL), 'Nullable(Int64)') AS valor_cop,
    CAST(if(mide_contratos, u_contratos, NULL), 'Nullable(UInt64)') AS universo,
    if(mide_contratos AND u_contratos > 0, round(100 * contratos / u_contratos, 2), NULL) AS tasa_pct,
    ultima AS corrida_id
FROM t
LEFT JOIN k ON k.codigo = t.codigo
SETTINGS join_use_nulls = 1;

-- -----------------------------------------------------------------------------
-- v_auditoria_destilado: el embudo de la ultima corrida, de lo ingestado a lo que la compuerta frena, con contratos y valor en
-- COP en total y por periodo (CRISIS, PRE_CRISIS). grupo EMBUDO: cada etapa es un filtro sobre la anterior, salvo la ultima
-- (S10), que no depende de CRITICO: son los contratos con nivel >= gate_historial_nivel_min, o con una regla de
-- gate_historial_reglas_firma (A32, ADR 0033), que la compuerta citaria al asignarle a ese contratista (ADR 0026). grupo SIN_REVISAR: lo que no es limpio ni sucio porque no se reviso (no evaluado,
-- contratista sin verificar con Croma, persona natural sin NIT consultable) o porque la evidencia vencio (ADR 0025).
-- La etapa 1 lee contratos_observados (antes de estandarizar no hay periodo: sus columnas por periodo son NULL).
-- Mismas reglas de nivel que v_score_contrato; un gate_historial_nivel_min desconocido cuenta como BAJO (falla cerrado, igual
-- que db/queries/45). Sin PII: solo conteos y sumas.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_auditoria_destilado AS
WITH
    (SELECT argMax(corrida_id, ts) FROM auditoria_corridas) AS ultima,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = '*', a_fecha = now64(3)) WHERE clave = 'gate_historial_nivel_min') AS p_gate,
    ['SIN_HALLAZGOS', 'BAJO', 'MEDIO', 'ALTO', 'CRITICO'] AS orden_nivel,
    if(indexOf(orden_nivel, p_gate) = 0, 2, indexOf(orden_nivel, p_gate)) AS p_rango,
    arrayFilter(x -> x != '', splitByRegexp('[,; ]+', upper(ifNull((SELECT valor_txt FROM parametros_vigentes(emergencia_id = '*', a_fecha = now64(3))
        WHERE clave = 'gate_historial_reglas_firma'), '')))) AS p_reglas_firma,
    (SELECT groupUniqArray(id_contrato) FROM hallazgos_contrato WHERE corrida_id = ultima AND aplicacion = 'EVIDENCIA_VENCIDA') AS vencidos
SELECT orden, clave, etapa, grupo, contratos, valor_cop, contratos_crisis, valor_crisis_cop, contratos_pre, valor_pre_cop, ultima AS corrida_id
FROM
(
    SELECT toUInt8(1) AS orden, 'INGESTADO' AS clave, 'Contratos de SECOP II ingestados' AS etapa, 'EMBUDO' AS grupo,
           count() AS contratos, toInt64(sum(valor)) AS valor_cop,
           CAST(NULL, 'Nullable(UInt64)') AS contratos_crisis, CAST(NULL, 'Nullable(Int64)') AS valor_crisis_cop,
           CAST(NULL, 'Nullable(UInt64)') AS contratos_pre, CAST(NULL, 'Nullable(Int64)') AS valor_pre_cop
    FROM contratos_observados FINAL
    UNION ALL
    SELECT 2, 'ESTANDARIZADO', 'Estandarizados (v_contratos_std: entidad, NIT, régimen y periodo)', 'EMBUDO',
           count(), toInt64(sum(valor)), countIf(periodo = 'CRISIS'), toInt64(sumIf(valor, periodo = 'CRISIS')),
           countIf(periodo = 'PRE_CRISIS'), toInt64(sumIf(valor, periodo = 'PRE_CRISIS'))
    FROM v_contratos_std
    UNION ALL
    SELECT e.1, e.2, e.3, e.4,
           countIf(e.5), toInt64(sumIf(valor, e.5)), countIf(e.5 AND periodo = 'CRISIS'), toInt64(sumIf(valor, e.5 AND periodo = 'CRISIS')),
           countIf(e.5 AND periodo = 'PRE_CRISIS'), toInt64(sumIf(valor, e.5 AND periodo = 'PRE_CRISIS'))
    FROM
    (
        SELECT periodo, valor, arrayJoin([
            (toUInt8(3), 'EVALUADO', 'Evaluados en la última corrida', 'EMBUDO', evaluado = 1),
            (4, 'CON_HALLAZGOS', 'Con al menos un hallazgo que suma puntos', 'EMBUDO', evaluado = 1 AND score > 0),
            (5, 'MEDIO_O_MAS', 'Nivel MEDIO o más', 'EMBUDO', evaluado = 1 AND indexOf(orden_nivel, nivel) >= 3),
            (6, 'ALTO_O_MAS', 'Nivel ALTO o más', 'EMBUDO', evaluado = 1 AND indexOf(orden_nivel, nivel) >= 4),
            (7, 'CRITICO', 'Nivel CRÍTICO: prioridad de revisión alta', 'EMBUDO', evaluado = 1 AND nivel = 'CRITICO'),
            (8, 'COMPUERTA_S10', concat('En la compuerta: nivel ', p_gate, ' o más',
                if(empty(p_reglas_firma), '', concat(' o regla ', arrayStringConcat(p_reglas_firma, ', '))), ', S10 pide segunda firma al asignar'), 'EMBUDO',
                evaluado = 1 AND proveedor_id != '' AND (indexOf(orden_nivel, nivel) >= p_rango OR hasAny(reglas, p_reglas_firma))),
            (10, 'NO_EVALUADO', 'Ingestados después de la corrida: sin evaluar', 'SIN_REVISAR', evaluado = 0),
            (11, 'NO_AUDITADO', 'Contratista sin verificar con Croma (NO_AUDITADO): sus reglas de contratista no se corrieron', 'SIN_REVISAR',
                cobertura_contratista = 'NO_AUDITADO'),
            (12, 'NO_AUDITADO_PN', 'De ellos, persona natural: sin NIT consultable (Ley 1581)', 'SIN_REVISAR',
                cobertura_contratista = 'NO_AUDITADO' AND persona_natural_efectiva = 1),
            (13, 'EVIDENCIA_VENCIDA', 'Con evidencia vencida (EVIDENCIA_VENCIDA): hallazgo visible que no suma', 'SIN_REVISAR', has(vencidos, id_contrato))
        ]) AS e
        FROM v_score_contrato
    )
    GROUP BY e.1, e.2, e.3, e.4
)
ORDER BY orden;

-- =============================================================================
-- Ley 1581 en la compuerta en vivo (ADR 0024, PARAMETROS §18). Misma definicion que v_contratos_std (pn_efectiva) aplicada a
-- la tabla de proveedores: /api/v1/emergencias/{id}/proveedores, /proveedores, el libro y las alertas publicas no muestran el
-- documento ni el nombre de una persona natural efectiva. La tabla proveedores guarda el dato crudo (uso interno: compuerta,
-- PQR, validacion).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- v_proveedores_publico: proveedores FINAL con nit y razon_social ocultos si es persona natural efectiva. nit_interno solo
-- sirve para cruzar con proveedor_senales en el servidor; la API no lo proyecta (web/lib/publico/redaccion.ts).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_proveedores_publico AS
WITH
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_documento_patron') AS p_pn_doc,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_empresa_patron') AS p_pn_nit,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron') AS p_pn_razon
SELECT
    p.emergencia_id AS emergencia_id, p.nit AS nit_interno,
    pn_efectiva(toUInt8(startsWith(p.nit, 'PN-')), p.nit, p.razon_social, p_pn_doc, p_pn_nit, p_pn_razon) AS persona_natural_efectiva,
    if(persona_natural_efectiva = 1, '', p.nit) AS nit,
    if(persona_natural_efectiva = 1, 'Persona natural', p.razon_social) AS razon_social,
    toString(p.estado) AS estado, p.score AS score, p.fecha_matricula AS fecha_matricula, p.ciiu AS ciiu, p.municipio_dane AS municipio_dane,
    p.estado_rues AS estado_rues, p.ultimo_anio_renovado AS ultimo_anio_renovado, p.fecha_inscripcion AS fecha_inscripcion,
    p.inscripcion_tardia AS inscripcion_tardia
FROM proveedores AS p FINAL;

-- -----------------------------------------------------------------------------
-- v_pn_efectiva_documentos: documentos (y nombre, si se conoce) de personas naturales efectivas que pueden aparecer en un texto
-- publico de la compuerta (motivo del libro, detalle de alerta, S5). Fuentes: proveedores y los proveedor_nit del libro que
-- no estan en proveedores (sin nombre: con forma de cedula y sin NIT de empresa, se oculta). Sin los PN-<hash>: ya son
-- seudonimos (pn_efectiva con pn = 0 no los toma). web/lib/publico/redaccion.ts (ocultarPN) cambia cada documento y nombre por «el contratista».
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW v_pn_efectiva_documentos AS
WITH
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_documento_patron') AS p_pn_doc,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_nit_empresa_patron') AS p_pn_nit,
    (SELECT valor_txt FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'pub_pn_razon_social_patron') AS p_pn_razon
SELECT documento, max(nombre) AS nombre
FROM
(
    SELECT nit AS documento, razon_social AS nombre
    FROM proveedores FINAL
    WHERE pn_efectiva(0, nit, razon_social, p_pn_doc, p_pn_nit, p_pn_razon) = 1
    UNION ALL
    SELECT DISTINCT proveedor_nit AS documento, '' AS nombre
    FROM eventos_libro
    WHERE proveedor_nit != '' AND proveedor_nit NOT IN (SELECT nit FROM proveedores FINAL)
      AND pn_efectiva(0, proveedor_nit, '', p_pn_doc, p_pn_nit, p_pn_razon) = 1
)
GROUP BY documento;

-- empresas_registro: inscripción de proveedores y contratistas con RUT y Cámara de Comercio (obligatorios). Una fila por
-- NIT; cada revisión es una versión nueva. Los datos personales de los terceros (documento completo) van en personas_pii;
-- aquí solo el nombre, el rol en la empresa, el documento enmascarado y su resultado de antecedentes.
CREATE TABLE IF NOT EXISTS empresas_registro
(
    id                  String,
    tipo                Enum8('PROVEEDOR' = 1, 'CONTRATISTA' = 2),
    nit                 String,
    dv                  String DEFAULT '',
    razon_social        String,
    fecha_constitucion  Nullable(Date),
    antiguedad_dias     Int32 DEFAULT 0,
    ciiu                LowCardinality(String) DEFAULT '',
    actividad           String DEFAULT '',
    municipio           String DEFAULT '',
    direccion           String DEFAULT '',
    estado_matricula    LowCardinality(String) DEFAULT '',
    estado              Enum8('EN_REVISION' = 1, 'CON_ALERTA' = 2, 'INVALIDA' = 3, 'HABILITADA' = 4, 'RECHAZADA' = 5),
    motivos             Array(String),
    terceros            String DEFAULT '',
    antecedentes        String DEFAULT '',
    extraccion          String DEFAULT '',
    rut_sha256          String DEFAULT '',
    camara_sha256       String DEFAULT '',
    usuario_id          String DEFAULT '',
    contacto_pii_id     String DEFAULT '',
    revisor             String DEFAULT '',
    justificacion       String DEFAULT '',
    version             UInt64,
    usuario             String DEFAULT '',
    ts                  DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- Subrubros de cada rubro (texto que describe que cubre). Cambiar el texto es una version nueva del rubro.
ALTER TABLE rubros ADD COLUMN IF NOT EXISTS subrubros String DEFAULT '';

-- proyectos: lo que un contratista radica ante las entidades validadoras. Cada cambio de estado, urgencia, excepcion
-- o asignacion de validador es una version nueva (ReplacingMergeTree(version)) y deja su evento en proyecto_eventos.
-- bloqueos: reglas automaticas que lo retienen (empresa no habilitada, sin cupo, CUFE duplicado, sanciones). Un solo
-- validador no los levanta.
CREATE TABLE IF NOT EXISTS proyectos
(
    id                  String,
    emergencia_id       LowCardinality(String),
    contratista         String,
    empresa_nit         String,
    razon_social        String,
    nombre              String,
    objeto              String,
    rubro               LowCardinality(String),
    municipio_dane      LowCardinality(String) DEFAULT '',
    monto               Int64,
    estado              Enum8('RADICADO' = 1, 'EN_REVISION' = 2, 'OBSERVADO' = 3, 'APROBADO' = 4, 'EN_EJECUCION' = 5,
                              'FINALIZADO' = 6, 'PAGO_AUTORIZADO' = 7, 'CERRADO' = 8, 'BLOQUEADO' = 9, 'RECHAZADO' = 10),
    urgente             UInt8 DEFAULT 0,
    urgencia_motivo     String DEFAULT '',
    validador           String DEFAULT '',
    asignacion_motivo   String DEFAULT '',
    excepcion           Enum8('NINGUNA' = 0, 'SOLICITADA' = 1, 'APROBADA' = 2, 'NEGADA' = 3) DEFAULT 'NINGUNA',
    excepcion_motivo    String DEFAULT '',
    excepcion_firmas    Array(String),
    bloqueos            Array(String),
    documento_sha256    String DEFAULT '',
    documento_nombre    String DEFAULT '',
    version             UInt64,
    usuario             String,
    ts                  DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_proy_monto CHECK monto > 0
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- proyecto_eventos: registro inmutable de toda decision sobre un proyecto (append-only, MergeTree plano). Cada fila
-- encadena su hash con el anterior del registro: reescribir una fila rompe la cadena y la huella diaria publicada.
CREATE TABLE IF NOT EXISTS proyecto_eventos
(
    id                  String,
    proyecto_id         String,
    emergencia_id       LowCardinality(String),
    tipo                LowCardinality(String),
    de_estado           LowCardinality(String) DEFAULT '',
    a_estado            LowCardinality(String) DEFAULT '',
    usuario             String,
    entidad             LowCardinality(String) DEFAULT '',
    firmas              Array(String),
    justificacion       String,
    evidencia           String DEFAULT '',
    detalle             String DEFAULT '',
    hash_anterior       String,
    hash                String,
    ts                  DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_pe_justificacion CHECK justificacion != '' AND usuario != ''
)
ENGINE = MergeTree
ORDER BY (ts, id);

-- apelaciones: el contratista (sobre su proyecto) o el ciudadano (sobre su reporte) pide segunda instancia ante
-- Contraloria, Procuraduria o veeduria. Cada paso es una version nueva.
CREATE TABLE IF NOT EXISTS apelaciones
(
    id                  String,
    emergencia_id       LowCardinality(String),
    objeto_tipo         Enum8('PROYECTO' = 1, 'REPORTE' = 2),
    objeto_id           String,
    origen              Enum8('CONTRATISTA' = 1, 'CIUDADANO' = 2),
    solicitante         String,
    instancia           Enum8('CONTRALORIA' = 1, 'PROCURADURIA' = 2, 'VEEDURIA' = 3),
    motivo              String,
    estado              Enum8('RADICADA' = 1, 'CONFIRMA' = 2, 'REVOCA' = 3),
    decision_apelada    String DEFAULT '',
    resolucion          String DEFAULT '',
    resuelve            String DEFAULT '',
    version             UInt64,
    ts                  DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- Cedula de cada validador (Ley 1581: solo en personas_pii) para el conflicto de interes automatico contra los
-- vinculados de la empresa contratista. Documentos sinteticos.
INSERT INTO personas_pii (id, relacion, tipo_documento, documento, nombre, finalidad, version)
SELECT id, 'VALIDADOR', 'CC', documento, nombre, 'conflicto de interes de validadores', 1
FROM values('id String, documento String, nombre String',
    ('validador:coord1', '80111001', 'Luis Coordinador'), ('validador:coord2', '80111002', 'Ana Coordinadora'),
    ('validador:aprob1', '80111003', 'Maria Aprobadora'), ('validador:aprob2', '80111004', 'Pedro Aprobador'),
    ('validador:compras1', '80111005', 'Carla Compras'), ('validador:compras2', '14555321', 'Jorge Compras'),
    ('validador:receptor1', '80111007', 'Diego Receptor'), ('validador:pagador1', '80111008', 'Elena Pagadora'),
    ('validador:super1', '80111009', 'Sofia Supervisora'), ('validador:comunica1', '80111010', 'Camila Comunicaciones'),
    ('validador:control1', '80111011', 'Clara Contraloria'))
WHERE id NOT IN (SELECT id FROM personas_pii);

-- Ciudadania estricta (PARAMETROS §25): identidad cruzada con Registraduria (cedula vigente) y Procuraduria (nombre),
-- dispositivo y red como HMAC (nunca la IP en claro), y reportes con gravedad, origen y confirmaciones independientes.
ALTER TABLE ciudadanos ADD COLUMN IF NOT EXISTS identidad Enum8('SIN_VERIFICAR' = 0, 'VERIFICADA' = 1, 'RECHAZADA' = 2) DEFAULT 'SIN_VERIFICAR';
ALTER TABLE ciudadanos ADD COLUMN IF NOT EXISTS identidad_fuente String DEFAULT '';
ALTER TABLE ciudadanos ADD COLUMN IF NOT EXISTS dispositivo String DEFAULT '';
ALTER TABLE ciudadanos ADD COLUMN IF NOT EXISTS red String DEFAULT '';
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS gravedad Enum8('NORMAL' = 1, 'GRAVE' = 2) DEFAULT 'NORMAL';
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS dispositivo String DEFAULT '';
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS red String DEFAULT '';
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS confirmaciones Array(String) DEFAULT [];
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS falso UInt8 DEFAULT 0;
ALTER TABLE reportes_ciudadanos ADD COLUMN IF NOT EXISTS distancia_km Nullable(Float64);

-- pqrs: peticiones, quejas, reclamos, sugerencias y denuncias de cualquier persona, con o sin cuenta (Ley 1755 de 2015).
-- La contesta la entidad destinataria dentro de pqrs_plazo_dias habiles. Cada paso es una version nueva; el contacto
-- (si lo dejo) va en personas_pii. hash encadena con la PQRS anterior: el radicado es el comprobante.
CREATE TABLE IF NOT EXISTS pqrs
(
    id                String,
    radicado          String,
    emergencia_id     LowCardinality(String) DEFAULT '',
    tipo              Enum8('PETICION' = 1, 'QUEJA' = 2, 'RECLAMO' = 3, 'SUGERENCIA' = 4, 'DENUNCIA' = 5),
    entidad           LowCardinality(String),
    objetivo          String DEFAULT '',
    asunto            String,
    descripcion       String,
    anonima           UInt8 DEFAULT 0,
    ciudadano_id      String DEFAULT '',
    contacto_pii_id   String DEFAULT '',
    adjunto_nombre    String DEFAULT '',
    adjunto_sha256    String DEFAULT '',
    estado            Enum8('RADICADA' = 1, 'EN_TRAMITE' = 2, 'RESPONDIDA' = 3, 'TRASLADADA' = 4),
    vence             Date,
    respuesta         String DEFAULT '',
    responde          String DEFAULT '',
    traslado_a        String DEFAULT '',
    hash              String,
    hash_anterior     String,
    radicada_ts       DateTime64(3, 'UTC'),
    version           UInt64,
    ts                DateTime64(3, 'UTC') DEFAULT now64(3),
    CONSTRAINT c_pqrs_texto CHECK asunto != '' AND descripcion != ''
)
ENGINE = ReplacingMergeTree(version)
ORDER BY id;

-- Las vistas fijan sus columnas al crearse: se recrean despues de agregar columnas a la tabla.
CREATE OR REPLACE VIEW ciudadanos_vigentes AS
SELECT * FROM (SELECT * FROM ciudadanos ORDER BY id, version DESC) LIMIT 1 BY id;

CREATE OR REPLACE VIEW reportes_vigentes AS
SELECT * FROM (SELECT * FROM reportes_ciudadanos ORDER BY id, version DESC) LIMIT 1 BY id;

CREATE OR REPLACE VIEW pqrs_vigentes AS
SELECT * FROM (SELECT * FROM pqrs ORDER BY id, version DESC) LIMIT 1 BY id;

-- -----------------------------------------------------------------------------
-- Vigía de prensa (PARAMETROS §27). Una vez al día, por emergencia, busca en prensa (Claude con búsqueda web) noticias
-- sobre los hallazgos objetivos del libro (rechazos, alertas que bloquean, reportes ciudadanos confirmados). Solo
-- guarda noticias cuya URL salió de la búsqueda. Si respaldan el hallazgo: alerta PRENSA y borrador de PQR; nada se
-- publica ni se radica solo. Append-only: cada búsqueda es una fila.
CREATE TABLE IF NOT EXISTS noticias_hallazgo
(
    id              String,
    emergencia_id   LowCardinality(String),
    origen          Enum8('RECHAZO' = 1, 'ALERTA' = 2, 'REPORTE' = 3),
    origen_id       String,
    consulta        String,                               -- hechos (JSON) que se le dieron al buscador
    noticias        String,                               -- JSON: [{titulo, url, medio, fecha, resumen, relacion}]
    relacion        Enum8('RESPALDA' = 1, 'CONTEXTO' = 2, 'SIN_NOTICIAS' = 3, 'ERROR' = 4),
    conclusion      String DEFAULT '',
    alerta_id       String DEFAULT '',
    pqr_id          String DEFAULT '',
    pildora_id      String DEFAULT '',
    modelo          LowCardinality(String) DEFAULT '',
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, origen_id, ts);

CREATE TABLE IF NOT EXISTS vigia_corridas
(
    emergencia_id   LowCardinality(String),
    fecha           Date,                                 -- día de Colombia
    hallazgos       UInt16,
    con_noticias    UInt16,
    denuncias       UInt16,
    pildoras        UInt16,
    resultado       String,
    ts              DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = MergeTree
ORDER BY (emergencia_id, fecha, ts);

INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Float64, valor_txt String, unidad String, seccion String',
    ('vigia_hallazgos_dia', 3, '', 'hallazgos', '§27'),
    ('vigia_ventana_dias', 30, '', 'dias', '§27'),
    ('vigia_busquedas_max', 5, '', 'busquedas', '§27'),
    ('vigia_noticias_dias', 365, '', 'dias', '§27'),
    ('vigia_hora', 6, '', 'hora', '§27'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

-- -----------------------------------------------------------------------------
-- Contratos de Bogota para la ciudadania (ADR 0038, PARAMETROS §28): todos los contratos de las entidades del Distrito que
-- publica SECOP II, no solo los de urgencia manifiesta. Tabla aparte de contratos_observados a proposito: la linea base, los
-- agentes C1-C5 y el score de auditoria estan calibrados con contratos de emergencia y no deben mezclarse con los ordinarios.
-- Ley 1581 (ADR 0024): si el contratista es una persona, no se guarda ni su documento ni su nombre (tampoco un hash).
-- ReplacingMergeTree por id_contrato: reingestar actualiza estado y pagos sin duplicar. ~40.000 filas: sin particiones.
-- -----------------------------------------------------------------------------
INSERT INTO parametros (emergencia_id, clave, valor_num, valor_txt, unidad, version, vigente_desde, usuario, motivo, fuente)
SELECT '*', clave, valor_num, valor_txt, unidad, 1, toDateTime64('1970-01-01 00:00:01', 3, 'UTC'), 'sistema',
       'Valor por defecto de docs/PARAMETROS.md', concat('PARAMETROS.md ', seccion)
FROM values('clave String, valor_num Decimal(18, 6), valor_txt String, unidad String, seccion String',
    ('bog_ventana_dias', 180, '', 'dias', '§28'),
    ('bog_entidad_patron', 0, 'distrit|bogota|alcaldia local|desarrollo local|subred integrada|transmilenio|idrd|idep$|uaecd|idiger|idipron|caja de la vivienda popular|canal capital|jardin botanico jose celestino|instituto de desarrollo urbano|especial de servicios publicos|rehabilitacion y mantenimiento vial|gilberto alzate|terminal de transporte|cesantias y pensiones|gestion administrativa y tecnica|colegio| ied$', 'regex', '§28'),
    ('bog_entidad_excluye_patron', 0, 'cundinamarca|inpec', 'regex', '§28'))
WHERE clave NOT IN (SELECT clave FROM parametros WHERE emergencia_id = '*' AND version = 1);

CREATE TABLE IF NOT EXISTS contratos_bogota
(
    id_contrato         String,
    entidad             String,
    sector              LowCardinality(String),
    estado_contrato     LowCardinality(String),
    tipo_de_contrato    LowCardinality(String),
    modalidad           LowCardinality(String),
    objeto              String,
    fecha_firma         DateTime64(3, 'UTC'),
    fecha_fin           Nullable(DateTime64(3, 'UTC')),
    persona_natural     UInt8,
    proveedor           String,                                -- 'Persona natural' si persona_natural = 1
    proveedor_nit       String,                                -- '' si persona_natural = 1
    valor               Int64,                                 -- COP
    valor_pagado        Int64,                                 -- COP, lo que la entidad reporto en SECOP
    url                 String,
    ingestado_ts        DateTime64(3, 'UTC') DEFAULT now64(3)
)
ENGINE = ReplacingMergeTree(ingestado_ts)
ORDER BY id_contrato;

-- v_contratos_bogota: lo que lee /bogota. Agrega tema (en que se gasta) y localidad (solo alcaldias y fondos de desarrollo
-- local: es la localidad que contrata; SECOP no dice en que barrio se ejecuta). Solo los ultimos bog_ventana_dias.
CREATE OR REPLACE VIEW v_contratos_bogota AS
WITH
    (SELECT toUInt32(valor_num) FROM parametros_vigentes(emergencia_id = 'historico', a_fecha = now64(3)) WHERE clave = 'bog_ventana_dias') AS p_dias,
    trimBoth(replaceRegexpAll(lower(replaceRegexpAll(normalizeUTF8NFD(c.entidad), '\\p{Mn}', '')), '[^a-z]+', ' ')) AS ent
SELECT c.*,
    if(match(ent, 'alcaldia local|desarrollo local'),
       tupleElement(arrayFirst(l -> position(ent, l.1) > 0,
         [('usaquen', 'Usaquén'), ('chapinero', 'Chapinero'), ('santa fe', 'Santa Fe'), ('san cristobal', 'San Cristóbal'), ('usme', 'Usme'),
          ('tunjuelito', 'Tunjuelito'), ('bosa', 'Bosa'), ('kennedy', 'Kennedy'), ('fontibon', 'Fontibón'), ('engativa', 'Engativá'),
          ('suba', 'Suba'), ('barrios unidos', 'Barrios Unidos'), ('teusaquillo', 'Teusaquillo'), ('martires', 'Los Mártires'),
          ('antonio narino', 'Antonio Nariño'), ('puente aranda', 'Puente Aranda'), ('candelaria', 'La Candelaria'),
          ('rafael uribe', 'Rafael Uribe Uribe'), ('ciudad bolivar', 'Ciudad Bolívar'), ('sumapaz', 'Sumapaz')]), 2), '') AS localidad,
    multiIf(
        localidad != '', 'Barrios y localidades',
        match(ent, 'colegio|secretaria de educacion| ied$|^idep$') OR startsWith(c.sector, 'Educaci'), 'Educación',
        startsWith(c.sector, 'Inclusi') OR match(ent, 'idipron|secretaria distrital de la mujer'), 'Ayuda social',
        match(ent, 'bienestar animal'), 'Ambiente, aseo y alumbrado',
        match(ent, 'bomberos|idiger'), 'Seguridad y emergencias',
        match(ent, 'gestion administrativa y tecnica'), 'Administración de la ciudad',
        startsWith(c.sector, 'Salud'), 'Salud',
        match(ent, 'instituto de desarrollo urbano|mantenimiento vial|transmilenio|metro de bogota|terminal de transporte') OR c.sector = 'Transporte', 'Vías y transporte',
        c.sector IN ('Cultura', 'deportes'), 'Cultura, deporte y parques',
        startsWith(c.sector, 'Ambiente') OR match(ent, 'especial de servicios publicos'), 'Ambiente, aseo y alumbrado',
        startsWith(c.sector, 'Vivienda'), 'Vivienda',
        c.sector IN ('defensa', 'interior', 'Ley de Justicia'), 'Seguridad y emergencias',
        c.sector IN ('Industria', 'agricultura'), 'Empleo y negocios',
        'Administración de la ciudad') AS tema
FROM (SELECT * FROM contratos_bogota FINAL) AS c
WHERE c.fecha_firma >= now() - toIntervalDay(p_dias);
