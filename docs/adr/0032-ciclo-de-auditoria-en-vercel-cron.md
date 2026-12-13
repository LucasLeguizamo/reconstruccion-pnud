# ADR-0032: El ciclo de auditoría corre en un cron de Vercel, con el SQL en un solo lugar

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: reemplaza el punto 8 («Programación en GitHub Actions») y la alternativa descartada «Cron en Vercel» de [0022](0022-ciclo-de-auditoria-programado.md) · [0031](0031-compuerta-en-varias-instancias.md) · [0030](0030-valores-con-decimales-de-secop.md) · [PARAMETROS.md](../PARAMETROS.md) §21 «Ciclo de auditoría»

## Contexto

- ADR 0022 programó el ciclo en GitHub Actions porque el ciclo corría scripts de shell y Node. La web se va a desplegar en Vercel. Mantener los secretos de ClickHouse y Croma también en GitHub, con un runner aparte, es un segundo lugar que operar.
- El SQL de las ingestas vivía dentro de los scripts de bash (`db/ingesta_*.sh`, `db/agentes/correr.sh`, `db/auditoria/correr.sh`). Portarlo a TypeScript copiándolo dejaría dos versiones de cada regla. Ya pasó con la lectura de valores con decimales (ADR 0030): hubo que corregirla en cada script.
- Medido el 13-dic-2026 contra una base de prueba (`pnud_cron_test`). datos.gov.co es lo lento: SECOP contratos 44–71 s, procesos 66–92 s, TVEC 17–24 s. El ciclo seguido pasa de 200 s. Una función de Vercel tiene tope de duración (PARAMETROS §21), y el plan Hobby no lo deja subir.
- Medido por la ruta con `next dev`:
  - `fase=ingesta` contra `pnud_cron_test`: 67 s. Lo marca el carril más lento, `secop_procesos` (66 s); `fngrd` 5 s, `secop_contratos` 44 s, `tvec` 18 s, `amp` 2 s, `historial_proveedor` 0,5 s sin NIT nuevos.
  - `fase=auditoria` contra `pnud`: 22 s (`agentes` 4 s, corrida 12 s).
  - `fase=todo` contra `pnud_cron_test`: 123 s.
- ClickHouse Cloud llega a datos.gov.co: `url()` acepta como argumento expresiones constantes y subconsultas escalares sobre `parametros_vigentes`. Así ClickHouse lee el CSV de Socrata directo, y el que orquesta no mueve los datos.
- La compuerta escribe desde varias instancias con un turno en `compuerta_turnos` (ADR 0031). El ciclo no es la compuerta: no escribe en el libro, solo en tablas de observación y auditoría, y no toma ese turno. Lo que hace falta es que dos ciclos no se pisen.

## Decisión

1. **El SQL de cada paso vive en archivos `.sql`, y bash y TypeScript corren los mismos.**
   - `db/ingesta/*.sql`: FNGRD, contratos y procesos SECOP, TVEC, techos del AMP, precios del histórico e historial de proveedores. Cada archivo lee la fuente con `INSERT … SELECT … FROM url('https://www.datos.gov.co/…')`. Los filtros SoQL se arman en SQL desde `parametros_vigentes`, y las variantes del NIT (dígito de verificación de la DIAN) también. `db/nit_variantes.py` deja de usarse.
   - `db/agentes/alertas.sql` es la plantilla de C1–C5.
   - `db/auditoria/corrida.sql` es la corrida: incluye las reglas 30 y 41 con `__INCLUIR(…)__`.
   - `db/queries/46` da los contratistas pendientes de Croma y `47` los CRÍTICO nuevos del resumen.
   - Los dos ejecutores siguen el mismo contrato: `db/sql.sh` (bash) y `web/lib/ciclo/sql.ts`. Parten el archivo como `db/apply.sh`, pasan parámetros de ClickHouse, imprimen lo que devuelve cada `SELECT` y fallan con `throwIf` cuando falta un parámetro o un control no cuadra.
   - Los scripts de `db/` quedan como envoltorios de esos archivos. `db/ciclo.sh` sigue para correr el ciclo a mano.
   - La lógica de Croma (`web/scripts/auditoria.ts`) pasa a `web/lib/auditoria/croma.ts`, y el script queda como su consola.
2. **Ruta `GET /api/cron/ciclo`, protegida con `CRON_SECRET`.**
   - Vercel manda `Authorization: Bearer $CRON_SECRET`. Sin la variable en el servidor, la ruta responde 503 y no corre para nadie; con otro secreto, 401.
   - El parámetro `fase` vale `ingesta`, `auditoria` o `todo`. Los opcionales son `presupuesto`, que reemplaza `ciclo_croma_presupuesto` en ese ciclo (0 = no consulta Croma), y `forzar=1`.
   - Responde 200 (OK o ya corrió), 409 (otro ciclo en curso) o 500 (algún paso falló). El cuerpo lleva los pasos, el delta (`db/queries/44`), los CRÍTICO nuevos y el resumen, que también va al log de la función.
3. **Dos entradas en `web/vercel.json`**, porque el ciclo entero no cabe con holgura en el tope de una función:
   - `ingesta` (pasos 1–8) en tres carriles paralelos que no se leen entre sí: `fngrd → secop_contratos → historial_proveedor`, `secop_procesos` y `tvec → amp → historico`;
   - `auditoria` (pasos 9–12 y delta), una hora después. En Hobby un cron corre en cualquier minuto de su hora, así que la hora de diferencia mantiene el orden.

   La auditoría toma el estado de `secop_contratos` de la última ingesta, para omitir Croma y reputación si falló. `maxDuration` y el margen están en PARAMETROS §21. Un paso que no alcanza a empezar antes del tope menos el margen queda `OMITIDO` con el motivo, y corre en el ciclo siguiente.
