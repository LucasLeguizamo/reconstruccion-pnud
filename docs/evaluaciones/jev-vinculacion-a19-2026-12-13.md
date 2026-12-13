# A19 priorizada con Jev (2026-12-13)

> **Corrida parcial con `vinculacion-v2`, superada por v3.** Al revisarla apareció un error sistemático: los objetos de Cali «apoyo técnico y
> profesional en las actividades requeridas por la Secretaría de Gestión del Riesgo» (84 + 23 contratos) salieron ATENCION_DESASTRE y
> deberían ser GENERICO_RIESGO. v3 lo corrige (ver [jev-vinculacion-2026-12-13-parcial](jev-vinculacion-2026-12-13-parcial.md)). La fila
> CONEXIDAD_PLAUSIBLE de abajo está inflada en 107 contratos; PRIORIDAD_ALTA (Secretaría de Gobierno) no cambia. Falta además el 24 %
> de los contratos, que quedaron sin evaluar por el tope diario de tokens. **La corrida completa con v3 está en [jev-vinculacion-a19-2026-12-13-subq](jev-vinculacion-a19-2026-12-13-subq.md).**

Población: contratos de urgencia del DL 1420 en la crisis cuyo objeto no nombra el sismo (regla A19, 485 contratos, $61.001 M).
Jev lee cada objeto y dice qué necesidad describe; el código lo convierte en prioridad de revisión. **Modo OBSERVACION:** A19 y sus puntos no cambian;
esto ordena la cola del auditor. Preguntas `vinculacion-v2`, modelo `jev-1.14.0`. Arnés de la pregunta: [jev-vinculacion](jev-vinculacion-2026-12-13.md).

| Prioridad | Qué dijo Jev del objeto | Objetos | Contratos | Valor |
|---|---|---:|---:|---:|
| PRIORIDAD_ALTA | gasto ordinario de la entidad (FUNCIONAMIENTO) | 12 | 29 (6 %) | $4.317 M |
| REVISAR_REGIMEN | atribuye la necesidad a otro evento (OTRO_EVENTO) | 1 | 1 (0 %) | $1.924 M |
| REVISAR_ESTUDIOS_PREVIOS | personal de gestión del riesgo sin actividad concreta (GENERICO_RIESGO) | 7 | 222 (46 %) | $2.324 M |
| CONEXIDAD_PLAUSIBLE | acción concreta de atención de daños (ATENCION_DESASTRE) | 12 | 119 (25 %) | $36.187 M |
| SIN_EVALUAR | pendiente por presupuesto | 114 | 114 (24 %) | $16.250 M |

Etiquetas del arnés propuestas por desarrollo y probabilidades sin calibrar: cada fila es una **hipótesis para revisar**, no un hallazgo.
CONEXIDAD_PLAUSIBLE no prueba la conexidad: el objeto la sugiere y los estudios previos la tienen que sostener.

## Cola de revisión (PRIORIDAD_ALTA y REVISAR_REGIMEN, por valor)

| Prioridad | p | Contratos | Valor | Entidad | Objeto | Ejemplo |
|---|---:|---:|---:|---|---|---|
| PRIORIDAD_ALTA | 0.74 | 1 | $2.200 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | PRESTAR SERVICIOS DE APOYO LOGÍSTICO PARA EL FORTALECIMIENTO DE LA CAPACIDAD DE RESPUESTA DEL DISTRITO ESPECIAL DE SANTIAGO DE CALI - SECRETARIA DE DESARROLLO T… | `CO1.PCCNTR.10251155` |
| PRIORIDAD_ALTA | 0.44 | 1 | $1.800 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | PRESTAR EL SERVICIO LOGÍSTICO INTEGRAL DE SUMINISTRO DE ALIMENTACIÓN AL PERSONAL OPERATIVO DE LA POLICÍA METROPOLITANA DE SANTIAGO DE CALI; EN EL MARCO DE LA EM… | `CO1.PCCNTR.10017107` |
| PRIORIDAD_ALTA | 0.87 | 2 | $54 M | DIRECCIÓN TERRITORIAL DE SALUD DE CALDAS | Arrendamiento un inmueble que reúna condiciones adecuadas de ubicación; seguridad; accesibilidad; distribución; capacidad; servicios públicos; conectividad y fu… | `CO1.PCCNTR.10051412` |
| PRIORIDAD_ALTA | 0.92 | 5 | $51 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar servicios profesionales al seguimiento de proyectos estratégicos en la Secretaría de Gobierno | `CO1.PCCNTR.10191220` |
| PRIORIDAD_ALTA | 0.89 | 4 | $46 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar sus servicios profesionales en el desarrollo de espacios territoriales de articulación interinstitucional en la Secretaria de Gobierno. | `CO1.PCCNTR.10203496` |
| PRIORIDAD_ALTA | 0.96 | 3 | $41 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar servicios profesionales en la gestión jurídica de la Secretaría de Gobierno. | `CO1.PCCNTR.10191416` |
| PRIORIDAD_ALTA | 0.89 | 3 | $28 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar sus servicios profesionales en el desarrollo de espacios territoriales de articulación interinstitucional de la Secretaria de Gobierno | `CO1.PCCNTR.10203013` |
| PRIORIDAD_ALTA | 0.91 | 2 | $28 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar servicios profesionales en la construcción de estrategias sociales de articulación para la Secretaría de Gobierno | `CO1.PCCNTR.10191435` |
| PRIORIDAD_ALTA | 0.92 | 2 | $23 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar servicios profesionales en la articulación interinstitucional en la Secretaría de Gobierno | `CO1.PCCNTR.10204037` |
| PRIORIDAD_ALTA | 0.91 | 2 | $19 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar sus servicios profesionales en el desarrollo de espacios territoriales de articulación interinstitucional en la Secretaria de Gobierno | `CO1.PCCNTR.10203004` |
| PRIORIDAD_ALTA | 0.93 | 2 | $14 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar sus servicios de apoyo a la gestion en el desarrollo de actividades requeridas en la Secretaria de Gobierno | `CO1.PCCNTR.10202897` |
| PRIORIDAD_ALTA | 0.89 | 2 | $13 M | SANTIAGO DE CALI DISTRITO ESPECIAL - SECRETARÍA DE GESTIÓN DEL RIESGO DE EMERGENCIAS Y DESASTRE | Prestar sus servicios de apoyo a la gestión en la articulación interinstitucional en la Secretaria de Gobierno. | `CO1.PCCNTR.10208924` |
| REVISAR_REGIMEN | 0.90 | 1 | $1.924 M | ALCALDIA MUNICIPIO DE NECOCLI | Ejecución de Obras Experimentales e Intervenciones con soluciones basadas en la Naturaleza; orientadas a la Mitigación y Reducción de los Procesos de Erosión Co… | `CO1.PCCNTR.10081133` |
