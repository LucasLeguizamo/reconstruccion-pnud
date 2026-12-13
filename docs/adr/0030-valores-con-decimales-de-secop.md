# ADR-0030: Los valores con decimales de SECOP se leen como Decimal128 y se redondean al peso

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [0010](0010-score-de-auditoria.md) · [0013](0013-recalibracion-de-ruido-del-score.md) · [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) (A2 y A13) · [0029](0029-entidad-clasificada-como-persona-natural.md) («Hallazgo aparte») · [HISTORICO.md](../HISTORICO.md) · [AUDITORIA_CRISIS.md](../AUDITORIA_CRISIS.md)

## Contexto

ADR 0029 dejó anotado un error de la ingesta: `toInt64OrZero` devuelve 0 si SECOP publica el valor con decimales («2997526019.11»). Se midió desde los campos crudos de SECOP (mismos filtros de `db/ingesta_secop.sh`, 17.290 contratos únicos).

Contratos afectados por campo (los 566 con `valor_del_contrato` con decimales son los que la base guardaba como $0; otros campos, igual):

| Campo | Contratos | Valor | Crisis (firmados desde el 10-ago) | Antes del sismo y sin fecha |
|---|---:|---:|---:|---:|
| `valor_del_contrato` | 566 | $956.199 M | 45 ($39.188 M) | 521 ($917.011 M) |
| `valor_facturado` | 449 | $1.175.350 M | 38 ($19.036 M) | 411 ($1.156.314 M) |
| `valor_pagado` | 363 | $1.111.697 M | 14 ($12.299 M) | 349 ($1.099.398 M) |
| `valor_pendiente_de_ejecucion` | 684 | $818.693 M | 54 ($55.293 M) | 630 ($763.400 M) |

«Crisis» aquí es la fecha de firma cruda desde `hist_crisis_desde` (1.632 contratos); la crisis de la auditoría (985) usa `v_contratos_std`. De los 566, 562 valen $1 o más (4 son fracciones de peso). Los 748 contratos con valor 0 de antes bajan a 186 (verdaderos $0 en SECOP). `dias_adicionados` no trae decimales. En `p6dx-8zbt` (procesos, `precio_base` y `valor_total_adjudicacion`, 17.049 filas) y en los procesos de operadores del FNGRD no hay ningún valor con decimales: no cambian. La TVEC y el historial por proveedor leen con `toFloat64`, que no pierde el valor.

## Decisión

1. **Parseo seguro.** `toInt64(round(toDecimal128OrZero(x, 4)))` en `db/ingesta_secop.sh` (valor, facturado, pagado, pendiente), `db/ingesta_procesos_secop.sh` y `db/ingesta_fngrd.sh`. Un texto vacío o que no es número sigue dando 0; un decimal da el peso redondeado; se conserva el signo (hay 2 pendientes negativos).
2. **Reingesta idempotente.** Las tres tablas son `ReplacingMergeTree`: reingestar reemplaza la fila por `id_contrato`, sin duplicar. No se tocó `eventos_libro`.
3. **Controles en `db/test/verificar.sh`**: un valor decimal se lee bien, y ningún contrato con valor crudo distinto de cero queda guardado como 0 (compara contra SECOP para el contrato de prueba y contra la base para el universo).
4. Se corrió la auditoría con la misma caché de Croma (`aud-valores-1797180000`), 0 créditos.

## Antes y después (corrida `aud-pn-1797170000` contra `aud-valores-1797180000`)

| Medida | Antes | Después |
|---|---:|---:|
| Contratos con valor 0 | 748 | 186 |
| Valor ingestado | $13,68 billones | $14,64 billones |
| Valor de la crisis (985 contratos) | $381.951 M | $410.314 M |
| Contratos de la crisis con valor cambiado | | 32 ($28.363 M) |
| Apto para línea base (urgencia manifiesta) | 8.551 | 8.941 |
| Embudo, con hallazgos (todos / crisis) | 1.096 / 672 | 1.042 / 656 |
| Embudo, MEDIO o más (todos / crisis) | 67 / 59 | 69 / 61 |
| Embudo, ALTO o más = S10 (todos / crisis) | 15 / 15 | 13 / 13 |
| Embudo, CRÍTICO | 4 | 4 |
| Crisis: CRÍTICO / ALTO / MEDIO / BAJO / SIN_HALLAZGOS | 4 / 11 / 44 / 613 / 313 | 4 / 9 / 48 / 595 / 329 |
| Antes del sismo: MEDIO / BAJO / SIN_HALLAZGOS | 5 / 396 / 14.052 | 5 / 362 / 14.086 |
| A13 (crisis) · A2 (todos) | 40 · 50 | 8 · 2 |
| A10 · A9 · A7 · A8 · A15 · A18 (todos) | 217 · 41 · 66 · 92 · 24 · 770 | 223 · 43 · 73 · 91 · 26 · 852 |
| A32 (persona natural ≥ $1.000 M) | 9 | 9 (ninguna persona natural cruza el piso) |

