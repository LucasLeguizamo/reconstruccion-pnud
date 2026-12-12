# ADR-0001: Parámetros versionados en ClickHouse, lectura única y cambios en vivo por emergencia

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0002](0002-roles-y-login.md) (quién puede cambiar parámetros) · [PARAMETROS.md](../PARAMETROS.md) §16 · [SCHEMA.md](../SCHEMA.md)

## Contexto

Todos los umbrales, pesos y topes del sistema están en `docs/PARAMETROS.md` (regla 1 de AGENTS.md) y se siembran en la tabla `parametros` de ClickHouse como versión 1 con `emergencia_id = '*'`. Teníamos tres problemas:

1. **Dos fuentes que podían divergir.** Nada comprobaba que el md y la semilla de `db/schema.sql` dijeran lo mismo.
2. **Lectura copiada y con un bug.** Cada consulta tenía su propio CTE `prm` para elegir el valor vigente (~16 copias). Los agentes C1–C4 leían solo `'*'`: no veían los overrides de su emergencia.
3. **Sin forma auditable de cambiar un umbral en vivo.** El jurado pide que todo cambio de topes sea auditable (SPEC §5) y una emergencia real necesita ajustar umbrales sin desplegar código.

## Decisión

**PARAMETROS.md es la referencia humana de los valores por defecto; ClickHouse es la fuente en ejecución.**

- La semilla v1 global `'*'` de `db/schema.sql` se verifica contra el md con `db/test/parametros_md_vs_seed.py` (sección 10 de `db/test/verificar.sh`). Si difieren, el test falla.
- **Lectura única**: la vista parametrizada `parametros_vigentes(emergencia_id, a_fecha)`. Prioridad: override de la emergencia > global `'*'`; dentro de cada uno, la última fila por `(vigente_desde, version)`; solo filas con `vigente_desde <= a_fecha`. Un global más nuevo no tapa un override. Ninguna consulta, agente ni código de la app lee `parametros` de otra forma (excepción: `11_auditoria`, que lista el historial completo a propósito). Ya implementada (PR #10); arregló el bug de C1–C4.
- **Cambios en vivo** desde la pantalla `/parametros`:
  - solo crea **overrides por emergencia**; el global `'*'` cambia únicamente por semilla o migración revisada en un PR;
  - solo rol `SUPERVISOR` (ADR 0002);
  - valida tipo, unidad, rango y orden entre claves (reglas en PARAMETROS §16);
  - motivo obligatorio;
  - cada cambio es una **fila nueva** (append-only, `version` mayor); nunca `UPDATE`/`DELETE`;
  - un cambio rechazado queda como alerta regla `P1` con la regla y el número que falló.
- **No retroactivo.** `vigente_desde` es el instante del cambio, nunca una fecha pasada. Cada alerta guarda el umbral con que se disparó (`alertas.umbral`). El semáforo actual se recalcula al leer con los umbrales vigentes; el cuadre a una fecha (`02_cuadre_a_fecha`, `12_wow`) usa los umbrales vigentes **a esa fecha**.
- **Los pesos de rubro no se cambian en `/parametros`.** Siguen siendo eventos `REPROGRAMACION` del libro (Σ = 1.000.000 ppm, lo exige un `CONSTRAINT`). `peso_inicial_*` y `rubro_reserva` solo definen el arranque de una emergencia.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| **Fuente en JSON/YAML** versionado en el repo, del que se generan md y semilla | Un tercer artefacto que mantener, y no resuelve los cambios en vivo: un cambio en una emergencia activa no puede esperar un despliegue. El md ya es legible para el jurado y el test md↔semilla da la misma garantía con menos piezas. |
| **Dos vistas** (una para el valor actual y otra para el valor a fecha, o una para global y otra para emergencia) | Repite la lógica de prioridad en dos sitios: la misma clase de copia que causó el bug de C1–C4. Una vista parametrizada con `a_fecha` cubre ambos casos (`now64(3)` o la fecha pedida). |
| **Global `'*'` editable desde la UI** | Un clic cambiaría los umbrales de todas las emergencias a la vez, incluidas las cerradas que se auditan a fecha. El global es política del sistema: cambia con revisión de código (semilla/migración), que además actualiza PARAMETROS.md y pasa el test. |
| Pesos de rubro editables en `/parametros` | Mover un peso cambia topes y puede dejar rubros `SOBREGIRADO`. Eso es un movimiento del libro, con sus invariantes y su línea de tiempo, no un ajuste de configuración. |
| Cambio retroactivo (`vigente_desde` en el pasado) | Reescribiría la historia: una alerta ya emitida o un semáforo pasado cambiarían al mirar el cuadre a fecha. Rompe la auditoría. |

## Consecuencias

**Positivas**
- Un solo lugar para leer parámetros; el override por emergencia funciona en todas las consultas y agentes.
- Todo cambio tiene quién, cuándo, por qué y versión; el cuadre se reproduce a cualquier fecha con los umbrales de esa fecha.
- El md no puede quedar desactualizado respecto a la semilla sin que el test lo detecte.

**Negativas**
- Cambiar un valor por defecto exige tocar dos archivos (md y `schema.sql`) en el mismo PR.
- El test md↔semilla depende de la forma de las tablas del md: solo lee tablas con encabezado exacto `| Parámetro | Valor |`. Las tablas nuevas sin valor sembrado deben usar otro encabezado (p. ej. `Valor propuesto`).
- Las reglas de orden entre claves viven en la app (`/parametros`), no en ClickHouse: una fila insertada a mano en la base las saltaría. Mitigación: usuario de base de la app sin permisos para el resto (pendiente en SCHEMA.md) y alertas `P1` visibles.

**Riesgos**
- Varias claves de unidad `ratio` en la semilla son en realidad factores ≥ 1 (`sobreprecio_alerta`, `sobreprecio_bloqueo`, `prima_emergencia`, `d6_tolerancia_necesidad`). La validación las trata como factores (PARAMETROS §16) reconociéndolas por clave en `web/lib/parametros.ts` (pantalla `/parametros`). Se descartó migrar su unidad a `'factor'`: exigía una fila v2 global en cada base ya sembrada (cambia el conteo de `parametros` que prueba `verificar.sh`) sin cambiar ningún valor ni regla. Si se agrega una unidad `factor`, va primero a §16 y luego a la semilla.
