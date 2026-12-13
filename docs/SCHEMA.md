# SCHEMA — ClickHouse

Base `pnud`, ClickHouse Cloud **26.6.1.2708** (motor por defecto `SharedMergeTree`). Todo sale de `db/schema.sql`, idempotente: `db/apply.sh [base]`. Verificación completa: `db/test/verificar.sh` (crea `pnud_test`, corre las consultas, los agentes y los tests de regresión, 85/85, y la borra). Los scripts de `db/` leen las credenciales de `.env` o de la ruta en `$ENV_FILE`.

## Tablas y flujos

```mermaid
flowchart LR
  GATE{{Compuerta de la app<br/>una cola por emergencia}} -- "INSERT + token = id" --> EL[(eventos_libro<br/>MergeTree append-only)]
  EL -- "MV, sync" --> CR[(cuadre_rubro<br/>SummingMergeTree)]
  EL -. "ts &lt;= fecha" .-> HIST[cuadre a fecha / wow / auditoria]
  CR --> TAB[cuadre actual + semaforo]
  P[(parametros<br/>append-only)] --> PV{{parametros_vigentes}} --> TAB
  RA[(roles_asignados<br/>append-only)] --> RV{{roles_vigentes}} -.-> GATE
  PV --> ALR
  ACT[(actores<br/>Replacing)] -. "verificado => ADICION" .-> EL
  PRV[(proveedores<br/>Replacing)] --- SEN[(proveedor_senales)]
  PII[(personas_pii<br/>Ley 1581)] -. "solo id" .-> PRV
  PII -. "solo id" .-> REC[(recibidos)]
  FAC[(facturas)] --- FIT[(factura_items)]
  CAT[(catalogo_items<br/>UNSPSC)] --- FIT
  PRF[(precios_referencia<br/>SECOP)] --> ALR
  NEC[(necesidades)] --> ALR
  FIT --> ALR[Reglas SQL<br/>D1-D6, sobreprecio, S5]
  ALR --> AL[(alertas<br/>Replacing)]
  CC[(croma_cache)] --- CL[(croma_llamadas<br/>ledger)]
  CC --> PRV
  CC --> FAC
```

