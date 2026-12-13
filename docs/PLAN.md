# Plan óptimo

> Actualización de alcance: SPEC §1.2 define observación automática externa y control integrado por app/API. CONTROL_PRECIOS.md define la política objetivo de precios y sus condiciones de evidencia; prevalece sobre el bloqueo simplificado de este plan. La vigilancia externa solo alerta. Los datos DIAN/RUES se consultan vía Croma según SPEC; los mocks son respaldo.

## 1. Principio rector

**Validar antes de asignar, no auditar después de girar.** Todo el producto es una compuerta: cada peso pasa por `proveedor validado → cupo disponible → reserva → factura con recibido → pago`. Si una etapa no se cumple, la siguiente no existe.

Fuera del alcance de la demo: ejecución real de pagos bancarios. Dentro del alcance: login de demo con roles y separación de funciones (solo para acciones que escriben; leer es público). El login de producción (OIDC con Entra ID) queda como propuesta en [ADR 0002](adr/0002-roles-y-login.md). Se usan datos semilla identificados como sintéticos y fuentes públicas; DIAN/RUES vía Croma según SPEC. La integración con sistemas de entidades se especifica, sin afirmar un despliegue operativo.

## 2. Arquitectura

```mermaid
flowchart LR
  UI[App web<br/>Next.js] --> API[API / Server Actions]
  API --> GATE{Compuerta<br/>cola por emergencia}
  GATE -->|evento aceptado| CH[(ClickHouse<br/>libro append-only)]
  GATE -->|evento rechazado| CH
  CH --> MV[Vistas materializadas<br/>cuadre por rubro]
  CH --> RULES[Reglas de alerta<br/>SQL]
  SECOP[Datos abiertos<br/>SECOP II] --> CH
  MV --> UI
  RULES --> UI
```

**Decisiones:**

| Decisión | Por qué | Alternativa descartada |
|---|---|---|
| Libro **append-only** de eventos en ClickHouse (`MergeTree`) | auditoría completa, el cuadre se reconstruye a cualquier fecha, ClickHouse brilla en agregar millones de eventos | tablas mutables con UPDATE (pierde historia, ClickHouse es malo en updates) |
| Cuadre vía **vista materializada** (`SummingMergeTree`) por emergencia × rubro | el tablero lee una fila por rubro, instantáneo | `SUM` sobre todo el libro en cada carga (funciona en la demo, no escala) |
| La compuerta **serializa por emergencia** en la app (una cola en memoria) | ClickHouse no tiene transacciones multi-fila: dos asignaciones simultáneas podrían pasar ambas el chequeo de cupo | confiar en "leer saldo e insertar" sin lock → doble asignación |
| Rechazos también se guardan | el jurado ve que el sistema **bloqueó**, no solo que aprobó | solo guardar lo aprobado |
| Idempotencia con `insert_deduplication_token` = id del evento | un reintento no duplica una asignación | dedupe manual |
| Reglas de alerta en **SQL de ClickHouse** | mediana, MAD, ventanas de tiempo y joins con SECOP; reglas y números trazables | delegar cálculo o autorización a un modelo probabilístico |
| **Jev de TypeSafe AI** como evaluador semántico | juicios por atributo sobre evidencia, con probabilidades y revisión humana; primer piloto de comparabilidad en observación | una decisión global de aprobar/rechazar emitida por IA |

> **Riesgo conocido:** la cola en memoria vale para un solo proceso. En producción: lock distribuido (ClickHouse Keeper o un Postgres pequeño como fuente de verdad del cupo). Lo nombramos en el pitch como "siguiente paso", no lo construimos.

### Integración Jev (diseñada, pendiente de construir)

[JEV.md](JEV.md) fija la secuencia: contratos y fixtures → adaptador server-only y eventos persistidos → smoke sintético autenticado → piloto en observación → revisión asistida. La automatización requiere evaluación y metas acordadas en PARAMETROS §15. La API key no es requisito para construir contratos, política o fixtures.

