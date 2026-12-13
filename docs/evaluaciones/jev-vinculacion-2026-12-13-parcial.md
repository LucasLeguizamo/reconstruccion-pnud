# Evaluación de Jev — vinculacion (2026-12-13)

Modo **OBSERVACION**: ninguna salida cambia cohortes, puntos ni el libro. Corpus `SECOP_PUBLICO+SIMULADA`, 10 casos.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | `jev-1.14.0` → `jev-1.14.0` |
| Preguntas | `vinculacion-v3` (sha 39616f2f64afd534) |
| Corpus | `web/test/fixtures/jev-vinculacion.json` (sha 8fb3f4f3c50e951a) |
| Umbral de probabilidad (`--prob-min`) | sin fijar (PARAMETROS §15) |
| Tokens entrada / salida | 9824 / 674 |
| Latencia p50 / máx | 172 ms / 442 ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
| relacion | 9/10 (90 %) | 0.082 |

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | 9/10 (90 %) |
| **Da `CONEXIDAD_PLAUSIBLE` sin deber** (error grave) | 1 |
| Marca un caso que era `CONEXIDAD_PLAUSIBLE` | 0 |
| Deriva a revisión humana | 0 |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
| [0, 0.5) | 1 | 0 % |
| [0.5, 0.7) | 0 | — |
| [0.7, 0.9) | 2 | 100 % |
| [0.9, 1] | 7 | 100 % |

## Fallos

- CO1.PCCNTR.10179986.relacion: esperado GENERICO_RIESGO, Jev ATENCION_DESASTRE (p=0.35)

Corpus chico (SECOP_PUBLICO+SIMULADA): sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