| Tabla | Motor | ORDER BY | Por qué |
|---|---|---|---|
| `eventos_libro` | MergeTree | `(emergencia_id, rubro, ts, id)` | Append-only. Cuadre y reconstrucción filtran emergencia y rubro y leen en orden de tiempo. Índices bloom en `id`, `asignacion_id`, `factura_id`. |
| `cuadre_rubro` (+ `mv_cuadre_rubro`) | SummingMergeTree | `(emergencia_id, rubro)` | Una fila por rubro; deltas del libro. Fila `GLOBAL` = total vigente. |
| `parametros` | MergeTree | `(emergencia_id, clave, vigente_desde, version)` | Todas las versiones se conservan (auditoría de umbrales y pesos). |
| `roles_asignados` | MergeTree | `(usuario_id, emergencia_id, rol, vigente_desde)` | Quién puede hacer qué (solo protege escrituras). Append-only: `OTORGA` / `REVOCA` son filas, nunca `UPDATE`/`DELETE`. `rol` y `accion` son `Enum8`. |
| `pildoras` (+ vista `pildoras_vigentes`) | MergeTree | `(emergencia_id, id, ts)` | Píldoras para la ciudadanía (ADR 0004). Append-only: cada estado (`BORRADOR`, `APROBADA`, `RECHAZADA`) es una fila con quién, cuándo y motivo; la vista toma el último. Guarda texto de Claude, datos usados (JSON con las cifras), modelo y ruta del MP4. |
| `pqr` (+ vista `pqr_vigentes`) | MergeTree | `(emergencia_id, id, ts)` | PQR a la Contraloría preparadas desde una anomalía (ADR 0012). Append-only: `BORRADOR`, `FIRMADA`, `RADICADA`, `DESCARTADA`, cada uno una fila con quién, cuándo y por qué; la vista toma el último. Guarda origen (alerta o `RECHAZO`), regla, `causantes` (no pueden decidirla), ids de eventos como evidencia, texto del borrador (sin PII), canal y radicado. Constraints: descartar con motivo, firmar con firmante, radicar con número y fecha. |
| `actores`, `proveedores`, `emergencias`, `rubros`, `catalogo_items`, `necesidades`, `personas_pii` | ReplacingMergeTree(`version`) | su clave natural | Cambian de estado sin `UPDATE`. Leer con `FINAL` (tablas chicas) o `argMax`. |
| `proveedor_senales` | MergeTree | `(emergencia_id, nit, ts, codigo)` | Historial de evaluaciones, una fila por señal S1–S8 con fuente y `as_of`; S9 (capacidad) una fila por asignación, con `evaluacion_id` = id del pedido (ADR 0014). |
| `facturas` | MergeTree | `(nit, numero_factura, id)` | D2 = búsqueda por clave primaria; D1 y D3 con índice bloom en `cufe` y `sha256`. Inmutable: el estado se deriva (`v_facturas_estado`). |
| `factura_items` | MergeTree | `(emergencia_id, item_catalogo, factura_id, linea)` | Mediana y MAD de un ítem leen un rango contiguo. |
| `recibidos` | MergeTree | `(emergencia_id, factura_id, ts)` | Soporte de la constancia; lo causado entra al cuadre por el evento `RECIBIDO`. |
| `precios_referencia` | ReplacingMergeTree(`ts`) | `(item_catalogo, region, fecha, fuente_id)` | Reingestar no duplica. `fuente`: SECOP, TVEC o CCE_AMP_2026 (techos del Acuerdo Marco, ADR 0015). |
| `alertas` | ReplacingMergeTree(`version`) | `(emergencia_id, regla, entidad_id, id)` | ABIERTA → RESUELTA sin `UPDATE`. |
| `croma_cache` | ReplacingMergeTree(`ts`) | `(endpoint, request_hash)` | Última respuesta por consulta; JSON crudo con ZSTD. |
| `croma_llamadas` | MergeTree | `(ts, id)` | Ledger por rango de tiempo (créditos). |
| `divipola_departamentos`, `emergencia_ambito`, `precio_item_regla` | ReplacingMergeTree(`version`) | su clave natural | Histórico ([HISTORICO.md](HISTORICO.md)): departamentos DANE con sus alias, departamentos del ámbito de cada emergencia (con la norma) y reglas texto → ítem del catálogo. |
| `tvec_ordenes` | ReplacingMergeTree(`ingestado_ts`) | `orden_id` | Órdenes de la Tienda Virtual del Estado (datos abiertos `rgxm-mmea`); sus líneas dan precios unitarios. |
| `proveedor_historial` | ReplacingMergeTree(`version`) | `(nit, corte)` | Experiencia previa de cada contratista de la crisis en SECOP I y II (SECOP Integrado `rpmr-utcd`): contratos, mayor previo, primer contrato, atípicos descartados. A15 y A22 sin Croma (ADR 0015). |
| `amp_producto`, `amp_region_departamento` | ReplacingMergeTree(`version`) | su clave natural | Productos del Acuerdo Marco de Ayudas Humanitarias 2026 (patrón de texto y presentación) y departamento → región con su distribución máxima. Vista `v_lineas_amp`: líneas de la TVEC y de factura llevadas a la presentación del AMP. |
| `hallazgos_precio` | MergeTree | `(corrida_id, origen, documento_id, linea)` | A14 por línea de compra, append-only por corrida, como `hallazgos_contrato` (ADR 0015). |

Vistas parametrizadas (se llaman con argumentos, `parametros_vigentes(emergencia_id = 'x', a_fecha = now64(3))`):