El extractor y los validadores preparan pares con citas; Jev evalúa atributos; la política compone recomendaciones y el auditor confirma comparabilidad. La llamada se ejecuta fuera de la cola de cupos, y cualquier aprobación posterior revalida estado y presupuesto. Los eventos Jev viven separados del libro contable. F1 sigue siendo prioritario; la integración Jev no retrasa ni reemplaza las invariantes.

### Modelo de datos (borrador; `clickhouse-architect` lo cierra)

| Tabla | Contenido |
|---|---|
| `eventos_libro` | `id, emergencia_id, rubro, tipo (ADICION/REDUCCION/REPROGRAMACION/ASIGNACION/FACTURA/RECIBIDO/PAGO/RECHAZO), monto, proveedor_nit, ref_id, actor, motivo, ts` |
| `proveedores` | `nit, razon_social, fecha_matricula, ciiu, direccion, telefono, email, rep_legal, estado_rues, score, señales[]` |
| `facturas` | `id, asignacion_id, nit, numero, cufe, sha256, fecha, total, estado` |
| `factura_items` | `factura_id, item_catalogo, unidad, cantidad, precio_unitario` |
| `recibidos` | `factura_id, recibe, ts, lugar, cantidades, evidencia_url` |
| `precios_referencia` | `item_catalogo, region, fecha, precio_unitario, fuente` (de SECOP II) |
| `alertas` | `id, tipo, nivel, entidad, detalle_legible, ts` |
| `mv_cuadre_rubro` | `emergencia_id, rubro, tope, comprometido, causado, pagado` |

## 3. Pantallas (mínimas, las justas para la historia)

1. **Cuadre** (home): una tarjeta por rubro con barra tope/comprometido/causado/pagado y semáforo. Línea de tiempo de eventos de presupuesto.
2. **Proveedor**: buscar NIT → validar → score con cada señal explicada.
3. **Asignar**: elegir rubro + proveedor + monto → aprobado o **rechazado con el motivo**.
4. **Factura**: cargar factura (XML/PDF o formulario) + constancia de recibido → alertas en línea.
5. **Alertas**: lista priorizada, cada una con su número ("+89 % sobre la mediana").

## 4. Guion de demo en vivo (5 min; el video de entrega es de 60–90 s, ver SPEC §6)

**Preparación (antes de entrar):** validar una vez `890900608` en `/proveedores` (cualquier emergencia) dentro de las 24 h previas, para que en vivo salga de caché sin gastar créditos ni depender de la red. `db/escena.sh` crea una emergencia nueva por ensayo (`escena-<fecha-hora>`; no toca `sismo-demo`) y la deja así, todo vía compuerta y con usuarios sembrados (`coord1`, `aprob1`):

| Rubro | Estado inicial | Comprometido / tope | Por qué está ahí |
|---|---|---|---|
| `AGUA` | 🔴 BLOQUEADO | 400 M / 400 M (100 %) | momento del bloqueo por cupo |
| `SAL` | 🟠 CRITICO | 380 M / 400 M (95 %) | el recorte lo deja SOBREGIRADO |
| `ALB` | 🟡 ALERTA | ~407,5 M / 500 M (~81,5 %) | asignación aprobada que mueve la barra |
| `ALI` | 🟢 ABIERTO | 160 M / 400 M | contexto |
| `LOG`, `RES` | 🟢 ABIERTO | 0 | `RES` tiene saldo: absorbe primero el recorte |

Total vigente $2.000 M (3 actores verificados). Además hay dos actores que todavía no suman: `ONG Socorro` (`VERIFICADO`, compromiso de 500 M sin aportar) y `Donante anunciado` (`ANUNCIADO`, sin soporte). Las asignaciones de la escena a un mismo proveedor ya llenan la ventana de fraccionamiento (D5), por eso la asignación de 10 M a `ALB` se hace con `Albergues Andinos`, que no tiene asignaciones previas. El máximo por asignación es el 10 % del tope del rubro (`monto_max_temprano`, PARAMETROS §5): 40 M en `AGUA`/`SAL`, 50 M en `ALB`. Todos los montos del guion lo respetan; si se cambian parámetros, el script los lee, pero este guion hay que recalcularlo. La URL queda impresa: `/cuadre?e=<id>`. Ingresar como `coord1` (PIN `1234`).

