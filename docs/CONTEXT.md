# Lenguaje del dominio

Control previo del gasto de una emergencia: ningún peso sale sin pasar la compuerta (proveedor validado → cupo disponible → reserva → factura con recibido → pago). Este glosario fija las palabras que usan el código, la base, la API y el pitch. Los números viven en [PARAMETROS.md](PARAMETROS.md); las decisiones, en [adr/](adr/README.md).

Si un término de este archivo choca con cómo lo usa el código o un documento, se corrige el otro lado o se abre la discusión; no se inventa un sinónimo.

## Presupuesto y cupo

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Emergencia** | Evento declarado (p. ej. un sismo) que agrupa una bolsa de recursos, sus rubros, actores y movimientos. | `emergencias`; `emergencia_id` en casi todas las tablas | desastre, proyecto, caso |
| **Actor** | Quien compromete recursos a la emergencia: público, privado, ONG o cooperante. Solo uno `VERIFICADO` suma al total, y nunca más que su compromiso (PARAMETROS §8). | `actores` | donante (solo es un tipo), fuente |
| **Total vigente** | Suma de los compromisos verificados de todos los actores; base de todos los topes. | `cuadre_rubro` fila `GLOBAL` (Σ `ADICION` − Σ `REDUCCION`) | presupuesto total, bolsa |
| **Rubro** | Categoría de gasto con su propio cupo (agua, albergue, salud, alimentación, logística, reserva). | `rubros`; códigos en PARAMETROS §1 | línea, partida, categoría |
| **Reserva** | Rubro de contingencia: absorbe primero las reducciones y no se asigna sin segunda firma. | rubro de `rubro_reserva` (PARAMETROS §1–2) | colchón, fondo |
| **Consumo de reserva** | Todo movimiento que baja el tope de la reserva (recorte que ella absorbe, o reprogramación). Exige `aprobaciones_reserva` firmas: nadie la mueve solo a otros rubros. Solo devuelve sin firma la migaja de su propio redondeo hacia arriba. | regla `FIRMAS` en `REDUCCION` y `REPROGRAMACION`; ADR 0008 | gasto de la reserva |
| **Peso** | Fracción del total vigente que corresponde a un rubro; los pesos suman 100 %. | `eventos_libro.pesos` (ppm) de la última `REPROGRAMACION` | porcentaje, participación |
| **Peso base** | Distribución decidida por personas (inicial o reprogramación manual). Los recortes y adiciones cambian el peso vigente, no el base; las adiciones reparten por el base, así la reserva consumida se recupera. | `eventos_libro.detalle` de cada `REPROGRAMACION` (`pesos_base`); ADR 0005 | peso original, peso objetivo |
| **Tope** | Total vigente × peso del rubro. Se deriva al leer, nunca se guarda. | `01_cuadre_actual`, `02_cuadre_a_fecha` | límite, techo (techo es otra cosa: ver Precio techo) |
| **Cupo** | Lo que un rubro todavía puede comprometer; sinónimo operativo de disponible. | idem | saldo |
| **Comprometido** | Suma de asignaciones aprobadas de un rubro. | `cuadre_rubro.comprometido` | gastado, ejecutado |
| **Causado** | Facturas con constancia de recibido aceptadas. | `cuadre_rubro.causado` | facturado (una factura sin recibido no causa) |
| **Pagado** | Giros ejecutados. | `cuadre_rubro.pagado` | desembolsado |
| **Disponible** | Tope − comprometido. | `03_disponible_rubro` | libre, saldo |
| **Semáforo** | Estado del rubro según su uso (`ABIERTO`, `ALERTA`, `CRITICO`, `BLOQUEADO`, `SOBREGIRADO`); se recalcula al leer. | consultas 01–03; umbrales en PARAMETROS §2 | estado de color, nivel |
| **Sobregiro** | Rubro con comprometido > tope tras un recorte; no cancela nada, bloquea asignaciones nuevas y exige resolverse. | evento `SOBREGIRO`; estado `SOBREGIRADO` | déficit, exceso |
| **Cola de reprogramación** | Rubros sobregirados sin resolver, con la cifra exacta y tres salidas: mover peso, liberar saldo o aceptar el sobregiro con dos firmas. | `/cuadre`; PARAMETROS §2 | lista de pendientes |
| **Casi duplicado (D4)** | Factura del mismo NIT con total, fecha e ítems parecidos a una ya aceptada. Se compara por **ítem agregado** (Σ cantidad y precio medio por factura) con tolerancia: partir líneas o cambiar un peso no la esconde. Retiene el pago, no rechaza. | alerta `D4` `BLOQUEA`; PARAMETROS §3; ADR 0008 | factura parecida, duplicado parcial |
| **Retención de pago** | Pago que la compuerta no deja girar mientras la factura tenga una alerta `BLOQUEA` sin resolver (sobreprecio, ítem sin techo, casi duplicado) o el proveedor no esté validado hoy. La factura sigue aceptada. | `PAGO` rechazado con la regla de la alerta; ADR 0006 y 0007 | bloqueo de factura, congelamiento |
| **Resolución de alerta** | Decisión con justificación y dos firmas (el aprobador no cargó la factura) que cierra una alerta que retiene un pago: `RESUELTA` libera el giro, `DESCARTADA` lo cierra sin pagar. Versión nueva de la alerta, nunca una edición. | `RESOLVER_ALERTA` → evento `RESOLUCION` + `alertas.estado`; ADR 0007 | aprobación, excepción (la excepción de precio es un caso) |
| **Aceptación de sobregiro** | Decisión firmada de mantener un sobregiro sin moverlo ni liberarlo; el rubro sigue bloqueado pero sale de la cola. | evento `SOBREGIRO` regla `ACEPTADO` | perdón, excepción |
| **Compuerta** | Servicio que evalúa cada movimiento contra reglas e invariantes antes de registrarlo; serializa por emergencia. | `web/lib/compuerta.ts`, `web/lib/libro.ts` | validador, middleware |
| **Invariante** | Condición del libro que nunca se rompe (comprometido ≤ tope, causado ≤ comprometido, pagado ≤ causado, todo cuelga de algo). | PARAMETROS §2; `13_integridad_libro` | regla (las reglas son de alerta) |

