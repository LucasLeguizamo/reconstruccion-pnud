# ADR-0016: El art. 66 se busca fuera del SNGRD y la publicidad se mide con procesos contra contratos

**Estado**: Aceptada (calibración preliminar)
**Fecha**: 2026-12-12
**Relacionadas**: [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) (`v_contratos_std`, régimen) · [0010](0010-score-de-auditoria.md) (A23 y A29) · [0011](0011-regimen-especial-de-emergencia.md) (art. 66) · [0013](0013-recalibracion-de-ruido-del-score.md) (reglas por entidad) · [0018](0018-fngrd-sismo-se-audita-por-transferencias.md) (el FNGRD transfiere; actualiza su decisión 4) · [HISTORICO.md](../HISTORICO.md) §12 · [PARAMETROS.md](../PARAMETROS.md) §20 y ampliación de §21

## Contexto

En la crisis, el régimen `ESPECIAL_DESASTRE` (Ley 1523 art. 66) tenía 0 contratos. Había dos causas, y las dos estaban en la ingesta.

- La ingesta de contratos (`jbjy-vk9h`) solo traía urgencias y entidades del SNGRD por NIT o por «gestión del riesgo» en el nombre. Los contratos de régimen especial del sismo de gobernaciones y alcaldías del ámbito quedaban fuera. Ejemplos: la Gobernación del Quindío, Neira y el Departamento de Antioquia. El Fondo Milagro (DL 1379) quedaba fuera porque su NIT es el de Fiducoldex.
- La regla A29 decía «el FNGRD no aparece contratando». ADR 0018 explica por qué para el sismo: transfiere a FIC de Fiduprevisora. Pero en el dataset de **procesos** (`p6dx-8zbt`), en cambio, el FNGRD publicó 355 procesos desde el 10-ago. Lo que falta son los **contratos**: 332 de los 333 procesos que ya llevan 30 días publicados no tienen contrato en SECOP II. Antes de la crisis pasaba lo mismo: ninguno de sus 1.497 procesos tenía contrato.

Además, no todo lo que publica el FNGRD es una compra:

- **Transferencias.** Nueve procesos de la crisis giran recursos o bienes a otras entidades, por $2,53 billones de precio base. Uno es de $1,32 billones a Fonvivienda y otro de $974.000 M al MEN. Esos dos son para el **Frente Frío** (Decreto 464 de 2026), no para el sismo.
- **Órdenes de años anteriores.** 245 de los 332 procesos sin contrato tienen una referencia de 2017 a 2025: órdenes de proveeduría y ratificaciones de esos años publicadas ahora.

## Decisión

1. **Ingesta de contratos** (`db/ingesta_secop.sh`). Se agrega una tercera consulta: contratos de régimen especial de cualquier entidad, firmados desde `hist_crisis_desde`, cuyo objeto nombra el sismo. El Fondo Milagro entra por nombre (`hist_fondo_sismo_patron`). Lo que se ingesta es un superconjunto y la vista decide el régimen. Es idempotente.
2. **Régimen** (`v_contratos_std`). `ESPECIAL_DESASTRE` cubre:
   - el SNGRD;
   - las entidades territoriales del ámbito (`hist_entidad_territorial_patron`) que contratan por régimen especial un objeto del sismo. Es presunto: el art. 66 solo cubre los recursos del fondo de gestión del riesgo (CCE C-1624), y eso lo verifica A24.

   Hay un régimen nuevo, **`ESPECIAL_PROPIO`**: el régimen especial que no es el art. 66. Lo usan las ESE, las empresas de servicios públicos y de desarrollo, los convenios con ESAL del Decreto 092 de 2017 (`hist_regimen_esal_justificacion`; Ley 1150 arts. 13 y 14; CP art. 355) y el Fondo Milagro, con el derecho privado del DL 1379. Esto actualiza la decisión 4 de ADR 0018: el fondo ya entra a `contratos_observados` y a los procesos, con su régimen propio, aunque hoy sus adjudicaciones valgan $0. En la consulta 30 no suma ninguna regla de procedimiento de la Ley 80: A18 mira solo la contratación directa, y A3 y A7 solo la urgencia.
