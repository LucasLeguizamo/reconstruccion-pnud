# ADR-0011: Las reglas se leen contra el régimen especial de emergencia: lo que la ley permite en el sismo no alerta como irregular, y solo la inhabilidad en firme bloquea por ley

**Estado**: Aceptada (2026-12-12). Implementada por ADR 0010 (score por régimen: lo que la ley exceptúa se registra con 0 puntos).
**Fecha**: 2026-12-12
**Relacionadas**: [0003](0003-lectura-publica-y-api-para-agentes.md) (alertas públicas y explicables) · [0007](0007-ataques-a-la-compuerta.md) (resolución con dos firmas) · [NORMATIVA.md](../NORMATIVA.md) §7 · [PARAMETROS.md](../PARAMETROS.md) §3, §5, §14 · [AGENTES_CONTROL.md](../AGENTES_CONTROL.md)

## Contexto

En el sismo del 10 de agosto de 2026 rigen a la vez tres figuras (NORMATIVA §7.2):

- el **estado de emergencia** (CP art. 215; Decretos Legislativos 1261 y 1348), con las medidas de contratación del **Decreto Legislativo 1420**;
- la **situación de desastre** (Decreto 1171; Ley 1523), cuyo **art. 66** pone los contratos del FNGRD, de sus ejecutoras y de los fondos territoriales bajo **derecho privado**;
- la **urgencia manifiesta** (Ley 80 arts. 42-43), que el Decreto Legislativo 1420 da por comprobada para todas las entidades del ámbito.

Nuestras reglas se escribieron pensando en la Ley 80 en tiempos normales. Contra el régimen especial, varias marcan como sospechoso lo que la ley permite: tres contratos directos al mismo proveedor en una semana (C1), adiciones mayores al 50 % (C5 y la candidata C6), proveedor sin historial (S3) o recién creado (S1). Con 1.173 contratos alertados de 9.295 (AGENTES_CONTROL), un jurado del PNUD o un abogado de la UNGRD lo nota enseguida. Al revés, S8 bloquea con 100 puntos por cualquier antecedente, incluida una investigación abierta: eso choca con la presunción de inocencia (CP art. 29).

Lo que no cambia en ningún régimen (Ley 1150 art. 13; C-162 de 2020; Consejo de Estado, rad. 76001-23-31-000-2001-03258-01): los principios de los arts. 209 y 267 de la Constitución, las inhabilidades e incompatibilidades, la publicación en SECOP II y el control fiscal. El caso de los carrotanques de la UNGRD (Contraloría, comunicado 058 de 2024) ocurrió justo en el régimen del art. 66, y sus hallazgos son reglas que siguen valiendo: objeto social ajeno, cotizantes vinculados, patrimonio mínimo frente al contrato, sobrecosto unitario y un recibido a satisfacción de lo que no cumplía.

## Decisión

1. **Toda regla declara contra qué régimen se lee.** Cada fila de NORMATIVA §7.7 dice si **aplica**, **no aplica** o está **condicionada** en el régimen especial, con su fundamento. Una regla condicionada no puede decir en su texto que algo es irregular por una norma que el régimen especial exceptúa.
2. **Lo que el Decreto Legislativo 1420 o el art. 66 permiten no alerta como irregular.** C1, C2 y S6 bajan a `INFO` como indicadores de concentración. C5 cruza antes con las modificaciones de SECOP. C6 cambia de criterio: ya no mide el porcentaje de la adición, sino si falta la justificación publicada o la conexidad.
3. **Por ley solo bloquea la inhabilidad en firme.** S8 se parte: la inhabilidad por incumplimiento reiterado (Ley 1474 art. 90), la caducidad o la sanción en firme **bloquean** (regla X2); una multa suelta o una investigación abierta solo informan. Los bloqueos de la compuerta (cupo, factura repetida, recibido, precio techo) siguen como **controles propios de diseño** y se dicen así.
4. **Cinco reglas del contratista** (X1 sin experiencia, X2 incumplimiento, X3 colusión, X4 capacidad financiera, X5 precio unitario frente a referencia oficial), con la base legal y la fuente de NORMATIVA §7.6. Los umbrales se agregan a PARAMETROS antes de implementarlas; este ADR no fija números.
5. **Reglas que faltan**, a implementar en este orden: envío a la Contraloría (ya candidata en NORMATIVA §3.5), publicación en SECOP, conexidad y ámbito, régimen mal invocado. Además, ampliar la ingesta de SECOP más allá de `Urgencia manifiesta` para ver los contratos del art. 66.
6. **Lenguaje.** Las alertas dicen «a revisar», «presunto» y «no encontramos»; nombran el principio **asociado** («economía: +89 % sobre la referencia»), nunca «violó». Califican la Contraloría, la Procuraduría, la Fiscalía y la SIC.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Aplicar la Ley 80 completa, como en tiempos normales | Llena el tablero de falsos positivos sobre contratos legales y el sistema pierde credibilidad ante quien conoce el régimen. |
| Apagar las reglas de contratación durante la emergencia («no aplica la Ley 80») | Es la premisa equivocada: los principios, las inhabilidades, SECOP y el control fiscal siguen. El caso carrotanques ocurrió en este régimen. |
| Un modo «emergencia» global que cambie todos los umbrales | Mezcla tres regímenes distintos. El régimen depende de quién contrata y con qué recursos (FNGRD, fondo territorial, presupuesto propio o cooperación), así que se decide por contrato. |
| Seguir bloqueando con S8 por cualquier antecedente | Una investigación abierta no inhabilita. Bloquear por ella invierte la carga de la prueba. |
| Leer el RUB para detectar beneficiarios finales comunes | La Ley 2195 art. 13 lo reserva a siete entidades. X3 usa RUES (representantes legales) y Supersociedades (socios de las vigiladas), y lo dice. |

## Consecuencias

**Positivas**: las alertas resisten la objeción «eso es legal en emergencia». El sistema habla el idioma del auditor (principio, norma, número). X1 a X5 cubren los hallazgos del caso real más citado de corrupción en emergencias. Y la Constitución (art. 267) describe el control concomitante en tiempo real con tecnologías de la información, que es lo que hace el producto.

**Negativas**: hay que cambiar el texto y el nivel de C1, C2, C5 y S6, partir S8 y agregar parámetros para X1 a X5. Saber qué régimen tiene cada contrato observado exige un dato más (fuente de recursos o modalidad en SECOP) que hoy no se ingesta.

**Riesgos**: varias filas siguen [POR VERIFICAR] (anticipo, garantías, liquidación y recibido bajo el art. 66; plazo de publicación en SECOP; cómo registra SECOP los contratos del FNGRD). La Corte no ha fallado sobre el Decreto Legislativo 1420 (consulta del 12-dic-2026): si declara algo inexequible o condicionado, NORMATIVA §7 y este ADR se revisan.
