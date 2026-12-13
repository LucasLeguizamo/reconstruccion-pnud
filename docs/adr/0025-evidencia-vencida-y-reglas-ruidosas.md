# ADR-0025: Evidencia vencida (A17, A27, A21) y alcance de las reglas ruidosas (A3, A6, A13)

**Estado**: Aceptada (calibración preliminar)
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) (el patrón) · [0023](0023-reputacion-de-contratistas-con-croma.md) · [PARAMETROS.md](../PARAMETROS.md) §21 «Calibración (ADR 0025)»

## Contexto

El jurado encontró dos problemas de calibración en la corrida `aud-1797146904724`.

1. **Evidencia vencida.** Los 5 casos CRITICO de la crisis salían de A27 y A21, y alguno comparaba un patrimonio de RUES de hace años con un contrato de 2026. El contrato `CO1.PCCNTR.10122230` usaba el balance de 2012 («122,1 veces») y sumaba los 40 puntos de A27 completos. RUES publica el balance del año fiscal anterior a la renovación: con una renovación 2013, el dato es del 31 de diciembre de 2012.
2. **Reglas ruidosas.** A6 marcaba 3.909 contratos con puntos, A13 y A3 también eran muy amplias. Nadie había medido la tasa de acierto de cada regla.

La tasa de acierto de cada regla sobre los 17.290 contratos puntuados de la corrida anterior (los contratos de la crisis son 985):

| Regla | Antes: contratos (% del universo) | Antes: crisis (% de 985) | Después: contratos (% del universo) | Después: crisis (% de 985) |
|---|---|---|---|---|
| A6 objeto sin mención de la emergencia | 4.003 (23,2 %) | 119 (12,1 %) | 119 (0,7 %) | 119 (12,1 %) |
| A13 fecha o valor faltante | 1.890 (10,9 %) | 40 (4,1 %) | 40 (0,2 %) | 40 (4,1 %) |
| A3 plazo de urgencia > 6 meses | 1.776 (10,3 %) | 7 (0,7 %) | 7 (0,04 %) | 7 (0,7 %) |
| A5 rubro OTRO (0 puntos) | 1.337 (7,7 %) | 52 (5,3 %) | igual | igual |
| A18 contratación directa sobre la menor cuantía | 770 (4,5 %) | 49 (5,0 %) | igual | igual |
| A19 objeto no nombra el sismo (DL 1420) | 485 (2,8 %) | 485 (49,2 %) | igual | igual |
| A10 monto alto para su UNSPSC | 217 (1,3 %) | 20 (2,0 %) | igual | igual |
| A8 concentración | 92 (0,5 %) | 5 (0,5 %) | igual | igual |
| A22 poco historial en SECOP | 83 (0,5 %) | 83 (8,4 %) | igual | igual |
| A7 fraccionamiento | 59 (0,3 %) | 0 | igual | igual |
| A2 facturado sobre lo contratado | 50 (0,3 %) | 1 (0,1 %) | igual | igual |
| A9 monto atípico | 41 (0,2 %) | 22 (2,2 %) | igual | igual |
| A21 matrícula no renovada | 35 (0,2 %) | 23 (2,3 %) | 15 (0,1 %) | 7 (0,7 %) |
| A15 desproporcionado a su experiencia | 23 (0,1 %) | 23 (2,3 %) | igual | igual |
| A17 desproporcionado a su patrimonio | 21 (0,1 %) | 21 (2,1 %) | igual (1 vencida) | igual |
| A27 muy desproporcionado a su patrimonio | 12 (0,1 %) | 12 (1,2 %) | igual (1 vencida) | igual |
| A12, A16, A1, A4, A28 | 7, 6, 4, 4, 2 | 4, 5, 4, 4, 2 | igual | igual |

Tres reglas marcaban a más del 10 % del universo (A6, A13, A3). Casi todo era el histórico anterior al sismo: 3.734 de los hallazgos de A6 y 1.764 de A3 eran de contratos de urgencia de antes del 10 de agosto de 2026, para los que «no menciona el sismo» o «plazo mayor a seis meses de calamidad» no mide nada. A13 marcaba 1.218 contratos sin fecha de firma, que son justo los que `v_contratos_std` clasifica como periodo `OTRO`; la calidad de datos del histórico ya la mide la consulta 17.

