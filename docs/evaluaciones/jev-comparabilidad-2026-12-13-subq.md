# Evaluación de Jev — comparabilidad (2026-12-13)

Modo **OBSERVACION**: ninguna salida cambia cohortes, puntos ni el libro. Corpus `SIMULADA`, 14 casos.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | `subq-snap-1.3` → `subq-snap-1.3` |
| Preguntas | `comparabilidad-v1` (sha 50e0ff0434f446f9) |
| Corpus | `web/test/fixtures/jev-comparabilidad.json` (sha 653d7683a6194139) |
| Umbral de probabilidad (`--prob-min`) | sin fijar (PARAMETROS §15) |
| Tokens entrada / salida | 13320 / 0 |
| Latencia p50 / máx | 2171 ms / 3030 ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
| especificacion | 14/14 (100 %) | 0.000 |
| modalidad | 14/14 (100 %) | 0.000 |
| presentacion | 14/14 (100 %) | 0.000 |
| servicios | 14/14 (100 %) | 0.000 |
| entrega | 14/14 (100 %) | 0.000 |

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | 14/14 (100 %) |
| **Da `CANDIDATO_COMPARABLE` sin deber** (error grave) | 0 |
| Marca un caso que era `CANDIDATO_COMPARABLE` | 0 |
| Deriva a revisión humana | 2 |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
| [0, 0.5) | 0 | — |
| [0.5, 0.7) | 0 | — |
| [0.7, 0.9) | 0 | — |
| [0.9, 1] | 70 | 100 % |

## Fallos

Ninguno.

Corpus chico (SIMULADA): sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