## Libro y eventos

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Libro** | Registro append-only de todos los movimientos de una emergencia; el cuadre se reconstruye desde él a cualquier fecha. | `eventos_libro` | log, historial, ledger (en prosa) |
| **Evento** | Una fila del libro: tipo, monto, quién, cuándo y por qué. Las correcciones son eventos nuevos. | `eventos_libro` | transacción, registro |
| **Asignación** | Evento que reserva cupo de un rubro para un proveedor; de él cuelgan facturas. | `ASIGNACION`; `v_asignaciones` | reserva (en prosa sí; tipo de evento no), orden, compra |
| **Adición** | Entrada de recursos verificados al total vigente. | `ADICION` (rubro `GLOBAL`) | aporte, ingreso |
| **Reducción** | Salida de recursos del total vigente (un actor retira o recorte). | `REDUCCION` | recorte (en prosa sí), retiro |
| **Reprogramación** | Cambio de los pesos de los rubros; siempre suma 100 %. | `REPROGRAMACION` | redistribución, ajuste de topes |
| **Liberación** | Devolución al cupo de saldo de una asignación no ejecutada. | `LIBERACION` | cancelación, anulación |
| **Desbloqueo** | Evento que registra que un rubro bloqueado recuperó disponible tras una adición. | `DESBLOQUEO` | reapertura |
| **Rechazo** | Movimiento que la compuerta no aceptó; se registra con su regla y lo que se intentó. | `RECHAZO` (`regla`, `tipo_intentado`) | error, fallo |
| **Factura** | Documento del proveedor colgado de exactamente una asignación. | `facturas`, `factura_items`; evento `FACTURA` | cuenta de cobro |
| **Constancia de recibido** | Soporte de quién recibió qué, cuándo y dónde; sin ella no hay causado ni pago. | `recibidos`; evento `RECIBIDO` | acta, entrega |
| **Pago** | Giro de una factura causada. | evento `PAGO` | desembolso, transferencia |

