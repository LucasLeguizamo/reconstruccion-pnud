# Evaluación de Jev — vinculacion (2026-12-13)

Modo **OBSERVACION**: ninguna salida cambia cohortes, puntos ni el libro. Corpus `SECOP_PUBLICO+SIMULADA`, 27 casos.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | `jev-1.14.0` → `jev-1.14.0` |
| Preguntas | `vinculacion-v2` (sha 051aa76136a412ff) |
| Corpus | `web/test/fixtures/jev-vinculacion.json` (sha 82151bb8f9941eb4) |
| Umbral de probabilidad (`--prob-min`) | sin fijar (PARAMETROS §15) |
| Tokens entrada / salida | 25302 / 1816 |
| Latencia p50 / máx | 141 ms / 588 ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
| relacion | 26/27 (96 %) | 0.097 |

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | 26/27 (96 %) |
| **Da `CONEXIDAD_PLAUSIBLE` sin deber** (error grave) | 1 |
| Marca un caso que era `CONEXIDAD_PLAUSIBLE` | 0 |
| Deriva a revisión humana | 0 |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
| [0, 0.5) | 0 | — |
| [0.5, 0.7) | 3 | 100 % |
| [0.7, 0.9) | 6 | 83 % |
| [0.9, 1] | 18 | 100 % |

## Fallos

- CO1.PCCNTR.10179986.relacion: esperado GENERICO_RIESGO, Jev ATENCION_DESASTRE (p=0.74)

Corpus chico (SECOP_PUBLICO+SIMULADA): sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