| Vista | Argumentos | Devuelve |
|---|---|---|
| `parametros_vigentes` | `emergencia_id String`, `a_fecha DateTime64(3,'UTC')` | por `clave`: `valor_num`, `valor_txt`, `unidad`, `version`, `vigente_desde`, `origen` (`'emergencia'` \| `'global'`). Prioridad: override de la emergencia > global `'*'`; dentro de cada uno la última por `(vigente_desde, version)`; solo filas con `vigente_desde <= a_fecha`. Un global más nuevo **no** tapa el override. |
| `roles_vigentes` | `a_fecha DateTime64(3,'UTC')` | por `(usuario_id, emergencia_id, rol)` la última acción con `vigente_desde <= a_fecha`, solo si es `OTORGA`: `usuario_id, nombre, emergencia_id, rol, vigente_desde, otorgado_por, motivo, pin_hash`. Con `emergencia_id = '*'` el rol vale en todas; la app filtra `emergencia_id IN (la_emergencia, '*')`. En un empate de instante gana `REVOCA`. |

Consumen `parametros_vigentes` las consultas `01, 02, 03, 07, 08, 09, 10, 12, 13, 14, 15, 16` y los agentes `C1–C4` (estos con `emergencia_id = 'observacion'`; antes leían solo `'*'` y no veían los overrides; el resto ya priorizaba con `argMax` pero cada archivo tenía su copia del CTE). `01, 03, 07, 09, 13–16` y `C1–C4` pasan `now64(3)`; `02` pasa `{as_of}`, `08` y `10` `{as_of}` y `12` `{hasta}`. `11_auditoria` lee `parametros` directo a propósito: lista el historial completo (versión > 1), no el valor vigente.

Vistas: `v_asignaciones` (la "tabla" asignaciones de SPEC §3), `v_facturas_estado` (PENDIENTE_SOPORTE / RECIBIDA / PAGADA / RECHAZADA y `pago_bloqueado`).

## El libro

Tipos: `ADICION, REDUCCION, REPROGRAMACION, ASIGNACION, LIBERACION, FACTURA, RECIBIDO, PAGO, RECHAZO, DESBLOQUEO, SOBREGIRO` (`LIBERACION` es nuevo: SPEC §2 prevé "liberar saldo de asignaciones no ejecutadas" como salida del sobregiro y necesita su evento). Cada fila lleva `usuario` (quién), `ts` (cuándo), `motivo` (por qué) y `actor_id` (actor de origen). Montos `Int64` en COP, siempre ≥ 0: el signo lo da el tipo.

`CONSTRAINT`s que valida ClickHouse al insertar: `monto >= 0`; `usuario` y `motivo` no vacíos; toda `REPROGRAMACION` suma 1.000.000 ppm; todo `RECHAZO` trae `regla` y `tipo_intentado`.

Los eventos de una misma operación (p. ej. `REDUCCION` + `REPROGRAMACION` + `SOBREGIRO`) deben compartir `ts`; así ninguna lectura a fecha ve el total nuevo con los pesos viejos.

`detalle` (JSON) lleva lo que la compuerta necesita releer del libro: en `REPROGRAMACION`, `{"pesos_base": {...}}` (ADR 0004); en `FACTURA`, la cabecera que decide D1–D3 (`{"nit", "numero", "cufe", "sha256"}`); en `RECIBIDO`, `{"lugar", "evidencia", "cantidades"}`. Los eventos `FACTURA`, `RECIBIDO` y `PAGO` llevan `rubro`, `asignacion_id`, `factura_id` y `proveedor_nit` de su asignación; un `RECHAZO` del ciclo, el `factura_id` intentado.

Ciclo de pago (ADR 0006): `facturas` y `factura_items` guardan toda factura **cargada** y `recibidos` toda constancia presentada, antes de decidir, dentro del turno de la cola; la decisión (`FACTURA`/`RECIBIDO` o `RECHAZO`) vive en el libro y las alertas del ciclo (`D1`–`D3`, `SOBREPRECIO`, `CANTIDAD`) en `alertas` con `entidad_tipo = 'FACTURA'`. `recibidos.recibido_por_pii_id` guarda el `usuario_id` del `RECEPTOR` de la sesión. `catalogo_items` suma `techo_responsable`, `techo_soporte`, `techo_vigente_desde` y `techo_vigente_hasta` (precio techo como límite de política, PARAMETROS §4).

