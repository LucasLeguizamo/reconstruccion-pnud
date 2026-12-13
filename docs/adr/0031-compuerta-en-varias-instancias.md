# ADR-0031: La compuerta escribe desde varias instancias con un turno en ClickHouse y un reverso compensatorio

**Estado**: Aceptada (reemplaza la restricción de instancia única de [0027](0027-instancia-unica-de-la-compuerta.md))
**Fecha**: 2026-12-13
**Relacionadas**: [0027](0027-instancia-unica-de-la-compuerta.md) · [0006](0006-ciclo-de-pago-en-la-compuerta.md) · [0014](0014-capacidad-en-la-compuerta.md) · [0026](0026-historial-secop-en-la-compuerta.md) · [SPEC.md](../SPEC.md) §5 · [AGENTES.md](../AGENTES.md) · [PARAMETROS.md](../PARAMETROS.md) §2 «Concurrencia de la compuerta»

## Contexto

- Decisión del usuario: toda la app corre en Vercel, también la compuerta en vivo.
- ADR 0027 serializaba con una cola en memoria por emergencia (`enCola`). Por eso `instanciaUnica()` impedía escribir en Vercel: cada invocación puede caer en otra instancia, y dos instancias podían leer el mismo disponible y pasar las dos.
- En Vercel hay más de dos instancias. Promover un despliegue no apaga el anterior: el viejo sigue atendiendo pedidos hasta terminar. Durante un tiempo, dos despliegues escriben el mismo libro.
- ClickHouse no tiene transacciones de varias filas ni compare-and-set. ClickHouse Cloud (SharedMergeTree) sí garantiza dos cosas. Un `INSERT` confirmado ya quedó en Keeper con quórum. Un `SELECT` con `select_sequential_consistency = 1` ve todo `INSERT` confirmado antes de empezar ([SharedMergeTree, «Consistency»](https://clickhouse.com/docs/cloud/reference/shared-merge-tree)). La compuerta ya leía así.
- El repo no tiene Redis ni Postgres. La única base compartida es ClickHouse Cloud en AWS us-east-1.

## Decisión

### 1. Turno por clave en ClickHouse (`web/lib/turno.ts`, tabla `compuerta_turnos`)

Es exclusión mutua con plazo, construida con lo que ClickHouse sí garantiza: escribir y después leer.

1. **Mirar.** Si hay un turno vivo de otro, se espera sin pedir.
2. **Pedir.** `INSERT` de una fila `PIDE` con un token propio. El vencimiento es `now64()` del servidor más `compuerta_turno_ms`, así que todas las instancias se comparan contra el mismo reloj.
3. **Leer** con lectura fuerte. El turno es mío solo si el único `PIDE` vivo (sin `SUELTA` y sin vencer) es el mío.
4. **Ceder.** Si veo otro, escribo `SUELTA` para el mío y reintento con espera exponencial y azar (`compuerta_reintento_min_ms` a `compuerta_reintento_max_ms`), hasta `compuerta_espera_max_ms`.

**Por qué excluye.** Si A y B piden a la vez, el último en confirmar su `PIDE` lee después de los dos `INSERT` y ve al otro, así que no entra. Que los dos se vean y se retiren cuesta un reintento, nunca la exclusión.

**Valla.** El que tiene el turno no escribe el libro si le quedan menos de `compuerta_turno_margen_ms`: `Turno.exigir()` lanza `TurnoVencido`. El plazo local empieza antes de mandar el `PIDE`, así que vence antes que el del servidor.

**Si la instancia muere**, su turno vence solo. `compuerta_turnos` es append-only, igual que el libro: pedir y soltar son filas nuevas, y un TTL de un día la limpia. Nunca hay `UPDATE` ni `DELETE`.

`enCola(clave, fn, c)` conserva la cola en memoria por clave. Dentro de una instancia, los pedidos esperan su turno sin ir a ClickHouse. Además, toma el turno de la clave en la base del cliente `c`. Lo usan:

- `registrar()` (emergencia);
- `/parametros` (`parametros:<e>`);
- las PQR (`pqr:<id>`, `pqr-origen:…`);
- las píldoras (`pildora:<id>`).

`instanciaUnica()` se elimina.

### 2. Defensa en profundidad: relectura y reverso (el punto 4.1 de ADR 0027)

Después de escribir una `ASIGNACION` aceptada, `registrar()` relee el estado con lectura fuerte. Si el rubro quedó por encima del tope, revierte la asignación entera con eventos nuevos:

- una `LIBERACION` regla `CONCURRENCIA`, con `asignacion_id`;
- un `RECHAZO` `CONCURRENCIA` con el motivo y los números (comprometido, tope, exceso). El jurado ve lo bloqueado (regla 5).

La decisión es la función pura `reversoPorConcurrencia(estado, evento)` en `compuerta.ts`. El usuario recibe el `RECHAZO` en la misma respuesta.

**Por qué el tope se sostiene.** Sea M, entre las asignaciones que no se revirtieron, la última en confirmar. M releyó después de su propio `INSERT`, así que vio todas las demás que quedaron. No vio exceso. Entonces la suma de las que quedaron cabe en el tope. Si dos instancias ven el exceso, se revierten las dos: se pierde una asignación válida, nunca un peso de más. El test de propiedades lo comprueba con 500 líneas de tiempo al azar.

**Sin turno, igual se protege.** Un reintento del mismo pedido (mismo id) que encuentra su `ASIGNACION` repite la relectura. Si la instancia cayó entre escribir y releer, el reintento hace el reverso.

**`13_integridad_libro` (I1)** saca de la serie la asignación revertida junto con su `LIBERACION` `CONCURRENCIA`. Cualquier otra asignación sobre el tope sigue fallando I1.

**No se usa el tipo `SOBREGIRO`** para esto. Ese tipo marca o borra la aceptación del sobregiro de un rubro (ADR 0005), y un reverso no debe tocarla. Tampoco es un sobregiro: después del reverso el rubro queda dentro del tope.

### 3. Turno que no llega

Si el turno no llega en `compuerta_espera_max_ms` (`SinTurno`), o vence antes de escribir (`TurnoVencido`), el pedido no se evaluó. Queda un `RECHAZO` `TURNO` con otro id (`<id>:turno:<ms>`) que dice cuánto se esperó. El mismo pedido se puede reenviar.

### 4. Lo que no cambia

- `evaluar()` sigue siendo pura y es la única que decide.
- Las 4 invariantes no cambian.
- Un pedido que pide otra firma sigue quedando como `RECHAZO` antes del modal (#69): `rechazoPorFirma()` simula fuera del turno y registra dentro.
- La idempotencia sigue igual: `insert_deduplication_token` = id del evento.

## Alternativas descartadas

- **Vercel Queues con `maxConcurrency: 1`.**
  - El límite es por grupo de consumidores, no por emergencia. Serializaría todas las emergencias en una sola fila.
  - Los temas se parten por id de despliegue: dos despliegues vivos son dos filas.
  - La entrega es al menos una vez, sin FIFO. Un mensaje cuyo plazo vence se entrega otra vez mientras el primero sigue corriendo.
  - El usuario tendría que esperar el resultado consultando el libro.
  - Está en beta y exige `vercel link` y OIDC para probar en local. El test entre procesos no podría correr sin un proyecto enlazado.
- **Vercel Workflow con concurrencia 1 por clave.** El Workflow SDK todavía no tiene una cola por clave donde las corridas esperen su turno. Su documentación dice que los locks nativos por clave «están en desarrollo» y recomienda mantener el lock propio dentro de los pasos ([concurrency controls](https://github.com/vercel/workflow/discussions/301)). El `singleton` por token descarta la corrida que se superpone en vez de hacerla esperar. Además, agrega pasos durables y replay a una operación que dura menos de un segundo y tiene que responder en la misma petición.
- **Redis/Upstash (`SET NX PX`) o Postgres (`pg_advisory_xact_lock`).** Es la exclusión más limpia y más barata por operación. Pero obliga al usuario a crear e integrar otro servicio del Marketplace antes de desplegar. Y la compuerta dependería de dos bases para una escritura. Queda como siguiente paso si el volumen lo pide (ver Consecuencias).
- **Solo el reverso, sin turno.** Mantiene el tope, pero con N pedidos simultáneos pueden revertirse todos y no pasar ninguno. El test pide que pase exactamente uno.
- **Solo el turno, sin reverso.** Una instancia que escribió con el turno vencido rompería I1 sin dejar rastro.

## Consecuencias

- La app entera se puede desplegar en Vercel, y las escrituras funcionan desde cualquier instancia y desde dos despliegues a la vez.
- Cada operación de la compuerta suma 3 o 4 viajes a ClickHouse (mirar, pedir, leer, soltar). Una `ASIGNACION` aceptada suma además una relectura. Con las funciones en `iad1`, junto a ClickHouse en us-east-1, son milisegundos. Desde otra región serían cientos.
- Con muchas escrituras por segundo en una misma emergencia, el turno en una tabla append-only es el cuello de botella. El paso siguiente es un dueño del cupo con exclusión nativa (Postgres o Redis del Marketplace), sin cambiar `evaluar()` ni el reverso.
- Mientras alguien tiene el turno, el libro puede mostrar `comprometido > tope` durante los milisegundos entre el `INSERT` y el reverso, pero solo si alguien escribió con el turno vencido. La consulta 13 lo lee neto del reverso.
- `pnpm test:cola` incluye la prueba entre procesos: dos `node` independientes, 4 asignaciones cada uno, por los últimos 10 M de un rubro. Evidencia de una corrida (salida cruda, SHA y estadísticas de `compuerta_turnos`): [concurrencia-multiproceso-2026-12-13](../evaluaciones/concurrencia-multiproceso-2026-12-13.md).