| Min | Paso (quién hace clic) | Qué ve el jurado | Regla que actúa | Criterio |
|---|---|---|---|---|
| 0:00 | Abrir `/` (redirige al cuadre de la escena). Mostrar los 6 rubros y el panel «Lo que el sistema detuvo» en 0 | Una tarjeta por rubro con barra y semáforo; `AGUA` en rojo, `SAL` en naranja. «Ningún peso sale sin pasar la compuerta» | Semáforo PARAMETROS §2 (umbrales 80/95/100 %) | contexto, innovación |
| 0:30 | `compras1` abre `/proveedores?e=<id>` y valida el NIT real **890900608** (Almacenes Éxito). Luego baja a `Importadora Rapida SAS (sintetica)` | Éxito: score 0, ✅ `VALIDADO`, tabla S1–S8 con número, umbral, fuente (`rues/entity-by-nit`, `secop/profile`) y fecha del dato («Matrícula 1992-09-17: 12.380 días antes de la declaratoria», «1.172 contratos», «sin sanciones»); S2/S4/S5/S6 dicen «no evaluada» y por qué. El mensaje dice los créditos: **0 si sale de caché** (validado en las últimas 24 h), 11 si llama a Croma. Importadora: score 90, 🔴 `NO_VALIDADO` (de la semilla, sin desglose: «Sin evaluación registrada») | Score de proveedor, PARAMETROS §5; RUES y SECOP vía Croma con caché y tope de créditos (§11) | impacto, viabilidad |
| 1:00 | `coord1` asigna **10 M** a `ALB` con `Albergues Andinos` | Aprobada; la barra de `ALB` sube de ~81,5 % a ~83,5 % y sigue 🟡 ALERTA; aparece en el libro. (Con `Carpas del Pacifico`, que ya tiene 407,5 M en `ALB` esta semana, pide segunda firma: «posible fraccionamiento (D5) … > máximo por asignación $50.000.000») | Invariante 1: comprometido ≤ tope; uso < 95 % no pide segunda firma; D5 en asignaciones (PARAMETROS §3) | cupo |
| 1:30 | `coord1` asigna **30 M** a `AGUA` | **BLOQUEADO** grande y en rojo: «AGUA está BLOQUEADO: comprometido $400.000.000 de un tope de $400.000.000». El panel de detenidos pasa a 1 | Regla `CUPO` (uso ≥ `umbral_bloqueo`) | **cupo** |
| 1:50 | `coord1` asigna **60 M** a `ALB` (más que el máximo de 50 M) | Rechazado: «monto $60.000.000 > máximo por asignación $50.000.000». Panel: 2 | Regla `MONTO_MAX` | cupo |
| 2:10 | `coord1` asigna 10 M a `SAL` | Pide **segunda firma** con las dos razones: «uso tras asignar 98 %; posible fraccionamiento (D5) … exige 2 firmas distintas, hay 1»; `aprob1` firma con PIN `1234`; queda aprobada con ambas firmas | `aprobaciones_critico` (PARAMETROS §2) y `aprobaciones_fraccionamiento` (§3); separación de funciones: `coord1` no puede firmarse a sí mismo | cupo, auditoría |
| 2:25 | `coord1` asigna 10 M a `ALB` con `ARQHOSP SAS` (NIT 901655627, empresa real de SECOP, no persona natural). Luego, en `/auditoria`, la tarjeta «Del histórico a la compuerta (S10)» | Pide **segunda firma** por el historial: «historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27)»; `aprob1` firma con PIN `1234` y queda aprobada. Corte a `/auditoria`: «19 de 897 contratistas de la crisis pedirían segunda firma hoy» (10 por nivel ALTO o más y 9 personas naturales solo por A32, ADR 0033). Es una razón para revisar, no una prueba. Sin NIT, cédula ni nombre en lo que se muestra (ADR 0024) | S10 `historial` (PARAMETROS §5, ADR 0026): el peor contrato del proveedor en SECOP con nivel ≥ ALTO exige `aprobaciones_proveedor_alerta` firmas; el rechazo queda en el libro | auditoría, cupo |
| 2:40 | `coord1` hace un **recorte de 400 M** (actor `Cooperante`, retira su compromiso) | Pide **segunda firma**: «la reducción de $400.000.000 consume $100.000.000 de la reserva RES (tope $100.000.000 → $0): consumir reserva exige 2 firmas distintas, hay 1»; `aprob1` firma. Los 6 topes se recalculan al instante: `RES` absorbe sus 100 M primero, el resto se reparte por pesos; **`SAL` y `AGUA` pasan a SOBREGIRADO** («SAL comprometido $390 M > tope $336,8 M: sobregiro $53,2 M» según lo asignado antes) | Reducción: reserva absorbe primero y consumirla exige `aprobaciones_reserva` (PARAMETROS §2, ADR 0008: nadie vacía la reserva solo); evento `SOBREGIRO`; no se cancela nada | **recálculo** |
| 3:10 | **«¿Quién puede saltarse el bloqueo?»** `coord1` intenta una adición de 500 M del `Donante anunciado` | 🔴 «Rechazado por ACTOR: act-anun está ANUNCIADO: sin soporte verificado su compromiso no suma al total ni abre cupo». Nadie solo: ni el coordinador puede inventar presupuesto para reabrir un rubro | Adición solo de actor `VERIFICADO` y dentro de su compromiso (PARAMETROS §8, ADR 0007) | **cupo**, auditoría |
| 3:20 | `coord1` registra la **adición de 500 M** de `ONG Socorro` (verificado) | Pide **segunda firma** («adición de $500.000.000 > $200.000.000 (adicion_monto_segunda_firma)»); `aprob1` firma; `AGUA` y `SAL` se **reabren solas** (DESBLOQUEO en el libro con el tope antes→después) | Adición con actor verificado + segunda firma sobre el umbral; rubro bloqueado que recupera disponible se reabre | **recálculo** |
| 3:50 | Abrir `/factura?e=<id>` (la escena precargó 4 facturas de `ALB`). `pagador1` → «3 · Pagar» → **FE-1001** (carpas a $980.000, con recibido) → Girar | Pasa: «Giro de $19.600.000 por FE-1001»; la factura queda `PAGADA` y el pagado de `ALB` sube en el cuadre | Invariante 3 (pagado ≤ causado); recibido de otro usuario | ciclo de pago |
| 4:00 | `pagador1` intenta pagar **FE-1100** (colchonetas, sin recibido) | 🔴 «Rechazado por I3: la factura FE-1100 no tiene constancia de recibido (PENDIENTE_SOPORTE): no hay pago sin factura con recibido» | Invariante 3, PARAMETROS §6 | **pago sin recibido** |
| 4:10 | `compras1` → «1 · Cargar factura» → asignación `<id>:ALB:0`, ítem Carpa, número `FE-1001-B`, CUFE `cufe-<id>-FE-1001` (el de FE-1001) | 🔴 «Rechazado por D1: CUFE repetido: la factura FE-1001-B repite el CUFE de la FE-1001». Con el número `FE1001` (renumerado) y otro CUFE: 🔴 D2 «Número + NIT repetido» | D1/D2 (número normalizado) decididos dentro de la cola (PARAMETROS §3) | **duplicado** |
| 4:20 | `pagador1` intenta pagar **FE-1090** (10 carpas a $1.850.000, con recibido) | 🔴 «Rechazado por SOBREPRECIO: Carpa familiar 4 personas a $1.850.000; techo $980.000 (+89 %) > límite ×1,5: pago retenido hasta resolución autorizada». La tabla de facturas ya mostraba la alerta desde que se cargó | Sobreprecio contra el precio techo del catálogo, `sobreprecio_bloqueo` (PARAMETROS §4) | **sobreprecio** |
| 4:22 | `compras1` → «Pagos retenidos» → FE-1090 · SOBREPRECIO → RESUELTA con justificación; pide **segunda firma**: `aprob1` firma. FE-1090 la cargó `compras2` en la escena: si `compras2` pidiera la resolución, o la firmara, 🔴 R1 (quien carga una factura no libera su retención, ADR 0008). `pagador1` vuelve a pagar FE-1090 | Pasa: «Giro … · retención liberada por resolución de SOBREPRECIO». El libro muestra el evento `RESOLUCION` con las dos firmas | Única salida de una retención: `RESOLVER_ALERTA` con dos firmas (PARAMETROS §4, ADR 0007) | auditoría |
| 4:25 | `pagador1` intenta pagar **FE-1200** (kits de cocina cuyo recibido registró él: en la escena también es `RECEPTOR`) | 🔴 «Rechazado por R1: pagador1 registró el recibido de la factura FE-1200 y no puede registrar su pago». Con `receptor1` el botón dice «requiere rol PAGADOR» | Separación de funciones (PARAMETROS §17) | auditoría |
| 4:30 | Volver al cuadre. Mostrar «Lo que el sistema detuvo»: cantidad por regla y monto bloqueado. Abrir `/observacion` y mostrar el conteo de alertas C4 de severidad alta (el resto, aparte) | Cada bloqueo quedó con quién y por qué; la vigilancia externa de SECOP solo alerta | RECHAZO en el libro (append-only); C4 solo severidad alta (PARAMETROS §14) | auditoría, ClickHouse |
| 4:50 | Consulta de ClickHouse en vivo: cuadre a la fecha anterior al recorte (`db/queries/02_cuadre_a_fecha.sql`) | Libro completo; se reconstruye el estado de antes y de después | Libro append-only | ClickHouse |

