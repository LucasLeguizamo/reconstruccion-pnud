# ADR-0014: Señal S9 «capacidad» en la compuerta: lo asignado frente al patrimonio en RUES pide segunda firma antes de girar

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0010](0010-score-de-auditoria.md) (A17/A27, mismos umbrales y puntos) · [0011](0011-regimen-especial-de-emergencia.md) (NORMATIVA §7.6 X4 y §7.8) · [0008](0008-reserva-firmas-y-d4-agregado.md) (firmas de un APROBADOR vigente) · [PARAMETROS.md](../PARAMETROS.md) §5 y §21

## Contexto

El jurado señaló que la auditoría del histórico es ex post y no se conecta con la compuerta, que es la tesis del producto: controlar antes de girar. El caso más claro está en SECOP: la Fundación Prosperidad y Futuro del Pacífico (NIT 901894980) recibió $10.100 M en contratos de la crisis con un patrimonio de $89 M en RUES (renovación 2026, año fiscal 2025), 113 veces. La auditoría lo marca con A27 después de firmado. La compuerta no lo veía: el score de proveedor (S1-S8) se calcula al validar y no mira cuánto se le va a asignar.

NORMATIVA §7.6 (X4) da la base: la capacidad financiera es parte del RUP, exento en contratación directa, y queda el deber de verificar y el principio de economía. Propone ALERTA y segunda firma por encima de un múltiplo, y §7.8 reserva el bloqueo a lo que la ley prohíbe.

## Decisión

1. **S9 se evalúa al asignar, dentro de `evaluar()`** (función pura): razón = (asignado − liberado al mismo NIT en la emergencia + la asignación nueva) / patrimonio del último estado financiero de RUES. El año de RUES es el de renovación y reporta el año fiscal anterior; el detalle dice los dos.
2. **Mismas claves que A17/A27** (`aud_capacidad_multiplo`, `aud_capacidad_multiplo_grave`, `aud_puntos_A17`, `aud_puntos_A27`), no claves nuevas: un solo número calibrado con el histórico para la auditoría y la compuerta. Un override por emergencia mueve solo la compuerta, porque la auditoría lee `emergencia_id = 'auditoria'`. La dirección en que aflojan ya está en PARAMETROS §16.
3. **Efecto: segunda firma, nunca rechazo por sí sola.** Si la razón supera `aud_capacidad_multiplo`, la asignación exige `aprobaciones_proveedor_alerta` firmas distintas de un APROBADOR vigente, como un proveedor `VALIDADO_CON_ALERTA`. Sin ellas se rechaza con regla `S9`: el rechazo queda en el libro, la alerta `S9` lleva la razón y el umbral, y la UI abre el modal de segunda firma (`pideFirma`). Si falta firma por varias reglas a la vez, la regla es `FIRMAS` y el motivo las nombra todas.
4. **Los puntos (20 ALERTA, 40 ALTA) son severidad de la señal, no se suman al score de validación** ni cambian `proveedores.estado`. Sumarlos llevaría al caso real a `NO_VALIDADO` (30 + 40) y la compuerta lo rechazaría sin ruta humana, en contra de §7.8.
5. **Sin dato no se inventa**: sin estados financieros en `croma_cache`, o con patrimonio ≤ 0 (la razón no se define), S9 no dispara y queda «sin dato» con el motivo. La compuerta no llama a Croma al asignar (la cola por emergencia no espera la red); la respuesta de RUES la trae la validación del proveedor y se lee sin TTL, porque el balance es anual.
6. **Registro append-only**: cada evaluación de S9, dispare o no, va a `proveedor_senales` con `evaluacion_id` = id del pedido (el `Enum8` de `codigo` suma `S9`). `13_integridad_libro` exige en I5 las firmas a toda `ASIGNACION` con S9 disparada y excluye S9 del score de evaluación que usan I4b e I5. `/auditoria` enlaza A17/A27 con S9.

## Alternativas descartadas

- **Claves nuevas `s9_*` en §5**: dos números para la misma pregunta que pueden divergir sin que nadie lo note. Se reusan las de §21.
- **Rechazar sobre 50×**: X4 no autoriza a afirmar que el proveedor no puede cumplir; una fundación puede ejecutar con recursos que no están en su balance. El control es que dos personas lo vean y firmen.
- **Sumar los puntos al score y recalcular el estado del proveedor**: el estado es de la validación (S1-S8) y lo comparten todas sus asignaciones. S9 depende de cada asignación.
- **Consultar Croma al asignar**: gasta créditos dentro de la cola y la vuelve dependiente de la red. Validar el proveedor ya guarda la respuesta de RUES.

## Consecuencias

- La tesis se ve con un caso real: la asignación que en SECOP se firmó sin más, en la compuerta pide dos firmas antes de firmarse (test «caso real» en `web/test/compuerta.test.ts`, con la cifra de `croma_cache`).
- La cobertura depende de que RUES tenga estados financieros del NIT: las ESAL y empresas nuevas pueden no tenerlos, y S9 queda «sin dato» a la vista.
- El patrimonio es de un año fiscal atrás: un proveedor que capitalizó este año aparece con menos capacidad de la que tiene. La salida es la segunda firma, con la justificación en el motivo.