## Cómo se deriva el tope

```
total_vigente = Σ ADICION − Σ REDUCCION                 (cuadre_rubro, rubro 'GLOBAL')
peso_ppm      = última REPROGRAMACION.pesos[rubro]      (argMax por (ts, id))
tope          = floor(total_vigente × peso_ppm / 1.000.000)
disponible    = tope − comprometido
estado        = SOBREGIRADO si comprometido > tope; si no, por uso = comprometido/tope
                ≥ umbral_bloqueo BLOQUEADO · ≥ umbral_critico CRITICO · ≥ umbral_alerta ALERTA · ABIERTO
```

Solo los compromisos **verificados** suman: un actor `ANUNCIADO` no genera `ADICION`, así que no abre cupo. Los umbrales salen de `parametros_vigentes`, no del SQL. Nada del tope se guarda; por eso un recorte mueve todos los topes en el mismo `INSERT`.

Consultas (`db/queries/`, con parámetros `{nombre:Tipo}`): `01` cuadre actual, `02` a fecha, `03` disponible de un rubro (lo que lee la compuerta), `04–07` D1–D4, `08` sobreprecio, `09` S5, `10` D6, `11` auditoría, `12` wow, `13` invariantes, `14` score del proveedor, `15` créditos Croma. Las de alerta devuelven `regla, nivel, entidad_tipo, entidad_id, valor, umbral, detalle`, listas para insertar en `alertas`.

## Reconstrucción a una fecha

`02_cuadre_a_fecha.sql` agrega el libro con `ts <= {as_of}`: total, pesos (última `REPROGRAMACION` hasta esa fecha), comprometido/causado/pagado y umbrales vigentes a esa fecha. El `cuadre_rubro` no sirve para esto (no guarda `ts`), pero el libro sí es barato: el prefijo `emergencia_id` de la clave descarta todo lo demás y el resto es lectura contigua.

`12_wow_cuadre_minuto_a_minuto.sql` hace lo mismo para cada paso de tiempo y rubro con `ASOF JOIN` contra series acumuladas (ventanas). Con el escenario de prueba, entre 11:58 y 12:32 y `solo_cambios=1`:

```
12:00  ALB  ABIERTO     > ALERTA        (tope 500,0 M → 421,1 M)
12:00  LOG  ALERTA      > BLOQUEADO
12:00  RES  ABIERTO     > BLOQUEADO     (la reserva absorbió el recorte: tope 0)
12:00  SAL  CRITICO     > SOBREGIRADO   (comprometido 380 M, tope 336,8 M, sobregiro 43,2 M)
12:30  ALB  ALERTA > ABIERTO · LOG  BLOQUEADO > ALERTA (reabre) · SAL  SOBREGIRADO > CRITICO
```

## Idempotencia de inserts

Verificado en 26.6.1.2708 sobre `SharedMergeTree` (`db/test/verificar.sh`, sección 5):

- La deduplicación está **activa por defecto** (`deduplicate_insert = enable` desde 26.2): no hace falta `non_replicated_deduplication_window`, que solo aplica a `MergeTree` no replicado y vale 0. En `SharedMergeTree` aplica la ventana de las tablas replicadas (comprobado con reintentos reales, no solo por la doc): `replicated_deduplication_window = 10000` bloques y `replicated_deduplication_window_seconds = 3600` (async: `..._for_async_inserts` 10000 y 604800 s).
- `async_insert = 1` es el default; el token funciona igual en sync y async (`wait_for_async_insert = 1`). Con async cada `INSERT` aporta su propio token.
- Con `deduplicate_blocks_in_dependent_materialized_views = 1` (default en 26.2+) el reintento tampoco duplica el cuadre: probado, `cuadre_rubro` queda en el valor correcto.
- Recomendación para la app: **un evento por `INSERT`**, `insert_deduplication_token = <id del evento>` (también `ADICION`, `RECHAZO`…). Un token por lote deduplica el lote entero.
- Cuidado: con token, un reintento se descarta **aunque los datos difieran** (probado). El `id` debe ser único por evento (ULID/UUID).
- La ventana es finita (10.000 inserts o 1 h en sync). Un reintento más tardío, por ejemplo tras una caída larga, no se detecta; la compuerta debe consultar `SELECT 1 FROM eventos_libro WHERE emergencia_id = … AND id = …` antes de reenviar. `13_integridad_libro.sql` (I0) detecta ids repetidos.