3. **Procesos** (`db/ingesta_procesos_secop.sh` → `procesos_observados`, ReplacingMergeTree por `id_proceso`). Se ingestan los procesos del SNGRD y del fondo del sismo (`FONDO_SISMO`) desde `hist_linea_base_desde` (2023), sin créditos. `v_procesos_std` los clasifica con reglas explicables y parametrizadas:
   - **ámbito**: las unidades de Fiduprevisora que administran otro patrimonio (FOMAG, PPL, FONECA, obras por impuestos) o su propio funcionamiento son `AJENO`;
   - **clase de gasto**: `TRANSFERENCIA`, `CONVENIO`, `COMPRA` o `NO_CONTRACTUAL`;
   - **relación con el sismo**;
   - **cruce exacto** con los contratos por `id_portafolio = proceso_de_compra`.

   Persona natural adjudicataria: se guarda como hash (Ley 1581).
4. **A29 por entidad** (`db/queries/36`): procesos de la crisis contra contratos.
   - Denominador: los procesos que esperan contrato (compra o convenio, no cancelado) con al menos `aud_proceso_sin_contrato_dias` (30) publicados. El 30 cubre el p95 del rezago proceso → firma, que es de 23 días.
   - Dispara si la fracción sin contrato supera `aud_publicidad_max_sin_contrato` (0,50).
   - Muestra la tasa de antes de la crisis, para separar «de la crisis» de «de siempre».
   - Cuenta las transferencias aparte.
5. **A23 por proceso** (`db/queries/43`, `CONDICIONADA`), sin créditos: cada proceso de la crisis que espera contrato, está vencido y no tiene contrato. Ni A23 ni A29 suman al score de un contrato: el proceso no tiene fila en `contratos_observados`. La consulta 30 no cambia.
6. **Vocabulario** (NORMATIVA §7.8): «razón para revisar» y «no encontramos el contrato electrónico; puede estar como documento del proceso». Nunca «irregular».
7. **Croma** (`hist_procesos_croma_presupuesto` = 300): solo para muestrear los procesos sin contrato de mayor valor, con ledger en `croma_llamadas` (motivo `procesos: …`). Se gastaron 153.
8. **Frente Frío.** `hist_otra_emergencia_patron` suma «frente frío» y «climatológico» en una versión 2 (append-only).

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Marcar como art. 66 todo contrato de régimen especial que nombre el sismo | Una ESE, una empresa de servicios públicos o un convenio con ESAL tiene su propio régimen exceptuado. Llamarlos art. 66 invierte la carga de la regla A24 |
| Contar las transferencias como procesos sin contrato | Una transferencia entre entidades públicas se formaliza con una resolución, no con un contrato con un particular: inflaría la brecha en $2,53 billones |
| Dejar A29 como «la entidad no tiene contratos del sismo» | Es falso para el FNGRD: publica procesos. Lo verificable es procesos contra contratos, con línea base |
| Recalcular las transferencias del FNGRD al sismo | Las cubre ADR 0018 (`transferencias_fngrd`, consulta 22) desde las resoluciones de la UNGRD, que no pasan por SECOP. Aquí solo se separan los procesos de transferencia publicados en SECOP (Frente Frío, carrotanques), para no meterlos en el denominador |
| Gastar los créditos en todos los procesos sin contrato | 380 procesos × 10 créditos. Una muestra de los 20 de mayor valor alcanza para saber si el contrato está en otra parte |

## Consecuencias

- **Positivas.** El régimen art. 66 tiene contratos en la crisis: 10 por $3.591 M. Los 35 de régimen especial propio quedan nombrados ($28.568 M). A29 pasa de una frase a un número con línea base. A23 deja de estar reservada sin gastar créditos.
- **Score sin cambio.** La corrida aud-1797137767973 contra la aud-1797137335196 tiene los mismos niveles en la crisis: 14 en MEDIO o más, 3 en ALTO o más y 2 CRÍTICOS. Ningún contrato cambia de puntos ni de reglas. Solo 10 hallazgos pasan de `ESPECIAL_DESASTRE` a `ESPECIAL_PROPIO`: el régimen propio no suma ninguna regla de procedimiento que antes sumara.
- **Negativas.** El precio base del FNGRD tiene valores absurdos antes de la crisis: un convenio de $44,8 billones. Por eso las sumas de precio base sirven para ordenar y no para totalizar. Los contratos de Fiduprevisora en `jbjy-vk9h` no traen la unidad de contratación, así que sus contratos de FOMAG siguen como `ESPECIAL_DESASTRE` (límite heredado de ADR 0009).
- **Dependencia con ADR 0018.** `transferencias_fngrd` no trae `id_proceso`: las resoluciones de la UNGRD no son procesos de SECOP, así que no hay cruce y no se duplica nada. Si se agregan los contratos del operador de pago de cada FIC, el cruce con `v_procesos_std` es por `id_portafolio`, no por recalcular.