Los montos de los pasos 1:00–3:20 están verificados contra la escena que crea el script; con montos mayores la compuerta rechaza por `MONTO_MAX`. Las facturas del ciclo (3:50–4:25) las precarga `db/escena.sh` pasando por la compuerta (FE-1001 sana con recibido, FE-1090 con sobreprecio y recibido, FE-1100 sin recibido, FE-1200 recibida por `pagador1`); el script imprime el CUFE de cada una. Necesita el catálogo con precio techo de `db/semilla_demo.sql` (cargado una vez en la base).

## 5. Cronograma (ajustar a la duración real del hackathon)

Expresado en % del tiempo total para que sirva igual en 24 h o 48 h.

| Fase | % | Entregable | Agentes |
|---|---|---|---|
| F0 — Cimientos | 10 % | ClickHouse Cloud arriba, esquema, app vacía desplegada | `clickhouse-architect` |
| F1 — Libro y cupos | 30 % | eventos de presupuesto, asignación con bloqueo, recálculo, cuadre por rubro. **Tests de invariantes.** | `budget-engine` + `clickhouse-architect` |
| F2 — Proveedor + factura + recibido | 20 % | flujo mínimo PNUD completo | `budget-engine` + `procurement-expert` |
| F3 — Alertas | 15 % | D1–D5, sobreprecio, score de proveedor | `fraud-detector` + `data-seeder` |
| F4 — Datos y UI de historia | 15 % | semilla con fraudes plantados, pantallas del guion | `data-seeder` + `demo-director` |
| F5 — Ensayo | 10 % | 3 ensayos cronometrados, juez simulado, plan B grabado | `jury-simulator` + `demo-director` |

**Puntos de corte** (si vamos atrasados se recorta en este orden): D5 fraccionamiento → S5 vínculos compartidos → precios de SECOP (queda solo mediana local) → pantalla de alertas separada (queda inline). **Nunca se recorta F1.**

## 6. Definición de terminado

- [ ] Las 4 invariantes tienen test y pasan.
- [ ] Recorte y adición en vivo funcionan en la demo sin recargar datos.
- [ ] Cada alerta muestra su número y su regla.
- [ ] El guion completo corre en < 5 min, 3 veces seguidas sin fallar.
- [ ] Video de respaldo grabado por si falla la red.
- [ ] `jury-simulator` puntúa ≥ 4/5 en cada criterio.
