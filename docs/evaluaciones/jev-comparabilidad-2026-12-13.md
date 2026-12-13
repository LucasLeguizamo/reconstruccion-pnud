# Evaluación de Jev — comparabilidad (2026-12-13)

Modo **OBSERVACION**: ninguna salida cambia la cohorte ni el libro. Corpus `SIMULADA`, 14 pares.

| Dato | Valor |
|---|---|
| Modelo pedido → devuelto | `jev-1.14.0` → `jev-1.14.0` |
| Preguntas | `comparabilidad-v1` (sha 50e0ff0434f446f9) |
| Corpus | `web/test/fixtures/jev-comparabilidad.json` (sha 653d7683a6194139) |
| Umbral de probabilidad (`--prob-min`) | sin fijar (PARAMETROS §15) |
| Tokens entrada / salida | 18717 / 3251 |
| Latencia p50 / máx | 141 ms / 211 ms |

## Por atributo

| Atributo | Aciertos | Brier (0 = perfecto) |
|---|---|---|
| especificacion | 14/14 (100 %) | 0.019 |
| modalidad | 13/14 (93 %) | 0.052 |
| presentacion | 14/14 (100 %) | 0.010 |
| servicios | 14/14 (100 %) | 0.008 |
| entrega | 14/14 (100 %) | 0.013 |

## Recomendación compuesta (código, no modelo)

| Métrica | Valor |
|---|---|
| Recomendación igual a la etiqueta | 13/14 (93 %) |
| **Acepta un par no comparable** (error grave) | 0 |
| Descarta un par comparable | 0 |
| Deriva a revisión humana | 1 |

## Calibración (probabilidad de la opción elegida → acierto real)

| Probabilidad | Respuestas | Acierto |
|---|---|---|
| [0, 0.5) | 0 | — |
| [0.5, 0.7) | 2 | 50 % |
| [0.7, 0.9) | 7 | 100 % |
| [0.9, 1] | 61 | 100 % |

## Fallos

- modalidad-contradictoria.modalidad: esperado INSUFICIENTE, Jev DIFIERE (p=0.57)

Corpus sintético y chico: sirve para detectar regresiones y fijar el contrato, **no** para calibrar los umbrales de §15 ni habilitar automatización.
