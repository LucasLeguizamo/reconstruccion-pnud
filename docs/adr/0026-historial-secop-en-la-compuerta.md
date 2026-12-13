# ADR-0026: Señal S10 «historial»: el peor contrato del proveedor en SECOP pide segunda firma antes de asignarle

**Estado**: Aceptada (ampliada por [0033](0033-a32-pide-segunda-firma-en-s10.md): una regla de `gate_historial_reglas_firma`, A32, también dispara S10 sin importar el nivel)
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) (reemplaza en parte su consecuencia «el score no bloquea nada») · [0014](0014-capacidad-en-la-compuerta.md) (S9, el mismo patrón) · [0024](0024-persona-natural-efectiva-ley-1581.md) · [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) · [PARAMETROS.md](../PARAMETROS.md) §5 y §21

## Contexto

- El jurado señaló como la mayor brecha de innovación que **el histórico no alimenta la compuerta**. La auditoría de SECOP (`v_score_contrato`, ADR 0010) da a cada contrato un score, un nivel `CRITICO`/`ALTO`/`MEDIO`/`BAJO` y el desglose por regla, pero solo se veía en `/auditoria`. ADR 0010 lo dejaba escrito: «el score no bloquea nada ni escribe en el libro».
- La tesis del producto es controlar antes de girar. Si un contratista tiene en SECOP un contrato `CRITICO` (por ejemplo `CO1.PCCNTR.10044137`, score 85 con A15, A21 y A27), la compuerta lo dejaba recibir una asignación nueva con una sola firma.
- S9 (ADR 0014) ya resolvió el mismo problema para A17/A27: la señal se evalúa al asignar dentro de `evaluar()`, pide segunda firma, nunca rechaza por sí sola, y el rechazo por falta de firma queda en el libro.
- En la corrida `aud-1797155357179`, 10 de los 898 contratistas de la crisis tienen al menos un contrato en `ALTO` o más (13 contratos; ninguno es persona natural): `db/queries/45_gate_historial.sql`.

## Decisión

1. **S10 se evalúa al asignar, dentro de `evaluar()`** (`historialSecop()` en `web/lib/compuerta.ts`, función pura). `libro.ts` (`leerHistorial`) le pasa al proveedor los contratos que tiene en `v_score_contrato` (última corrida) y los cortes `aud_nivel_*_min` vigentes de la auditoría. Toma el contrato de mayor score.
2. **Un solo número nuevo**, `gate_historial_nivel_min` (`ALTO`, PARAMETROS §5): el nivel desde el que dispara. Los cortes en puntos son los de §21, no se duplican. Las firmas son `aprobaciones_proveedor_alerta`, como S9 y un proveedor `VALIDADO_CON_ALERTA`. Es una clave de texto: un valor que no sea `MEDIO`, `ALTO` o `CRITICO` hace fallar `leerEstado` (falla cerrado), y la función pura lo trata como `BAJO` (más firmas, no menos).
3. **Efecto: segunda firma, nunca rechazo por sí sola.** Sin las firmas, la asignación se rechaza con regla `S10` (o `FIRMAS` si faltan por varias reglas). El `RECHAZO` queda en `eventos_libro` con el motivo «historial (S10): Dispara: historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27); 1 de 1 contrato(s) del proveedor en SECOP (corrida …) con nivel ≥ ALTO (score ≥ 40) (gate_historial_nivel_min)…». La alerta `S10` lleva el score como valor, el corte como umbral y, en la evidencia, el contrato, el nivel, las reglas y cuántos contratos superan el umbral. La UI abre el modal de segunda firma (`pideFirma`).
4. **Es una razón para revisar, no una prueba.** No cambia `proveedores.estado` ni suma al score de validación (0 puntos en `proveedor_senales`). El score de auditoría es una prioridad de revisión (ADR 0010) y puede venir de reglas condicionadas. El control es que dos personas lo vean antes de comprometer recursos.
5. **Cruce sin exponer a la persona (ADR 0024).** Por NIT tal cual, sin dígito de verificación o con él (SECOP trae las dos formas), y por el hash `PN-` que la ingesta guarda para la persona natural (`SHA-256` del documento, 16 hex, mismo cálculo que `db/ingesta_secop.sh`). La cédula usada como NIT cruza por el documento. Ningún texto de S10 (motivo, alerta, señal, `/auditoria`, consulta 45) lleva NIT, cédula ni nombre: solo el contrato, el nivel, el score y las reglas.
6. **Registro append-only.** Toda evaluación de S10, dispare o no, va a `proveedor_senales` (`codigo = 'S10'`, `fuente = 'SECOP'`, `evaluacion_id` = id del pedido; el `Enum8` suma `S10` en el mismo `ALTER` que S9). `13_integridad_libro` exige en I5 las firmas a toda `ASIGNACION` con S10 disparada y excluye S10 del score de evaluación (I4b).
7. **Visible en `/auditoria`.** La tarjeta «Del histórico a la compuerta (S10)» muestra cuántos contratistas de la crisis pedirían segunda firma hoy y los peores contratos. El detalle de un contrato `ALTO` o más dice que asignarle a ese contratista exige segunda firma.

## Alternativas descartadas

- **Rechazar sin ruta humana a quien tenga un contrato `CRITICO`.** El score suma indicadores (`CONDICIONADA`) y evidencias que pueden estar vencidas (ADR 0025). La ley reserva el bloqueo a las inhabilidades en firme (NORMATIVA §7.8), que ya cubre S8.
- **Sumar el score de auditoría al score del proveedor (S1–S8).** Mezclaría la validación con la observación externa y podría dejar al proveedor `NO_VALIDADO` sin que nadie lo decida, igual que se descartó en ADR 0014.
- **Un umbral en puntos (`gate_historial_score_min`).** Duplicaría los cortes de §21 y podría divergir del nivel que muestra `/auditoria`. Con el nivel, la compuerta y el tablero dicen lo mismo.
- **Leer `nit_proveedor` de `v_score_contrato`.** Para la persona natural sale vacío (ADR 0024). Se cruza por `proveedor_id`, que es interno, y nunca se muestra.

## Consecuencias

- El histórico deja de ser solo un tablero: 10 contratistas reales de la crisis pedirían hoy una segunda firma en la compuerta por su historial. El test «S10 caso real» de `web/test/compuerta.test.ts` lo muestra con `CO1.PCCNTR.10044137`, y el test «en vivo» lee el historial de la base con `leerHistorial`.
- S10 depende de la última corrida de la auditoría: un contratista nuevo en SECOP entra en la compuerta cuando corre el ciclo (ADR 0022). Sin contratos en SECOP no dispara, porque A22 ya mira el poco historial.
- La compuerta hace una consulta más al asignar (unos 0,6 s sobre `v_score_contrato`), en paralelo con la del patrimonio. Si falla, la asignación falla: no se asigna sin mirar el historial.