## Proveedores y alertas

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Proveedor** | Persona jurídica o natural que vende a la emergencia por nuestra compuerta, identificada por NIT. | `proveedores` | vendedor; contratista (solo para contratos públicos, ver Contratista) |
| **Señal** | Hecho verificable que suma puntos de riesgo a un proveedor (S1–S8 al validar; S9 capacidad y S10 historial en SECOP al asignar), con fuente y fecha. | `proveedor_senales`; PARAMETROS §5 | bandera, flag |
| **Historial en la compuerta (S10)** | Señal que se evalúa al asignar: el peor contrato del proveedor en el histórico de SECOP según el score de auditoría. Con nivel ≥ `gate_historial_nivel_min`, o con un contrato marcado por una regla de `gate_historial_reglas_firma` (A32), la asignación pide segunda firma; es una razón para revisar, no una prueba. Cruza a la persona natural por hash y nunca muestra su documento ni su nombre. | `historialSecop()` en `web/lib/compuerta.ts`; `proveedor_senales` código `S10`; ADR 0026 y 0033 | antecedentes, lista negra |
| **Score** | Suma de señales (0–100) que decide `VALIDADO`, `VALIDADO_CON_ALERTA` o `NO_VALIDADO`. | `proveedores.score`; `14_score_proveedor` | rating, calificación |
| **Regla** | Criterio explicable y versionado que dispara una alerta o un rechazo (D1–D6, sobreprecio, S1–S10, C1–C5, P1, R1, CUPO). | consultas `db/queries/`, `db/agentes/`; PARAMETROS | heurística, modelo |
| **Alerta** | Resultado de una regla: regla, nivel, entidad, número observado, umbral y texto legible. | `alertas` | aviso, notificación, score |
| **Nivel** | Gravedad de una alerta: `INFO`, `ALERTA` o `BLOQUEA` (retiene hasta resolución autorizada). | `alertas.nivel` | severidad, prioridad |
| **Referencia de precio** | Valor contra el que se compara un precio unitario (mediana local, SECOP o techo). | `precios_referencia`; PARAMETROS §4, §13 | precio de mercado, benchmark |
| **Precio techo** | Límite de política cargado a mano con responsable y vigencia; no es una observación de mercado. | catálogo; PARAMETROS §4 | tope (tope es del rubro) |
| **Excepción** | Autorización documentada para seguir pese a una retención de precio; no cambia la referencia. | `resoluciones_precio` (pendiente, CONTROL_PRECIOS) | override (override es de parámetros), perdón |
| **PQR** | Petición, queja o denuncia a la Contraloría que el sistema **prepara** desde una anomalía (alerta `BLOQUEA` o `RECHAZO`), con la regla, el número, los eventos como evidencia y el fundamento legal. El sistema nunca la radica: la firma un `SUPERVISOR` que no originó la anomalía y una persona la radica en el canal oficial. Estados `BORRADOR` → `FIRMADA` → `RADICADA` \| `DESCARTADA`. | `pqr`, `pqr_vigentes`; `/pqr`, `/api/v1/pqr`; ADR 0009; PARAMETROS §20 | denuncia automática, reporte, queja (solo es una modalidad) |
| **Radicado** | Número que devuelve el canal oficial al recibir una PQR; lo registra la persona que radicó, con su fecha. | `pqr.radicado`, `pqr.radicado_fecha` | número de caso, ticket |
| **Observación externa** | Contratos públicos leídos de SECOP fuera del libro; solo alertan, nunca bloquean. | `contratos_observados`; SPEC §1.2 | importación, contrato del libro |
| **Proceso observado** | Proceso de contratación publicado en SECOP II (`p6dx-8zbt`) por el SNGRD o el fondo del sismo. Se cruza con los contratos por `id_portafolio`. Su clase de gasto es compra, convenio, transferencia (gira recursos a otra entidad pública: no espera contrato) o no contractual. | `procesos_observados`, `v_procesos_std`; ADR 0016 | licitación, contrato (el contrato es lo que sale del proceso) |
| **Hallazgo** | Fila de una corrida de auditoría: un contrato observado que no cumple una regla A1–A29, con condición, número, umbral, severidad, tipo de regla y puntos. Append-only. | `hallazgos_contrato`; PARAMETROS §21 | alerta (la alerta es de C1–C5), infracción |
| **Score de auditoría** | Suma de puntos de los hallazgos de un contrato en la última corrida (tope 100) y su nivel `CRITICO`/`ALTO`/`MEDIO`/`BAJO`; `score_ordinario` es el mismo cálculo aplicando la Ley 80 a todo. | `v_score_contrato`; ADR 0010 | score (a secas es el del proveedor), riesgo |
| **Ciclo de auditoría** | Corrida programada (cron de Vercel `/api/cron/ciclo`, o `db/ciclo.sh` a mano; ADR 0032): ingesta de datos abiertos, agentes C1–C5, Croma para contratistas nuevos hasta su presupuesto y corrida de auditoría. Cada paso queda en una bitácora append-only. | `ciclo_corridas`, `v_ciclo_pasos`; ADR 0022 | job, cron, pipeline |
| **Delta de auditoría** | Lo que cambió entre la última corrida de auditoría y la anterior: niveles, hallazgos nuevos y desaparecidos y contratistas verificados por primera vez. | `v_auditoria_delta`; ADR 0022 | diff, novedades |
| **Destilado** | El embudo de la última corrida: de lo ingestado de SECOP a lo evaluado, con hallazgos, MEDIO o más, ALTO o más, CRÍTICO y lo que S10 frena en la compuerta, con contratos y valor por periodo. Aparte muestra lo que no se revisó (`NO_AUDITADO`, `EVIDENCIA_VENCIDA`). | `v_auditoria_destilado`; AUDITORIA_CRISIS §9 | embudo de conversión, pipeline |
| **Cobertura de irregularidad** | Estado de cada tipo de irregularidad frente a lo que la auditoría puede ver: `COBERTURA`, `PARCIAL` (con el motivo) o `SIN_COBERTURA` (con el dato que falta), con las reglas que lo cubren y lo que marca hoy cada una. | `tipos_irregularidad`, `v_cobertura_irregularidad`, `v_cobertura_regla`; AUDITORIA_CRISIS §9 | cumplimiento, checklist |
| **Régimen de contratación** | Marco legal del contrato: `ESPECIAL_DESASTRE` (art. 66), `URGENCIA_MANIFIESTA_DL1420`, `URGENCIA_MANIFIESTA_ORDINARIA`, `ESPECIAL_PROPIO` (régimen exceptuado de la entidad, convenio con ESAL o fondo del sismo; ADR 0016) u `ORDINARIO`; decide si una regla de procedimiento suma. | `v_contratos_std.regimen`; NORMATIVA §7 | modalidad (la modalidad es de SECOP) |