## Consistencia de lectura de la compuerta

`03_disponible_rubro.sql` lee `cuadre_rubro`, que la vista materializada llena en el mismo `INSERT`. Con una sola réplica o la misma sesión no hay nada más que hacer. Si la app lee de otro nodo que el que escribió, la doc de Cloud recomienda `SYSTEM SYNC REPLICA … LIGHTWEIGHT` y, como último recurso, `select_sequential_consistency = 1` (carga extra sobre Keeper). El chequeo de cupo **no** se hace solo en SQL: lo serializa la compuerta (`web/lib/libro.ts`): cola por emergencia, lecturas con `select_sequential_consistency = 1`, un `INSERT` por operación con `insert_deduplication_token` = id del pedido y consulta del id antes de reenviar. `web/test/cola.test.ts`: 50 asignaciones simultáneas → pasan exactamente las 20 que caben; sin la cola pasan las 50.

## Ley 1581

`personas_pii` es el único sitio con nombre, documento, teléfono y correo (representante legal, quien recibe, contactos). `proveedores`, `recibidos` y `actores` guardan solo `*_pii_id`. S5 compara **hashes salados** (`proveedores.vinculos`) para no cruzar datos personales. Supresión: nueva versión con `anonimizado = 1` y campos vacíos, luego `OPTIMIZE TABLE personas_pii FINAL`. El tablero público agrega y no une con esta tabla.

## Pendiente y límites

- Append-only es convención del esquema, no se impone por motor: falta un usuario de la app con solo `INSERT`/`SELECT` sobre `eventos_libro` (sin `ALTER`). Se hace con `CREATE USER` y `GRANT` en la cuenta de Cloud.
- Acceso por rol a `personas_pii` (SPEC §5 "visibles solo con rol"): hoy es regla de la app.
- Plazo de retención de datos personales: requiere definición legal; no se inventó un número.
- Mapa rubro → CIIU para S2 todavía no existe (la prueba real con TRIFE-JC disparó S2 a mano).

## Observación externa (agentes de control)

`contratos_observados` (ReplacingMergeTree por `id_contrato`) es el índice de contratos de urgencia manifiesta de SECOP II, fuera del libro. Lo llena `db/ingesta_secop.sh` (datos abiertos, 0 créditos de Croma, ~10 s para 9.295 contratos). `unspsc_rubro` + `v_contratos` le ponen el rubro sugerido. `v_contratos_std` lo estandariza (NIT sin dígito de verificación, nombre canónico de entidad, departamento DANE recuperado, marcas de calidad) y marca la crisis (`es_crisis`, `crisis_estado`, `crisis_motivo`); `v_linea_base_unspsc` da la línea base de valor por contrato. Ambas son contrato público ([HISTORICO.md](HISTORICO.md)). `db/agentes/C1..C5.sql` producen alertas con la misma forma que las del libro y `db/agentes/correr.sh` las guarda en `alertas` con `emergencia_id = 'observacion'` (una alerta que deja de salir pasa a `RESUELTA`). Ver [AGENTES_CONTROL.md](AGENTES_CONTROL.md).

`ClickHouse url()` no sirve contra Socrata: el `HEAD` devuelve `Content-Length: 0` y ClickHouse da el archivo por vacío. Por eso la ingesta es `curl | INSERT ... FORMAT CSVWithNames`.

## Invariantes (`13_integridad_libro.sql`)