## Decisión

1. **`EVIDENCIA_VENCIDA` en A17 y A27.** Si el cierre del año fiscal del balance de RUES (31 de diciembre del año de renovación menos uno) está a más de `aud_evidencia_vigencia_meses` (24) de la firma, el hallazgo se registra igual, con la aplicación `EVIDENCIA_VENCIDA` y `aud_puntos_evidencia_vencida` puntos (0). El texto de la condición lo dice y trae la fecha: «el patrimonio es el del balance al 2012-12-31, 166 meses antes de la firma; la evidencia vale hasta 24 meses. No se puntúa como hallazgo vigente: razón para revisar con un dato actual». El número observado (122,1 veces) sigue visible. Con 24 meses, un balance 2024 (renovación 2025) vale hasta diciembre de 2026: los 11 contratos de crisis de A27 con balance reciente conservan sus 40 puntos. Los dos hallazgos vencidos son el de 2012 (A27) y uno de 2015 (A17).
2. **A21: el año de renovación no vence; el estado sí.** «Última renovación para 2013» es un hecho que era igual de cierto en 2025 que hoy: no es evidencia con fecha de caducidad. Pero A21 tenía dos errores de fecha. Primero, el año exigible se calculaba con el día de hoy, no con la fecha de la firma; ahora es el exigible a la firma (31 de marzo, Código de Comercio art. 33). Segundo, tomaba «ACTIVA, CONSTITUCIÓN POR TRASLADO» como no activa: eran 16 de sus 23 hallazgos de la crisis, con 30 puntos cada uno, todos con renovación 2026. Ahora cualquier estado que empiece por `ACTIVA` es activo. Y cuando solo el estado de RUES (cancelada, etc.) sostiene el hallazgo y la consulta está a más de 24 meses de la firma, queda `EVIDENCIA_VENCIDA`: el estado actual no dice nada de la matrícula de hace dos años.
3. **`aud_alcance_Axx = CRISIS`** para A3, A6 y A13, el patrón de ADR 0013 (A5 y A19 ya se limitaban así): la regla solo mira contratos de la crisis, donde sí discrimina. Es un parámetro por regla: con otro valor la regla evalúa todo el universo.
4. **Tasa de acierto visible.** Vista `v_tasa_regla` (por regla y periodo, con `ruidosa` si marca a más de `aud_regla_ruidosa_pct` de todo el universo) y una columna «% de los evaluados» en la tabla de reglas de `/auditoria`, que usa los campos que ya devuelve `/api/v1/contratos/auditoria/reglas` (`contratos` y `evaluados`). No se tocó la capa pública.
5. Todos los números nuevos están en PARAMETROS §21 y en la semilla de `db/schema.sql` (versión 1, sin tocar las vigentes).
6. **Arreglo menor del esquema.** El último `INSERT` de parámetros de `db/schema.sql` cerraba el paréntesis antes de tiempo (`'§21'))` entre `ciclo_croma_presupuesto` y los de reputación): `db/apply.sh` fallaba en la sentencia 96. Se corrigió.

## Antes y después

Corrida anterior `aud-1797146904724`, corrida nueva `aud-1797155357179`, misma caché de Croma (0 créditos gastados). Contratos por nivel:

| Periodo | Nivel | Antes | Después |
|---|---|---|---|
| Crisis (985) | CRITICO | 5 | 4 |
| | ALTO | 14 | 9 |
| | MEDIO | 42 | 33 |
| | BAJO | 603 | 612 |
| | SIN_HALLAZGOS | 321 | 327 |
| Antes del sismo (14.453) | ALTO | 2 | 0 |
| | MEDIO | 27 | 5 |
| | BAJO | 4.876 | 389 |
| | SIN_HALLAZGOS | 9.548 | 14.059 |
| Sin fecha (1.852) | MEDIO | 4 | 3 |
| | BAJO | 1.307 | 20 |
| | SIN_HALLAZGOS | 541 | 1.829 |

En el histórico, BAJO bajó de 6.183 a 409 (antes del sismo y sin fecha) contratos: eran A6, A3 y A13 sumando 5 puntos cada una a contratos sin ninguna otra razón.