## Régimen de contratación

Respaldo legal en [NORMATIVA.md](NORMATIVA.md) §7; decisión en [ADR 0011](adr/0011-regimen-especial-de-emergencia.md).

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Régimen especial** | Reglas de contratación que reemplazan en parte la Ley 80 durante el sismo: la urgencia manifiesta comprobada por el Decreto Legislativo 1420 y el derecho privado del art. 66 de la Ley 1523 para el FNGRD, sus ejecutoras y los fondos territoriales. Depende de quién contrata y con qué recursos. Nunca quita los principios, las inhabilidades, SECOP ni el control fiscal. | NORMATIVA §7.2 | «sin Ley 80», régimen libre, modo emergencia |
| **Estado de emergencia** | Estado de excepción del art. 215 de la Constitución, con decretos con fuerza de ley (Decretos Legislativos 1261 y 1420 de 2026). Lo revisa la Corte Constitucional de forma automática. | NORMATIVA §7.2 | emergencia (en prosa, la emergencia es el evento del libro) |
| **Situación de desastre** | Declaratoria de la Ley 1523 (Decreto 1171 de 2026, 12 meses) que activa el art. 66 y fija la vigencia de las medidas del Decreto Legislativo 1420. | NORMATIVA §7.2 | calamidad (la calamidad pública es la declaratoria territorial) |
| **Urgencia manifiesta** | Causal de contratación directa de la Ley 80 (arts. 42-43), con control fiscal automático. En el sismo la da por comprobada el Decreto Legislativo 1420, sin acto de cada entidad. | `contratos_observados.justificacion_modalidad_de` | contratación de emergencia |
| **Conexidad** | Relación directa y específica entre el objeto del contrato y la atención del sismo, dentro del ámbito territorial. Sin ella no aplica el régimen especial. | regla candidata `R-CONEXIDAD` | pertinencia |
| **Principio** | Mandato finalista de los arts. 209 (función administrativa) y 267 (gestión fiscal) de la Constitución que rige todo régimen. Una alerta muestra el principio **asociado** a su regla; no declara que se violó. | texto de la alerta; NORMATIVA §7.3 | regla (una regla es un criterio con número) |
| **Contratista** | Quien firma un contrato con una entidad pública, visto en SECOP (observación) o como proveedor nuestro con contratos públicos previos. Sobre él corren X1–X5. | `contratos_observados.proveedor_id`; reglas X1–X5 | proveedor (proveedor es quien vende por nuestra compuerta) |
| **Inhabilidad** | Prohibición legal de contratar con el Estado (Ley 80 art. 8; Ley 1474 arts. 2 y 90). Es lo único que bloquea por ley en todos los regímenes, y solo si está en firme. | regla X2 | sanción (no toda sanción inhabilita), antecedente |

