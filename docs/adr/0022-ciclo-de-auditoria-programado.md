# ADR-0022: Ciclo de auditoría programado, con presupuesto de Croma por ciclo y delta entre corridas

**Estado**: Aceptada; el punto 8 (programación en GitHub Actions) y la alternativa «Cron en Vercel» quedan reemplazados por [0032](0032-ciclo-de-auditoria-en-vercel-cron.md)
**Fecha**: 2026-12-13
**Relacionadas**: [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) · [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) · [0015](0015-experiencia-y-precio-unitario-con-datos-abiertos.md) · [0016](0016-procesos-contra-contratos-y-universo-art66.md) · [0018](0018-fngrd-sismo-se-audita-por-transferencias.md) · [PARAMETROS.md](../PARAMETROS.md) §11 y §21 «Ciclo de auditoría» · [HISTORICO.md](../HISTORICO.md) · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md)

## Contexto

- La auditoría de contratos (ADR 0010) corría a mano: alguien lanzaba las ingestas, los agentes C1–C5 y `db/auditoria/correr.sh`, y comparaba a ojo con la corrida anterior. SECOP publica contratos nuevos todos los días, y la crisis sigue contratando.
- Croma cuesta créditos. La cuenta tiene un tope (`croma_creditos_tope_demo`, §11) y ya se gastó buena parte en los 20 mayores contratistas. Cerca de 255 contratistas de la crisis siguen sin verificar.
- Los datasets de datos.gov.co (`jbjy-vk9h`, `p6dx-8zbt`, `rgxm-mmea`) se recargan enteros cada día: `:updated_at` es el mismo en todas las filas. En `jbjy-vk9h`, además, `ultima_actualizacion` viene vacía en el 38 % de los contratos de urgencia. No hay una fecha fiable para leer solo lo nuevo.
- Una corrida nueva sin comparación no dice qué cambió: 17.290 contratos con su score no se revisan de nuevo cada día.

## Decisión

1. **`db/ciclo.sh` orquesta el ciclo, idempotente.** En orden: schema, FNGRD (antes que SECOP, porque `ingesta_secop.sh` lee `operadores_fngrd`), contratos SECOP, procesos SECOP (si existe `db/ingesta_procesos_secop.sh`), TVEC, AMP, histórico (solo publicar precios de la TVEC si llegaron órdenes nuevas o no hay ninguno), historial de proveedores (solo NIT nuevos), agentes C1–C5, Croma para contratistas nuevos, reputación (si existe `db/reputacion.sh`) y corrida de auditoría con id `<ciclo>-aud`.
2. **Cada paso queda en `ciclo_corridas`, append-only.** Una fila `INICIADO` al empezar y otra `OK`, `ERROR` u `OMITIDO` al terminar, con inicio, fin, duración, filas nuevas de su tabla, corrida y error. Un `ERROR` sin texto de error o un `OMITIDO` sin motivo los rechaza un `CONSTRAINT`. `v_ciclo_pasos` da el último estado por paso; uno que se quedó en `INICIADO` murió a mitad.
3. **Un paso que falla no tumba el ciclo.** Se registra, se omiten solo los pasos que dependen de él (SECOP ← FNGRD; histórico ← TVEC; historial, Croma y reputación ← contratos SECOP) y el resto corre. Al final el ciclo sale con 1.
4. **Lectura completa, no incremental, de los datasets que se recargan enteros.** Releer SECOP, procesos y la TVEC toma segundos y es idempotente: son ReplacingMergeTree por su clave natural. Lo caro sí es incremental: el historial de proveedores (`HIST_SOLO_NUEVOS=1`) solo pide los NIT de la crisis que todavía no tienen fila para el corte, porque los contratos previos a la crisis no cambian.
5. **Croma con presupuesto duro por ciclo** (`ciclo_croma_presupuesto`, §21):
   - `web/scripts/auditoria.ts nuevos` consulta solo contratistas con NIT de la crisis que nunca se auditaron ni tienen perfil en `croma_cache`, de mayor a menor valor.
   - El embudo es `secop/profile` + `rues/entity-by-nit`, sin Procuraduría.
   - Antes de cada NIT verifica que el embudo completo cabe en lo que queda. Si no cabe, para: no hay contratistas medio auditados.
   - Lo que no entra queda `NO_AUDITADO`. El resumen del ciclo, `/auditoria` y la API dicen cuántos son y por cuánto valor.
   - Con presupuesto 0, sin `CROMA_API_KEY` o sin el parámetro, el paso queda `OMITIDO` y no llama. El presupuesto es uno por ciclo: lo que gasta este paso se descuenta antes de darle el resto a `db/reputacion.sh`, que recibe la base y los créditos que quedan (`db/reputacion.sh <base> <créditos>`, también en `REPUTACION_PRESUPUESTO`).
   - El tope de cuenta `croma_creditos_tope_demo` sigue rigiendo encima.
