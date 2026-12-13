# ADR-0027: La compuerta escribe desde una sola instancia; el lock distribuido queda como camino de subida

**Estado**: Reemplazada por [0031](0031-compuerta-en-varias-instancias.md) en la instancia única (`instanciaUnica()` ya no existe: la compuerta escribe desde varias instancias con un turno en ClickHouse y el reverso del punto 4.1)
**Fecha**: 2026-12-13
**Relacionadas**: [SPEC.md](../SPEC.md) §5 (riesgo conocido) · [AGENTES.md](../AGENTES.md) (despliegue con Eve) · [0006](0006-ciclo-de-pago-en-la-compuerta.md) · [0026](0026-historial-secop-en-la-compuerta.md) · [PARAMETROS.md](../PARAMETROS.md) §2

## Contexto

- ClickHouse no tiene transacciones de varias filas. La compuerta lee el disponible y después inserta: es seguro solo si nadie asigna en medio.
- `web/lib/libro.ts` serializa con una cola en memoria por emergencia (`enCola`). Excluye dentro de un proceso Node y no entre procesos.
- El jurado lo señaló: con dos servidores, dos asignaciones pueden leer el mismo saldo y pasar las dos, y `comprometido ≤ tope` se rompe. El test puro «sin la cola, dos asignaciones evaluadas sobre el mismo saldo…» (`web/test/compuerta.test.ts`) lo muestra.
- El repositorio no tiene configuración de Vercel (`vercel.json`, `.vercel/`) ni un proyecto enlazado. SPEC ya fija el despliegue como un servicio Node persistente (o local). Pero nada impedía levantar la app en funciones serverless o con PM2 en modo cluster.

## Decisión

1. **Una sola instancia escribe el libro, y el código lo exige.** `instanciaUnica()` en `libro.ts` falla cerrado, antes de entrar a la cola, en estos entornos:
   - funciones de Vercel (`VERCEL`);
   - AWS Lambda (`AWS_LAMBDA_FUNCTION_NAME`);
   - un worker de `node:cluster` o de PM2 en modo cluster (`NODE_APP_INSTANCE`).
   La operación no se registra y el error dice por qué. Nadie puede comprometer cupo desde un entorno donde la cola no excluye. Leer sigue funcionando en todos.
2. **Despliegue**: `next start` en un solo proceso y una sola réplica, como dice SPEC. Esto no se puede verificar desde dentro del proceso. Dos contenedores con `next start` detrás de un balanceador pasan el chequeo. Esa garantía es del despliegue, y este ADR la deja escrita.
3. **Test de concurrencia dentro del proceso** (`web/test/cola.test.ts`, base temporal). Dos asignaciones simultáneas se disputan los últimos 10 M del rubro. Pasa exactamente una, la otra queda como `RECHAZO` `CUPO` en el libro y `comprometido = tope`. Este test se suma al de 50 asignaciones simultáneas que ya existía.
4. **Camino de subida** a varias instancias, en este orden, sin reescribir `evaluar()`:
   1. **Relectura con consistencia fuerte y reverso compensatorio.** Después del `INSERT`, la compuerta relee el rubro con `select_sequential_consistency = 1` (ya lo usa para leer). Si el comprometido pasa el tope, ordena las asignaciones del rubro por `(ts, id)`. Cada instancia revierte solo las suyas que quedan por encima del tope en ese orden. El orden es el mismo para todas, así que dos instancias nunca se revierten entre sí. El reverso es un evento nuevo (append-only): una `LIBERACION` por el monto completo con regla `CONCURRENCIA` y la referencia a la asignación. Además queda un `RECHAZO` `CONCURRENCIA` para que el jurado vea lo bloqueado (regla 5). Durante unos milisegundos el libro puede mostrar `comprometido > tope`. Las consultas de integridad (`13_integridad_libro`) tendrían que leerlo neto de reversos.
   2. **Lock distribuido** (ClickHouse Keeper o un Postgres pequeño como dueño del cupo por emergencia). Evita la ventana del punto anterior. Cuesta otro servicio en el camino de cada asignación.
   3. Si la web va a Vercel (AGENTES.md), la compuerta sale a un servicio Node persistente y la web le habla por HTTP con autenticación de servicio. Mientras no exista ese servicio, el punto 1 de la decisión impide escribir desde allí.

## Alternativas descartadas

- **Implementar ya la relectura y el reverso.** Toca el cuadre, la consulta 13 y la UI del reverso, más de lo que cabía en esta entrega. Una invariante que se rompe por unos milisegundos tiene que explicarse en la demo. Con una sola instancia no hace falta.
- **Confiar en `insert_deduplication_token`.** Deduplica reintentos del mismo pedido, no dos pedidos distintos que compiten por el mismo saldo.
- **Dejarlo solo documentado.** El riesgo ya estaba en SPEC §5 y nada impedía desplegar mal. Ahora falla cerrado.

## Consecuencias

- Un despliegue en Vercel o con PM2 en modo cluster no puede comprometer cupo: las escrituras fallan con el motivo hasta que exista la compuerta separada.
- Escalar horizontalmente las escrituras exige el punto 4.1 o el 4.2. Las lecturas (tablero, API pública, auditoría) escalan sin cambio.
- El límite queda marcado en el código: el comentario `ponytail` de `libro.ts` cita este ADR.