**Los 10 casos de mayor puntaje de la crisis** no cambian de contratos ni de orden: `CO1.PCCNTR.10044137` (85), `9886868` y `9884818` (70), `10175061` (65), `10234989`, `10163731`, `9983735` y `9844977` (55), `10220913` y `9940802`. Solo `10220913` sube de 45 a 50 (suma A10: $4.925 M sobre el p95 de su UNSPSC).

**Contratos que cruzan nivel o piso**

- Ninguno pasa a ALTO o CRÍTICO. Salen de ALTO los dos consorcios `Unidos UM`: `CO1.PCCNTR.9949163` ($9.067 M) y `CO1.PCCNTR.10107110` ($2.998 M), de 40 a 35 puntos. La A13 («valor $0») era un falso positivo de la lectura; quedan A31 y A6 o A19, nivel MEDIO.
- Pasan de BAJO a MEDIO: `CO1.PCCNTR.9870238` ($6.977 M, Tech Transit: A15 y A9) y `CO1.PCCNTR.9826578` ($1.079 M: A15 y A22). Antes los marcaba solo A13 («valor $0», 5 puntos) y, sin valor, A9, A10 y A15 no podían compararlo; con el valor suman A15 y A9 (el primero) o A15 y A22 (el segundo).
- Contratos de la crisis que cruzan el piso de $1.000 M de A32 sin ser persona natural: 4 (los dos consorcios y los dos anteriores). Persona natural de la crisis que cruce el piso: 0, A32 queda en los mismos 9. En todo el universo cruzan los $1.000 M 126 contratos (4 de la crisis, 18 de periodo OTRO y 104 de antes del sismo).
- La línea base se mueve: 390 contratos de urgencia más son aptos y los p95 y p99 por UNSPSC suben (A9, A10, A7 y A8 marcan unos pocos más). Las calibraciones de HISTORICO §7 quedaron en C2 14,2 %, C4 5,7 %, C1 0,84 %.

**Contratistas que pasan a ser auditables y siguen `NO_AUDITADO`** (persona jurídica de la crisis con NIT de forma `^[89][0-9]{8,9}$`, contrato apto, sin perfil de Croma ni auditoría): 21 NIT en total, de ellos **14 nuevos por $12.278 M** (antes el valor 0 los sacaba de `topProveedores`, que pide `apto_linea_base`). Costo estimado del ciclo (`web/scripts/auditoria.ts nuevos`, ADR 0022): 11 créditos por NIT (perfil SECOP 1 más RUES 10), **154 créditos para los 14 nuevos** (ninguno es asociativo, así que todos pagan RUES) y 231 para los 21. Mayores: Tech Transit ($6.977 M), GG CM ($1.570 M), PSI Solutions ($1.367 M), Fundación Nuevo Despertar Gadiel ($632 M). No se gastó ningún crédito: esta decisión no ejecuta el ciclo.

## Alternativas descartadas

- **`toInt64OrNull` con respaldo `toFloat64`**: pierde precisión por encima de 2^53 y no redondea al peso.
- **`Decimal64`**: con escala 4 llega a unos $920 billones; un valor absurdo de SECOP por encima daría 0 sin aviso. Con Decimal128 no hay ese riesgo y `VALOR_ABSURDO` sigue marcando los absurdos.
- **Truncar en lugar de redondear**: $0,50 o más son un peso; redondear es lo que muestra SECOP.
- **Corregir solo en la vista (`v_contratos_std`)**: el dato de origen quedaría mal para cualquier otra consulta.

## Consecuencias

- Las cifras de los ADR 0010, 0013, 0025 y 0029 se midieron con el valor mal leído. Esos ADR no se reescriben; las cifras vigentes están en este y en AUDITORIA_CRISIS y HISTORICO.
- Todo contrato nuevo con decimales entra bien. Si SECOP cambia a notación científica, `toDecimal128OrZero` daría 0: `verificar.sh` lo detectaría al comparar contra el valor crudo.
- Los 14 NIT nuevos son una tarea de Croma pendiente (154 créditos), sin ejecutar.
