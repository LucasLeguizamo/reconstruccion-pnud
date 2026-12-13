# ADR-0018: La plata del FNGRD para el sismo se audita por transferencias, no por contratos

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) · [HISTORICO.md](../HISTORICO.md) §9 y §11 · [NORMATIVA.md](../NORMATIVA.md) §4 · [FUENTES.md](../FUENTES.md)

## Contexto

El histórico (HISTORICO §9) dejó un hueco: **el FNGRD no aparece contratando para el sismo en los datos abiertos**. Se buscó en todas las fuentes públicas el 12-dic-2026:

| Fuente | Qué se buscó | Resultado |
|---|---|---|
| SECOP II contratos (`jbjy-vk9h`) | FNGRD (NIT 900978341), Fiduprevisora como vocera (860525148), UNGRD (900478966) | 0 contratos que nombren el sismo. El FNGRD tiene 1 contrato (vacunación, mínima cuantía). |
| SECOP II procesos (`p6dx-8zbt`) | Los mismos NIT desde el 10-ago, por nombre, descripción y términos amplios (sismo, terremoto, telúrico, sísmico, Decreto 1171) | 363 procesos del FNGRD por $3,48 billones de precio base; **ninguno del sismo**. Los grandes son del Frente Frío (código `9677-PPAL022`, Decreto 464 de 2026). Ninguno adjudicado. |
| SECOP I (`f789-7hwg`) | Entidades de gestión del riesgo y Fiduprevisora en 2026 | 0 |
| TVEC (`rgxm-mmea`) | «PATRIMONIO AUTONOMO FNGRD FIDUPREVISORA» desde agosto | 2 órdenes (software y aseo), ninguna del sismo |
| Respuesta de la UNGRD a la Cámara (radicado 2026EE19247, 18-oct) | | «A la fecha de corte, **no se han celebrado contratos directos, órdenes de proveeduría ni convenios de emergencia derivados del Decreto 1171 de 2026** para publicar en el SECOP II». La subcuenta SISMO 2026 no tenía recursos apropiados para reconstrucción. |

La plata sí se movió, pero por otro camino: **resoluciones de la UNGRD**, como ordenadora del gasto del FNGRD, que transfieren a un Fondo de Inversión Colectiva (FIC) de Fiduprevisora por departamento o distrito para el apoyo económico temporal de la Resolución 0765 (Ley 1523, art. 80). Esas transferencias no son contratos y no pasan por SECOP: la contratación derivada (operadores de pago) la hace cada territorio.

La reconstrucción no va por el FNGRD sino por el **Fondo Milagro** (Decreto Legislativo 1379; vocera Fiducoldex, NIT 830054060, entidad SECOP «PATRIMONIO AUTONOMO FONDO MILAGRO»).

## Decisión

1. **La fuente de la plata del FNGRD para el sismo son los actos de la UNGRD**, no SECOP. Se leyeron las 19 resoluciones (7 transferencias, 11 adiciones, 1 corrección) en el portal y el repositorio de la UNGRD y se cargaron en `db/fuentes/fngrd_sismo_transferencias.csv` con la URL de donde salió cada cifra: la propia resolución o, cuando su PDF no está en línea, la posterior que la transcribe en sus considerandos (0767, 0770, 0890, 0891 y la adición de la 0887 se leyeron así). Tabla `transferencias_fngrd` (ReplacingMergeTree, idempotente), carga `db/ingesta_fngrd.sh` (corre dentro de `db/historico.sh`).
2. **Cada FIC se cuadra contra lo que declara la propia UNGRD** (`db/queries/22_fngrd_sismo.sql`): suma de actos = «el valor del fondo asciende a» de la última resolución. Regla explicable: `CUADRA` o `NO CUADRA` con la diferencia en pesos.
3. **Que el FNGRD no contrate el sismo en SECOP es un hallazgo de transparencia, no un dato faltante.** La consulta 22 lo muestra en la fila TOTAL (`contratos_sngrd_sismo_secop = 0`) al lado de los $343.513 millones transferidos.
4. **El Fondo Milagro no entra todavía a `contratos_observados`.** En `jbjy-vk9h` tiene un contrato (convenio 011 con Fonvivienda, $0); en `p6dx-8zbt`, 9 procesos, todos con adjudicación $0. Ingestarlo pide un régimen propio (derecho privado del DL 1379) en `v_contratos_std` y filtrar por nombre de entidad, porque el NIT es el de Fiducoldex para todos sus negocios. Se hace cuando publique contratos con valor.

## Alternativas descartadas

- **Dar el hueco por cerrado con «no hay datos».** La plata existe y es pública en otro formato; omitirla deja sin auditar el mayor flujo nacional del sismo.
- **Pedir los contratos derivados a cada territorio.** Son de los departamentos y Cali, con su propio SECOP; ya entran a `contratos_observados` si son de urgencia o de un fondo de gestión del riesgo. No hace falta otra fuente.
- **Raspar el repositorio de la UNGRD.** Los PDF son escaneos con OCR irregular («$ t1.190.296.490,75»): para 19 actos, leerlos y cuadrarlos a mano es más corto y más confiable.

## Consecuencias

- El jurado ve a dónde fue la plata del FNGRD con cifras al peso y la fuente de cada una, y ve también lo que **no** se publica.
- «CUADRA» compara a la UNGRD consigo misma (actos contra el acumulado que ella declara); prueba que no falta ni sobra un acto, no que la plata llegó a los hogares. Lo siguiente es cruzar cada FIC con los contratos del operador de pago de su territorio en `contratos_observados`.
- El CSV se cura a mano. Si la UNGRD expide nuevas transferencias, hay que agregar la fila. Pasa a raspado cuando sean más de ~50 actos o la UNGRD las publique como datos abiertos.
- Solo una de las resoluciones leídas (0945, Chocó, 27-oct) se carga al rubro de la subcuenta (`6W-SISMO 2026 9677023`). Las que citan rubro antes de esa fecha usan `6A-PPAL9677001`, con fuente «Decreto de liquidación 1477 de 2025», o sea, el presupuesto ordinario. 14 de los 19 actos no citan rubro en el texto leído.
