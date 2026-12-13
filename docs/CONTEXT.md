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
| **Proveedor** | Persona jurídica o natural que vende a la emergencia, identificada por NIT. | `proveedores` | contratista, vendedor |
| **Señal** | Hecho verificable que suma puntos de riesgo a un proveedor (S1–S8), con fuente y fecha. | `proveedor_senales`; PARAMETROS §5 | bandera, flag |
| **Score** | Suma de señales (0–100) que decide `VALIDADO`, `VALIDADO_CON_ALERTA` o `NO_VALIDADO`. | `proveedores.score`; `14_score_proveedor` | rating, calificación |
| **Regla** | Criterio explicable y versionado que dispara una alerta o un rechazo (D1–D6, sobreprecio, S1–S8, C1–C5, P1, R1, CUPO). | consultas `db/queries/`, `db/agentes/`; PARAMETROS | heurística, modelo |
| **Alerta** | Resultado de una regla: regla, nivel, entidad, número observado, umbral y texto legible. | `alertas` | aviso, notificación, score |
| **Nivel** | Gravedad de una alerta: `INFO`, `ALERTA` o `BLOQUEA` (retiene hasta resolución autorizada). | `alertas.nivel` | severidad, prioridad |
| **Referencia de precio** | Valor contra el que se compara un precio unitario (mediana local, SECOP o techo). | `precios_referencia`; PARAMETROS §4, §13 | precio de mercado, benchmark |
| **Precio techo** | Límite de política cargado a mano con responsable y vigencia; no es una observación de mercado. | catálogo; PARAMETROS §4 | tope (tope es del rubro) |
| **Excepción** | Autorización documentada para seguir pese a una retención de precio; no cambia la referencia. | `resoluciones_precio` (pendiente, CONTROL_PRECIOS) | override (override es de parámetros), perdón |
| **Observación externa** | Contratos públicos leídos de SECOP fuera del libro; solo alertan, nunca bloquean. | `contratos_observados`; SPEC §1.2 | importación, contrato del libro |
| **Hallazgo** | Fila de una corrida de auditoría: un contrato observado que no cumple una regla A1–A29, con condición, número, umbral, severidad, tipo de regla y puntos. Append-only. | `hallazgos_contrato`; PARAMETROS §21 | alerta (la alerta es de C1–C5), infracción |
| **Score de auditoría** | Suma de puntos de los hallazgos de un contrato en la última corrida (tope 100) y su nivel `CRITICO`/`ALTO`/`MEDIO`/`BAJO`; `score_ordinario` es el mismo cálculo aplicando la Ley 80 a todo. | `v_score_contrato`; ADR 0010 | score (a secas es el del proveedor), riesgo |
| **Régimen de contratación** | Marco legal del contrato: `ESPECIAL_DESASTRE`, `URGENCIA_MANIFIESTA_DL1420`, `URGENCIA_MANIFIESTA_ORDINARIA` u `ORDINARIO`; decide si una regla de procedimiento suma. | `v_contratos_std.regimen`; NORMATIVA §7 | modalidad (la modalidad es de SECOP) |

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
| **Lectura pública** | Acceso sin login al cuadre, libro, alertas y parámetros, sin PII. | `/api/v1/*`, `/llms.txt` (ADR 0003) | datos abiertos (esos son SECOP) |
| **Píldora** | Video vertical corto (solo texto en pantalla) que cuenta un hecho del libro o el resumen de un día a la ciudadanía. Claude redacta el texto; las cifras las pone la plantilla desde el libro; `COMUNICACIONES` la aprueba antes de publicarla. Estados `BORRADOR` → `APROBADA` \| `RECHAZADA`. | `pildoras`, `pildoras_vigentes`; `/pildoras`, `/api/v1/pildoras`; ADR 0004; PARAMETROS §19 | clip, reel, post |
