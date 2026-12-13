# ADR-0020: System One con dos proveedores, Jev para juicios cortos y SubQ para contexto largo

**Estado**: Aceptada
**Fecha**: 2026-12-13
**Relacionadas**: [JEV.md](../JEV.md) (diseño de Jev; esta decisión lo amplía) · [PARAMETROS §15](../PARAMETROS.md) · [AGENTES.md](../AGENTES.md) (rol extractor) · [comparación](../evaluaciones/comparacion-jev-subq-2026-12-13.md)

## Contexto

JEV.md eligió Jev (TypeSafe) como evaluador semántico. SubQ expone **el mismo contrato** System One (`POST /v1/systemone`, con preguntas choice, noul y score y respuestas con probabilidades) con su modelo Snap 1.3. Además ofrece Savant 1.4, un generador OpenAI-compatible con 4M de contexto. Los documentos de una auditoría real (estudios previos, actas, decretos, anexos) son densos y largos. En Jev, un estado de ~54k tokens se rechaza (`max_tokens_exceeded`) salvo que se active el header experimental `TypeSafe-Danger-Zone-Long-Context`, y cada llamada larga gasta buena parte del tope diario de §15.

Medido el 2026-12-13 con el mismo arnés y los mismos corpus:

| Prueba | Jev 1.14.0 | SubQ Snap 1.3 |
|---|---|---|
| Comparabilidad, 14 pares × 5 atributos | 69/70, 0 errores graves | 70/70, 0 errores graves |
| Vinculación v3, los mismos 10 casos | 9/10 (el error, con p=0,35) | 10/10 |
| Vinculación v3, corpus completo de 29 casos | no corrido (tope de tokens) | 28/29: el error, con **p=0,99** |
| Contexto largo, 8 preguntas sobre 54k tokens | solo con el header experimental: 8/8, 556 ms | 8/8 nativo, 0,9–1,5 s |
| Latencia de una pregunta corta (p50) | **~140 ms** | ~2 s |
| Forma de las probabilidades | graduadas (0,35–1,0) | casi siempre ≥0,9 |
| Contexto máximo | experimental | 384K (Snap) y 4M (Savant) |
| Costo | de pago, con tope de 100k tokens/día | gratis hoy |
| Retención | por verificar | 60 días; cero con ZDR (requiere un medio de pago) |

## Decisión

1. **Un solo adaptador** (`web/lib/jev/client.ts`) con dos proveedores para el mismo contrato: `typesafe` (`jev-1.14.0`) y `subq` (`subq-snap-1.3`). Se elige por llamada (`proveedor`) o con `JEV_PROVEEDOR`. Cada uno tiene su modelo fijado, nunca un alias `-latest`. Las preguntas, la composición y el arnés no cambian.
2. **Juicios cortos** (un par de líneas, el objeto de un contrato): el proveedor por defecto sigue siendo Jev. Responde en ~140 ms y sus probabilidades graduadas sirven para fijar umbrales de revisión. En vinculación, Snap falló una vez con p=0,99, y un umbral no habría atrapado ese error.
3. **Contexto largo** (preguntas sobre documentos densos completos, como ubicar la evidencia o contrastar una afirmación con su soporte): **Snap**, sin el header experimental de Jev.
4. **Extracción o redacción sobre documentos muy largos** (el rol extractor de AGENTES.md): candidato **SubQ Savant**, todavía sin evaluar. Necesita su propio corpus antes de usarse.
5. **Datos reales a SubQ solo con ZDR activado.** Antes, solo datos públicos de SECOP o sintéticos, igual que con Jev.
6. Cada informe del arnés registra proveedor y modelo. Comparar o cambiar de proveedor exige correr los mismos corpus en los dos.

## Consecuencias

- Hay un proveedor de respaldo con el mismo contrato: si uno cae o se agota su presupuesto, se cambia con una variable.
- El tope de §15 (`jev_presupuesto_tokens_entrada_dia`) aplica a TypeSafe. SubQ no tiene costo hoy, pero sí límites por minuto (1.200 req/min en Snap).
- La confianza alta de Snap no equivale a acierto. Sus umbrales se calibran aparte; no se reutilizan los de Jev.
- Pendiente: evaluar Savant como extractor y volver a correr vinculación con Jev v3 completo cuando haya presupuesto.
