# ADR-0010: Score de auditoría de cada contrato SECOP, con régimen legal, tipo de regla y desglose que suma exacto

**Estado**: Aceptada (calibración preliminar); la consecuencia «el score no bloquea nada» queda reemplazada en parte por [0026](0026-historial-secop-en-la-compuerta.md)
**Fecha**: 2026-12-12
**Relacionadas**: [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) (usa `v_contratos_std`, `v_linea_base_unspsc`, C2 y C4 calibrados) · 0011 (PR #32, régimen especial de emergencia, NORMATIVA §7) · [0003](0003-lectura-publica-y-api-para-agentes.md) (lectura pública) · [PARAMETROS.md](../PARAMETROS.md) §21 · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md)

## Contexto

Los agentes C1-C5 (PLAN, `db/agentes`) disparan alertas sueltas sobre `contratos_observados`, pero no dicen cuánto preocupa un contrato ni por qué. Queremos un puntaje por contrato para los 9.295 del histórico de urgencia manifiesta, y que el jurado vea cada punto con su regla, su número y su fuente.

Un análisis ingenuo aplica la Ley 80 a todo y marca como irregular casi toda la contratación del sismo: contratación directa sobre la menor cuantía, plazos largos, adiciones de más del 50 %. La investigación legal (PR #32, NORMATIVA §7, ADR 0011) dice que en la crisis rigen tres regímenes: el del art. 66 de la Ley 1523 (FNGRD y sus ejecutores, derecho privado), la urgencia que el Decreto Legislativo 1420 de 2026 da por comprobada (entidades del ámbito del sismo) y la urgencia manifiesta ordinaria. En los tres siguen los principios (CP arts. 209 y 267; Ley 80 art. 23), las inhabilidades, la publicación en SECOP II y el control fiscal. El DL 1420 exceptúa reglas puntuales, entre ellas el tope del 50 % de las adiciones.

## Decisión

1. **Una fila por contrato × regla incumplida**, append-only, en `hallazgos_contrato`. Cada fila lleva la corrida, la regla, el tipo de regla, la aplicación, el régimen del contrato, la condición en texto, el valor observado, el umbral, la unidad, la severidad, los puntos, los puntos en régimen ordinario, la fuente (`SECOP_DATOS_ABIERTOS` o `CROMA:<tool>`), la URL de SECOP y el hash de los parámetros usados. Cada corrida (`db/auditoria/correr.sh`) agrega filas y nunca borra. `v_score_contrato` lee la última corrida, de la misma forma que `parametros_vigentes` lee la última versión.
2. **Score = least(Σ puntos, `aud_score_tope`)**. El desglose es la lista de las mismas filas, así que siempre suma exacto los puntos brutos; `verificar.sh` lo comprueba. Los cortes del nivel, los puntos, la severidad, el tipo y la aplicación de cada regla viven en una sola tabla de PARAMETROS §21 y en la semilla. `parametros_md_vs_seed.py` lee esa tabla.
3. **Régimen del contrato.** Es `v_contratos_std.regimen` (PR #30, NORMATIVA §7.2) y no se recalcula aquí:
   - `ESPECIAL_DESASTRE`: SNGRD, art. 66.
   - `URGENCIA_MANIFIESTA_DL1420`.
   - `URGENCIA_MANIFIESTA_ORDINARIA`.
   - `ORDINARIO`.

   Las reglas que miden contra la línea base o los umbrales de C1-C4 solo miran contratos de urgencia, la población calibrada.
4. **Tipo de regla.** Hay cuatro: `PROCEDIMIENTO_LEY80`, `PRINCIPIO`, `CONTRATISTA` y `CALIDAD_DATO`.
   - En `ESPECIAL_DESASTRE` y `URGENCIA_MANIFIESTA_DL1420`, una regla `PROCEDIMIENTO_LEY80` **se registra con 0 puntos**. Su condición dice «habría sido irregular en régimen ordinario» y `puntos_ordinario` conserva lo que sumaría.
   - A18 (contratación directa sobre la menor cuantía) tampoco suma en `URGENCIA_MANIFIESTA_ORDINARIA`, que es causal legal de contratación directa.
   - Así se reportan dos cifras: la del análisis ingenuo (`score_ordinario`) y la correcta (`score`).
5. **Aplicación.** Según la clasificación de NORMATIVA §7:
   - `APLICA`: incumplimiento.
   - `CONDICIONADA`: indicador. Pesa pocos puntos y su texto empieza por «Indicador, no prueba irregularidad». Son condicionadas el fraccionamiento, la concentración, el monto atípico, la ejecución sobre lo contratado, el proveedor nuevo o sin historial y la matrícula reciente.
   - `PENDIENTE`: regla reservada con 0 puntos hasta que haya una fuente que la mida. Son pendientes el precio unitario frente a la TVEC, la investigación abierta no en firme (CP art. 29), el contrato no publicado, el art. 66 sin recursos del FNGRD, la adición sin justificación publicada y el envío a la Contraloría.
6. **El peso se carga en el contratista.**
   - Experiencia: A15, contrato de la crisis mayor que `aud_experiencia_multiplo` (10) × su mayor contrato previo, según el perfil SECOP de Croma. La compuerta sigue con `s4_multiplo` (5), que en la auditoría disparaba en el 69 % de los 15 mayores contratistas.
   - Antecedentes en firme: A11.
   - Vínculos: A16, representante legal compartido según RUES y SECOP. El RUB de beneficiario final no es consultable (Ley 2195 art. 13).
   - Capacidad: A17 (> 10 ×) y A27 (> 50 ×), adjudicado en la crisis frente al patrimonio del último balance en RUES. El año de RUES es el de renovación y reporta el año fiscal anterior.
   - Insolvencia: A28, proceso activo según Supersociedades (Ley 1116), solo informativa.
   - Matrícula: A12 si es reciente y A21 si no está renovada.
   - Sin historial: A22.
   - Antecedentes: solo una inhabilidad o sanción en firme es grave (A11). Una investigación abierta queda reservada en A20 (CP art. 29).
   - Esas reglas solo miran a los proveedores auditados con Croma (`web/scripts/auditoria.ts`, con presupuesto duro por proceso, caché y ledger), que hoy son los 20 de mayor valor en la crisis.
7. **Publicidad por entidad (A29)**: es una regla de principio que se evalúa por entidad y no suma al score de ningún contrato (`db/queries/36`). Señala a las entidades del régimen especial que no tienen en SECOP II contratos del sismo con fecha.
8. **Lectura pública**: `GET /api/v1/contratos/auditoria` (embudo y tabla paginada con desglose) y `GET /api/v1/contratos/auditoria/{id}`. La allowlist es `score_contrato` en `redaccion.ts`, y para persona natural `nit_proveedor` sale vacío.

## Alternativas descartadas

- **Score como suma ponderada normalizada (0-1)**: no se explica con «regla y número». Se descarta por la regla 3 de AGENTS.
- **Borrar las reglas de procedimiento en la crisis**: escondería justo lo que el jurado tiene que ver, qué habría marcado un auditor que no conoce el régimen especial. Se registran con 0 puntos.
- **Recalcular el score al leer (vista sin corridas)**: las reglas de Croma dependen de la caché y del presupuesto. Una corrida fija, con el hash de sus parámetros, se puede auditar y repetir.
- **Esperar la investigación legal para cerrar**: la clasificación entra como parámetros (`aud_tipo_*`, `aud_aplicacion_*`). Si la investigación cambia una regla, el cambio es una versión nueva en `parametros` y no requiere tocar código.

## Consecuencias

- Los puntos son **calibración preliminar**. Cambiarlos es insertar una versión en `parametros` y volver a correr la auditoría. `db/auditoria/realinear_parametros.sql` alinea una base ya sembrada con el md.
- La cobertura de las reglas que usan Croma es parcial: A1 cubre 211 contratos con modificaciones leídas y A11/A12/A15-A17/A21/A22 cubren 20 proveedores. AUDITORIA_CRISIS.md la declara.
- El score no bloquea nada ni escribe en el libro: es observación externa, igual que C1-C5.