## Parámetros

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Parámetro** | Número o texto configurable que usa una regla (umbral, ventana, puntos, factor). | `parametros`; PARAMETROS.md | constante, setting, config |
| **Valor por defecto** | Valor global de un parámetro (`emergencia_id = '*'`), sembrado desde PARAMETROS.md. | `parametros` versión 1 `'*'` | valor base, default |
| **Override de emergencia** | Valor de un parámetro solo para una emergencia; gana sobre el global. | `parametros` con `emergencia_id` propio | excepción (excepción es de precio) |
| **Versión** | Número creciente de cada cambio de un parámetro; nunca se reescribe una versión anterior. | `parametros.version` | revisión |
| **Vigencia** | Instante desde el que vale una versión; los cambios no son retroactivos. | `parametros.vigente_desde`; `parametros_vigentes(emergencia_id, a_fecha)` | fecha de efecto |
| **Umbral** | Parámetro que separa dos estados o niveles (semáforo, sobreprecio, z, score). | `parametros`; copia en `alertas.umbral` | corte, límite |

## Roles y acceso

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Usuario** | Persona que escribe en el sistema, identificada por id; su nombre es PII. | `roles_asignados.usuario_id`; `eventos_libro.usuario` | cuenta, operador |
| **Rol** | Permiso para un conjunto de acciones que escriben: `COORDINADOR`, `APROBADOR`, `REVISOR_COMPRAS`, `RECEPTOR`, `PAGADOR`, `SUPERVISOR`, `COMUNICACIONES`. | `roles_asignados.rol`; PARAMETROS §17 | perfil, grupo, permiso |
| **Alcance** | Emergencia sobre la que vale un rol, o `'*'` para todas. | `roles_asignados.emergencia_id` | scope, ámbito |
| **Otorgamiento** | Fila que da (`OTORGA`) o quita (`REVOCA`) un rol desde una fecha; append-only. | `roles_asignados`; `roles_vigentes(a_fecha)` | asignación de rol (asignación es del libro) |
| **Sesión** | Prueba firmada de que un usuario se autenticó; solo hace falta para escribir. | cookie firmada (ADR 0002) | login (es la acción) |
| **Segunda firma** | Aprobación de un `APROBADOR` distinto del solicitante, exigida en casos de riesgo. | `eventos_libro.aprobaciones`; PARAMETROS §17 | doble aprobación, visto bueno |
| **Separación de funciones** | Reglas que impiden que una misma persona solicite y apruebe, o reciba y pague. | servidor; alerta `R1`; PARAMETROS §17 | segregación, control dual |

