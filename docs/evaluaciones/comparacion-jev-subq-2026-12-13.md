# Jev (TypeSafe) frente a SubQ Snap: misma API System One (2026-12-13)

Decisión: [ADR 0020](../adr/0020-system-one-dos-proveedores.md). Los dos proveedores se midieron con el mismo arnés, los mismos corpus y las mismas preguntas.

| Prueba | Jev `jev-1.14.0` | Snap `subq-snap-1.3` | Informes |
|---|---|---|---|
| Comparabilidad (14 pares) | 69/70 atributos; el error es una modalidad contradictoria, con p=0,57 | 70/70 | [Jev](jev-comparabilidad-2026-12-13.md) · [Snap](jev-comparabilidad-2026-12-13-subq.md) |
| Vinculación v3, los mismos 10 casos | 9/10; Armenia sale ATENCION_DESASTRE con p=0,35 | 10/10 | [Jev](jev-vinculacion-2026-12-13-parcial.md) · [Snap](jev-vinculacion-2026-12-13-subq.md) |
| Vinculación v3, 29 casos | no corrido (tope diario de tokens) | 28/29; Quibdó sale OTRO_EVENTO con p=0,99 | [Snap](jev-vinculacion-2026-12-13-subq.md) |
| Contexto largo (`scripts/contexto-system-one.ts`), 54k tokens y 48 secciones | sin el header: `400 max_tokens_exceeded`; con `TypeSafe-Danger-Zone-Long-Context`: 8/8 en 556 ms, una respuesta con p=0,49 | 8/8 en 0,9–1,5 s, todas con p≥0,99 | — |
| Latencia de una pregunta corta (p50) | 141 ms | 2.070–2.171 ms | |

**Lectura**
- En juicios cortos los dos aciertan casi igual. Jev es unas 15 veces más rápido y gradúa sus probabilidades: sus errores salen con p baja y un umbral los atrapa.
- Snap acierta un poco más, pero se equivoca con p=0,99. El caso de Quibdó es discutible: un decreto municipal del 12 de agosto, en el área del sismo, que la etiqueta trata como atención del sismo.
- Para documentos densos, Snap lee 54k tokens sin nada experimental (admite hasta 384K) y sin costo. Jev necesita un header experimental y gasta medio tope diario por llamada.

Corpus chicos y etiquetas propuestas por desarrollo: sirven para orientar, no para calibrar.
