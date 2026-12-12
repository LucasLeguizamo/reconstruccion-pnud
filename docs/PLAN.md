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

| Min | Paso | Criterio que demuestra |
|---|---|---|
| 0:00 | Cuadre de "Sismo 10 de agosto": 6 rubros, $2.000 M, varios actores | contexto |
| 0:30 | Validar proveedor sano → ✅ score 5. Validar uno creado hace 12 días con CIIU de software → 🔴 score 65 | mínimo PNUD + proveedor atípico |
| 1:15 | Asignar $300 M a Albergue con el proveedor sano → aprobado, barra se mueve | mínimo PNUD |
| 1:45 | Intentar asignar en Agua por encima del disponible → **BLOQUEADO** con motivo | **cupo** |
| 2:15 | Recorte de $400 M en vivo → topes se recalculan, Reserva absorbe primero, Salud queda **SOBREGIRADO** | **recálculo** |
| 3:00 | Adición de $300 M → Agua se reabre sola | **recálculo** |
| 3:30 | Cargar factura con recibido → causado sube. Cargar la misma otra vez → 🔴 CUFE repetido | mínimo PNUD + duplicado |
| 4:00 | Factura con carpas a +89 % → 🔴 sobreprecio, pago bloqueado | sobreprecio |
| 4:30 | Cuadre final: todo cuadra, cada bloqueo quedó en el libro con quién y por qué. Consulta de ClickHouse en vivo | ClickHouse + auditoría |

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