I0 ids únicos · I1 ninguna `ASIGNACION` dejó `comprometido > tope` **en su momento** (total y pesos a su `ts`) · I2/I3 por rubro e I2b/I3b por asignación y por factura · I4a factura con asignación · I4b proveedor validado al asignar · I4c factura del mismo NIT que su asignación · I5 firmas exigidas (reserva, rubro crítico tras asignar, proveedor con alerta) · I6 ningún pago de factura con alerta `BLOQUEA` abierta · IMV vista = libro.

Correcciones de lógica (con test de regresión en `verificar.sh` §8):
- I1 eximía para siempre a un rubro con un `SOBREGIRO` histórico: una asignación nueva sobre un rubro sobregirado pasaba. Ahora se evalúa cada asignación contra el tope de su instante.
- I2/I3 solo por rubro: una asignación sobre-facturada compensada por otra no se veía.
- `12_wow`: dos eventos con el mismo `ts` (una operación) hacían que el `ASOF JOIN` tomara uno solo. Las series se agregan por `ts`.
- `08_sobreprecio` a una fecha usaba facturas cargadas después de esa fecha para la mediana local.
- D5 (fraccionamiento de facturas) no tenía consulta: `16_d5_fraccionamiento.sql`.

## Roles y separación de funciones

`roles_asignados` guarda `usuario_id, nombre, emergencia_id ('*' = todas), rol, accion, vigente_desde, otorgado_por, motivo, pin_hash, ts`. Roles: `COORDINADOR, APROBADOR, REVISOR_COMPRAS, RECEPTOR, PAGADOR, SUPERVISOR, COMUNICACIONES` (este último solo aprueba píldoras, ADR 0004; no hay `AUDITOR`: la lectura es pública y el login solo protege escrituras). `pin_hash` es `scrypt$N$r$p$salt_hex$hash_hex` (N=16384, r=8, p=1, 32 bytes; vacío en `REVOCA`), se verifica en la app con `crypto.scryptSync` + `timingSafeEqual`. Semilla de demo: `coord1`, `coord2`, `aprob1`, `aprob2`, `compras1`, `compras2`, `receptor1`, `pagador1`, `super1`, `comunica1`, todos con emergencia `'*'` y **PIN 1234** (documentado en `schema.sql`; solo demo). Dos coordinadores y dos aprobadores permiten mostrar que quien solicita no aprueba; dos revisores de compras, que quien carga una factura no pide la resolución de su alerta (ADR 0008).

Alertas nuevas (`alertas.regla` es `LowCardinality(String)`, no hizo falta tocar el tipo): `P1` cambio de parámetro rechazado y `R1` rechazo por rol o separación de funciones. Ambas con `nivel = BLOQUEA`, regla y número en `detalle`, como el resto.

## Datos personales (Ley 1581): columnas que la API pública debe ocultar

Marcadas con `-- PII` en `db/schema.sql`:

| Tabla.columna | Qué es |
|---|---|
| `personas_pii.documento`, `.nombre`, `.telefono`, `.email` | persona natural (representante legal, quien recibe, contacto) |
| `proveedores.direccion` | domicilio comercial del registro mercantil |
| `croma_cache.request_json`, `.response_json` | copia cruda de la respuesta de Croma (SECOP `profile` trae representante legal, teléfono, email y dirección; RUES trae representantes legales). Solo la lee `web/lib/croma/`; la validación copia esos datos a `personas_pii` y `proveedores.direccion` y nunca a señales, alertas ni libro |
| `roles_asignados.nombre` | nombre de la persona con el rol (el `usuario_id` no lo es) |
| `actores.nombre` | PII solo cuando el actor es persona natural (sin NIT) |
| `proveedores.rep_legal_pii_id`, `.contacto_pii_id`, `actores.contacto_pii_id`, `recibidos.recibido_por_pii_id` | solo ids; el dato personal está en `personas_pii`, no exponer el join |

`roles_asignados.pin_hash` no es PII pero es secreto: nunca sale por la API. `eventos_libro.usuario` es un id, no un nombre. S5 usa hashes salados (`proveedores.vinculos`), seguros de mostrar.
