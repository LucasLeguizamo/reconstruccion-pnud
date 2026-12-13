# Evaluación de Jev — vinculacion (2026-12-13)

Modo **OBSERVACION**: ninguna salida cambia cohortes, puntos ni el libro. Corpus `SECOP_PUBLICO+SIMULADA`, 29 casos.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | `subq-snap-1.3` → `subq-snap-1.3` |
| Preguntas | `vinculacion-v3` (sha 39616f2f64afd534) |
| Corpus | `web/test/fixtures/jev-vinculacion.json` (sha 8fb3f4f3c50e951a) |
| Umbral de probabilidad (`--prob-min`) | sin fijar (PARAMETROS §15) |
| Tokens entrada / salida | 20099 / 0 |
| Latencia p50 / máx | 2070 ms / 2783 ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
| relacion | 28/29 (97 %) | 0.072 |

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | 28/29 (97 %) |
| **Da `CONEXIDAD_PLAUSIBLE` sin deber** (error grave) | 0 |
| Marca un caso que era `CONEXIDAD_PLAUSIBLE` | 1 |
| Deriva a revisión humana | 0 |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
| [0, 0.5) | 0 | — |
| [0.5, 0.7) | 0 | — |
| [0.7, 0.9) | 2 | 100 % |
| [0.9, 1] | 27 | 96 % |

## Fallos

- CO1.PCCNTR.9971892.relacion: esperado ATENCION_DESASTRE, Jev OTRO_EVENTO (p=0.99)

Corpus chico (SECOP_PUBLICO+SIMULADA): sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