6. **`v_auditoria_delta` compara la última corrida con la anterior.** Una fila por cambio:
   - `ENTRA_MEDIO_O_MAS`, `SALE_MEDIO_O_MAS` o `CAMBIO_NIVEL` (con `critico_nuevo`);
   - `HALLAZGO_NUEVO` y `HALLAZGO_DESAPARECIDO` por (contrato, regla);
   - `CONTRATISTA_AUDITADO`: NIT verificado con Croma por primera vez entre las dos corridas, según el primer `proveedor_senales`.

   Los puntos son los que dejó cada corrida con sus parámetros (`hallazgos_contrato`, append-only). Los dos niveles se cortan con los `aud_nivel_*_min` vigentes, para comparar con la misma vara. `db/queries/44_auditoria_delta_resumen.sql` da las cifras. Sin corrida anterior, la vista está vacía.
7. **Publicación.** `/auditoria` muestra «Desde la corrida anterior» con esas cifras y los contratos que entran a MEDIO o más. `/api/v1/contratos/auditoria/delta` los expone con OpenAPI y la allowlist de `redaccion.ts`: el NIT de una persona natural sale vacío.
8. **Programación en GitHub Actions** (`.github/workflows/ciclo-auditoria.yml`):
   - `schedule` diario; la frecuencia es un dato operativo de §21. También se lanza a mano con `workflow_dispatch`, que acepta un presupuesto de Croma para ese ciclo.
   - Un `concurrency` group sin cancelar evita que dos ciclos se pisen.
   - Lee `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` y `CROMA_API_KEY` de los secretos del repositorio.
   - Sin los de ClickHouse, sale limpio con un aviso. Sin `CROMA_API_KEY`, corre sin Croma.
   - Si hay contratos CRÍTICO nuevos, el resumen del run (`GITHUB_STEP_SUMMARY`) trae la tabla del delta y un aviso. No manda correos ni crea issues.
   - Aplica `db/schema.sql` de la rama tal cual.

## Alternativas descartadas

- **Ingesta incremental por `:updated_at` o `ultima_actualizacion`.** La primera es la misma en todas las filas, porque el portal recarga el dataset entero. La segunda falta en el 38 % de las filas: se perderían contratos.
- **Reusar `auditoria_corridas` para la bitácora del ciclo.** Mezcla dos granos: una corrida de reglas y los pasos de un ciclo que puede no correr la auditoría. `ciclo_corridas` guarda el `corrida_id` cuando hay una.
- **Guardar una foto del nivel de cada contrato por corrida.** Duplica lo que ya está en `hallazgos_contrato`, que es append-only. Además, las corridas anteriores a este ADR no tendrían foto.
- **Comparar con los cortes de nivel de cada corrida.** Un cambio de `aud_nivel_*_min` haría «cambiar» miles de contratos sin que cambie ningún hecho.
- **Gastar Croma en los mayores contratistas aunque ya estén en caché vencida.** Pagaría dos veces por el mismo contratista. El ciclo solo paga por los que nunca se consultaron.
- **Alertas por correo o issues automáticos.** Generan ruido y piden datos de contacto. El resumen del run y `/auditoria` alcanzan para el piloto.
- **Cron en Vercel o en ClickHouse.** El ciclo corre scripts de shell y Node contra datos abiertos. Actions ya tiene los runners, los secretos y el registro de cada corrida.

## Consecuencias

- **Enum de roles.** La base `pnud` tiene en `roles_asignados.rol` tres roles que no están en ninguna rama: `CONTRATISTA`, `PROVEEDOR` y `CONTROL` (8 a 10, 5 filas). Un `ALTER ... MODIFY COLUMN rol` que no los incluya intenta quitarlos, y ClickHouse lo prohíbe sobre una columna de clave. Por eso `db/apply.sh` se detenía ahí y no aplicaba lo que venía después. Desde este PR, `db/schema.sql` los declara al final del Enum (cambio aditivo, solo metadatos), así que el paso `schema` del ciclo pasa también en Actions. La aplicación sigue con los roles de ADR 0002: el login no ofrece esos tres. Si la sesión que los creó sube su código, debe reusar los mismos números.
- Un ciclo diario con el presupuesto por defecto verifica dos contratistas nuevos al día. Con unos 255 pendientes, cubrirlos todos toma meses o un presupuesto mayor. El tope de cuenta corta antes si se acaba el plan.
- Los contratos que ingresan en un ciclo y tienen hallazgos aparecen como entradas desde `SIN_HALLAZGOS`: el delta no distingue un contrato nuevo en la base de uno viejo que empezó a incumplir.
- S5 (representante compartido) en el modo `nuevos` se compara solo dentro del lote del ciclo, no contra los ya auditados.
- Los secretos del repositorio los agrega una persona. El workflow no crea ni modifica secretos.