## Datos personales y lectura pública

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **PII** | Dato personal protegido por la Ley 1581 de 2012: documento, nombre de persona natural, teléfono, email, dirección, representante legal. | `personas_pii`; columnas `-- PII` en `db/schema.sql`; SCHEMA.md | datos sensibles (en Ley 1581 es otra categoría) |
| **Persona natural efectiva** | Contratista que es persona natural aunque SECOP lo marque jurídico: `persona_natural = 1`, o documento con forma de cédula (no de NIT de empresa) y nombre sin forma de sociedad. Lo público no muestra su NIT ni su nombre (Ley 1581, ADR 0024). | `v_contratos_std.persona_natural_efectiva`; PARAMETROS §18 | persona natural de SECOP (`persona_natural`, que la subestima) |
| **Lectura pública** | Acceso sin login al cuadre, libro, alertas y parámetros, sin PII. | `/api/v1/*`, `/llms.txt` (ADR 0003) | datos abiertos (esos son SECOP) |
| **Píldora** | Video vertical corto (solo texto en pantalla) que cuenta un hecho del libro o el resumen de un día a la ciudadanía. Claude redacta el texto; las cifras las pone la plantilla desde el libro; `COMUNICACIONES` la aprueba antes de publicarla. Estados `BORRADOR` → `APROBADA` \| `RECHAZADA`. | `pildoras`, `pildoras_vigentes`; `/pildoras`, `/api/v1/pildoras`; ADR 0004; PARAMETROS §19 | clip, reel, post |

## Paneles por actor (ADR 0037)

| Término | Definición | Dónde vive | Evitar |
|---|---|---|---|
| **Entidad** | Organización a la que pertenece un usuario (PNUD, UNGRD, Contraloría, un contratista). Decide la doble aprobación de otra entidad. | `usuarios_entidad` (append-only) | organización, tenant (tenant es la ruta) |
| **Validador** | Persona de una entidad con roles de control (`COORDINADOR`, `APROBADOR`, `REVISOR_COMPRAS`); `CONTROL` solo lee. Es un conjunto de roles, no un rol. | `/tenant/panel` | auditor (el auditor es `CONTROL`) |
| **Contratista** | Ejecutor que pide gasto para un rubro y, con la solicitud aprobada, la convierte en asignación por la compuerta. | rol `CONTRATISTA`; `/contractors` | proveedor (el proveedor vende) |
| **Solicitud de gasto** | Pedido de un contratista: rubro, objeto, monto, municipio y cotizaciones. No toca el cupo hasta que es una asignación. Estados `PENDIENTE` → `APROBADA` \| `BLOQUEADA` → `ASIGNADA`. | `solicitudes_gasto` (versiones) | orden, requisición |
| **Convocatoria** | Llamado abierto por rubro para que los proveedores coticen. | `convocatorias` | licitación (en prosa sí) |
| **Postulación** | Respuesta de un proveedor a una convocatoria: objeto del contrato y cotización. | `postulaciones` | oferta, propuesta |
| **Donación** | Compromiso de un actor de tipo donante. `ANUNCIADA` → `RECIBIDA` → `CONCILIADA`; solo la conciliada suma, con una `ADICION` por la compuerta. | `actores` (versión nueva por estado) + `detalle` | aporte (aporte es lo ya sumado) |
| **Compra similar** | Alerta del Caso 2: puntaje 0–100 entre una solicitud y compras anteriores de la misma entidad y zona. Alerta, nunca bloquea. | regla `SIMILAR`; `web/lib/similitud.ts`; PARAMETROS §25 | duplicado (duplicado es D1–D4) |
| **Huella diaria** | Último hash del libro encadenado de un día (UTC), publicado. Detecta cualquier reescritura posterior. | `huellas_diarias`; `web/lib/huella.ts` | checksum, firma |
| **Ciudadano** | Persona verificada (cédula + celular + OTP) que reporta hallazgos. No es un usuario de `roles_asignados` y nunca escribe en el libro. | `ciudadanos` | usuario, veedor (veeduría es la actividad) |
| **Reporte ciudadano** | Hallazgo con evidencia, radicado y hash encadenado. Entra `SIN_VERIFICAR`; el público solo ve los `CONFIRMADO`. | `reportes_ciudadanos` | denuncia, queja (PQRS es otro canal) |
| **Radicado** | Número del reporte que recibe el ciudadano como comprobante, junto con el hash. | `reportes_ciudadanos.radicado` | ticket |
| **Derecho de respuesta** | Respuesta del contratista o proveedor señalado, sin saber quién reportó. Sin respuesta en plazo: «no respondió». | `respuestas_reporte` | descargo |
| **Sincronización** | Corrida que cruza contratos observados de SECOP con las asignaciones del libro y deja un resultado por contrato. | `sincronizaciones`; `/api/sync` | importación |