Los cinco primeros de la crisis antes (filas 1 a 5) y después (filas 1 y 3 a 6):

| # | Contrato | Valor | Antes | Después |
|---|---|---|---|---|
| 1 | `CO1.PCCNTR.10044137` | $1.583.549.971 | 85 CRITICO (A15, A21, A27) | 85 CRITICO, igual: balance 2024, 21 meses |
| 2 | `CO1.PCCNTR.10122230` (persona natural) | $98.198.324 | 75 CRITICO (A19, A21, A27) | 35 MEDIO (A21, A19, A27 con evidencia vencida, 0 puntos) |
| 3 | `CO1.PCCNTR.9886868` | $6.050.000.000 | 70 CRITICO (A15, A22, A27, A9) | 70 CRITICO, igual |
| 4 | `CO1.PCCNTR.9884818` | $4.050.000.000 | 70 CRITICO (A15, A22, A27, A9) | 70 CRITICO, igual |
| 5 | `CO1.PCCNTR.10175061` | $2.081.023.690 | 65 CRITICO (A15, A17, A21) | 65 CRITICO, igual |
| 6 | `CO1.PCCNTR.10234989` | $1.418.423.636 | 55 ALTO | 55 ALTO: sube al quinto lugar |

Los cuatro CRITICO que quedan están sostenidos por A27 o A17 con balances de 2024 o 2025 y por A15 (contrato contra su mayor contrato previo en SECOP), que no depende de RUES. El segundo, que sostenía el «122,1 veces» de 2012, baja a MEDIO y sigue visible con la matrícula cancelada de A21.

## Alternativas descartadas

- **Borrar el hallazgo vencido.** Esconde justo lo que el jurado tiene que poder ver: que había una razón para revisar y que el dato no alcanza. Se queda con la fecha y 0 puntos.
- **Medir la antigüedad contra hoy** en vez de contra la firma. Un balance 2024 contra un contrato firmado en 2025 es buena evidencia; contra hoy parecería vencido y se lo juzga con un criterio que el auditor no tenía.
- **Bajar los puntos de A6, A3 y A13 en lugar de limitar su alcance.** Con 5 puntos ya eran leves; el daño era la acumulación en 6.000 contratos del histórico. Una regla que no mide nada fuera de la crisis no tiene que pesar poco: no tiene que mirar.
- **Ajustar los puntos según la tasa de acierto medida** de forma automática. Haría que la regla se mida a sí misma; la decisión queda en PARAMETROS con la medición a la vista.
- **Que `/api/v1` devuelva la tasa por periodo.** Habría tocado `datos.ts` y `redaccion.ts`; la columna usa lo que ya devuelve.

> Nota (ADR 0030): las tasas de A2 y A13 de la tabla de medición se calcularon con valores con decimales leídos como $0. Corregido: A2 pasa de 50 a 2 contratos (0 en la crisis) y A13, de 40 a 8.

## Consecuencias

- La tasa más alta que queda es A19 en la crisis (49,2 %), por diseño: todo `CANDIDATO` del DL 1420 es un contrato cuyo objeto no nombra el sismo. Pesa 5 puntos, `CONDICIONADA` (ADR 0013), y el hallazgo de fondo es de la entidad (A30). `ruidosa` mira el universo completo, donde A19 es 2,8 %.
- A3, A6 y A13 dejan de decir algo del histórico anterior al sismo. Para ese periodo quedan A2, A5, A7-A10 y A18, y la consulta 17 para la calidad de datos.
- A21 baja de 23 a 7 hallazgos en la crisis. No es que haya menos matrículas sin renovar: eran 16 falsos positivos de traslado de domicilio entre cámaras de comercio.
- El plazo de 24 meses es calibración preliminar. Con un plazo menor de 12 meses, los balances 2024 (renovación 2025) vencerían y A27 perdería los casos que hoy sostienen el CRITICO; por eso el valor propuesto es 24.
- Un hallazgo `EVIDENCIA_VENCIDA` se cobra de nuevo apenas haya un balance reciente: la próxima ingesta de RUES lo trae y la corrida lo recalcula.