4. **Un ciclo a la vez.** Cada invocación escribe en `ciclo_corridas` una fila `paso = 'ciclo'` (orden 0), `INICIADO`. Después lee con `select_sequential_consistency` los ciclos sin cierre de la ventana (tope de la función + 60 s):
   - el más antiguo sigue (empate: el menor `ciclo_id`);
   - los demás cierran su fila como `OMITIDO`, con el ciclo que los bloqueó, y responden 409.

   El `ciclo_id` lleva un sufijo al azar (`ciclo-<ms>-<hex>`), para que dos entregas en el mismo milisegundo no compartan turno. Una función que muere a mitad deja su `INICIADO`, que deja de bloquear al pasar la ventana.
5. **Idempotente.** Las ingestas son `ReplacingMergeTree` por su clave natural. La corrida de auditoría es append-only, con `insert_deduplication_token = <corrida>-<sentencia>`. Si la misma fase ya terminó OK dentro de las horas de PARAMETROS §21, la ruta no la repite y responde `YA_CORRIO`, salvo `forzar=1`. Sin esto, una entrega doble del cron dejaría un delta vacío contra una corrida idéntica.
6. **El paso `schema` queda `OMITIDO` en el cron.** El cron no corre DDL: `db/schema.sql` se aplica con `db/apply.sh` al desplegar, como antes del ciclo (ADR 0022, «Enum de roles»). Aplicarlo cada día desde una función tomaría 45 s del tope y ejecutaría `ALTER` sin revisión.
7. **Croma con las mismas reglas de ADR 0022:**
   - un presupuesto por ciclo;
   - nunca se gasta sin presupuesto: sin el parámetro, con 0 o sin `CROMA_API_KEY`, los pasos quedan `OMITIDO` y no llaman;
   - antes de cada NIT se verifica que el embudo completo cabe;
   - lo que gasta `croma_contratistas` se descuenta antes de darle el resto a `reputacion`.
8. **Se borra `.github/workflows/ciclo-auditoria.yml`.** Las variables que hay que poner en el proyecto de Vercel son `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD`, `CROMA_API_KEY` y `CRON_SECRET` (al azar, de al menos 16 caracteres). `PNUD_DB` es opcional y por defecto vale `pnud`.

## Alternativas descartadas

- **Traer el CSV de datos.gov.co a la función y reenviarlo a ClickHouse.** El dato cruzaría la función dos veces y la transformación quedaría en TypeScript. Con `url()`, ClickHouse lo lee y la regla queda en el SQL.
- **Copiar el SQL de los scripts a TypeScript.** Serían dos fuentes de la misma regla, que ya divergieron una vez (ADR 0030).
- **Una sola entrada del cron.** Medido, el ciclo seguido supera 200 s, con datos.gov.co variable, y el plan Hobby no pasa de 300 s.
- **Vercel Schedules con objetivo de función privada.** Es el reemplazo de los Cron Jobs: no expone la ruta y no necesita secreto. Pero está en beta, y la ruta también sirve para lanzar el ciclo a mano. Se migra con el mismo nombre de paso cuando salga de beta: `handleSchedule` y `schedule/v1beta`.
- **El turno de la compuerta (`compuerta_turnos`, ADR 0031) o una tabla de lock aparte.** Ese turno excluye escrituras en el libro por clave. El ciclo no escribe en el libro, y no debe frenar la compuerta mientras corre ni ser frenado por ella. `ciclo_corridas` ya es la bitácora append-only del ciclo: la fila `ciclo` sirve de turno y de registro a la vez, sin otra tabla.
- **Vercel Workflow.** Daría durabilidad entre pasos, pero sería otra dependencia en beta. Con dos fases y carriles en paralelo, el ciclo entra en el tope de la función.

## Consecuencias

- **Plan de Vercel:**
  - en Hobby cada cron corre una vez al día y en cualquier minuto de su hora, con funciones de 300 s como máximo;
  - en Pro la hora es exacta, y la función puede llegar a 800 s cambiando el valor de PARAMETROS §21 y `maxDuration` de la ruta;
  - los Cron Jobs son una función legada de Vercel: hay que migrarlos a Schedules cuando Vercel lo pida.
- `db/ciclo.sh` (bash) y `web/lib/ciclo/ciclo.ts` (cron) repiten la orquestación: orden, dependencias y bitácora. No repiten SQL. Un paso nuevo se agrega en los dos.
- `ciclo_corridas` recibe una fila `ciclo` (orden 0) por invocación del cron. `v_ciclo_pasos` la muestra como un paso más.
- Lo que antes iba al resumen del run de Actions ahora va al log de la función y al cuerpo de la respuesta. `/auditoria` y `/api/v1/contratos/auditoria/delta` no cambian.
- La ingesta depende de que ClickHouse Cloud alcance datos.gov.co. Si el portal no responde, el paso queda `ERROR` con el mensaje de ClickHouse y sus dependientes quedan `OMITIDO`, igual que en ADR 0022.
- El ciclo no cubre `historial_proveedor` completo en el cron, solo los NIT nuevos (`solo_nuevos`), igual que ADR 0022. Una relectura completa se corre a mano con `db/ingesta_historial_proveedor.sh`.
