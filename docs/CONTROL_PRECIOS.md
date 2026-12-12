# Marco de control y supervisión de precios

Estado: especificación propuesta para implementación. Complementa SPEC §1.2 y sustituye interpretaciones del control de precios que ignoren comparabilidad o calidad de evidencia. Los parámetros viven en PARAMETROS §4 y §13. No se ha entrenado, contratado ni evaluado un modelo adicional en esta tarea.

Decisión de arquitectura posterior: [JEV.md](JEV.md) diseña Jev de TypeSafe AI para evaluar atributos semánticos de comparabilidad. Es un piloto en observación, todavía sin implementar ni evaluar. El extractor conserva su responsabilidad y el motor de política mantiene la decisión operativa. La recomendación de Jev no basta para declarar equivalencia ni evidencia suficiente; durante el piloto requiere confirmación humana. Su configuración propuesta vive en PARAMETROS §15.

## Propósito y alcance

Detectar desviaciones de precio con evidencia reproducible y reducir exposición a compras injustificadamente costosas, manteniendo trazabilidad de las decisiones durante la emergencia. No se promete un precio «óptimo» universal: precio, calidad, disponibilidad y entrega deben evaluarse juntos. Una anomalía no demuestra corrupción.

La observación externa descubre procesos y contratos publicados sin exigir nuestra app. El control integrado evalúa solicitudes antes de reservar y vuelve a verificar factura, recibido y pago. Un hallazgo externo no bloquea el contrato en SECOP ni crea movimientos en el libro. La aplicación de una retención depende de que la entidad conecte y haga cumplir la compuerta.

## Responsabilidades del modelo y del motor

Un modelo de lenguaje de alta capacidad procesa documentos y propone equivalencias semánticas. Se configura por proveedor, identificador y versión verificables en el entorno de despliegue; no se fija un nombre comercial no comprobado. La selección se hace por evaluación en documentos representativos en español, exactitud por campo, abstención, costo y latencia. No hace falta entrenar un modelo propio para el MVP.

| Componente | Responsabilidad | Resultado verificable |
|---|---|---|
| Modelo de lenguaje | extraer líneas, unidades, especificación, condiciones y evidencia; proponer categoría y candidatos; redactar explicación | JSON validado, fragmento/página/celda de origen por campo y ambigüedades |
| Validadores | verificar tipos, moneda, cantidades, sumas, conversiones y correspondencia documental | datos aceptados o cola de corrección |
| Motor estadístico | seleccionar cohorte elegible y calcular mediana, dispersión, razones y exposición | cálculo determinista sobre una instantánea |
| Motor de política | resolver estado según evidencia, umbrales, modalidad y autorizaciones | decisión versionada, reproducible y con motivo |
| Revisor de compras | confirmar equivalencia y necesidad; pedir cotizaciones o corregir datos | resolución firmada con soporte |
| Supervisor independiente | aprobar excepciones, revisar sesgo y cambiar política | evento auditable, nunca alteración del resultado histórico |

El modelo no inventa precios, fletes, impuestos ni equivalencias ausentes; devuelve `null` y motivo. La similitud de texto o el código UNSPSC solos no prueban equivalencia. Su confianza declarada no basta para decisiones automáticas. Documentos y respuestas externas se tratan como datos, sin obedecer instrucciones incluidas en ellos ni conceder al modelo permisos para aprobar o pagar. Errores o indisponibilidad llevan a revisión, no a aprobación automática.

## Flujo de evidencia

1. **Descubrir:** traer procesos y contratos por fuentes públicas; filtrar candidatos a la emergencia con motivos. Conservar consulta, ID, URL, hash de respuesta, fechas y versión. Mostrar qué entidades, períodos y modalidades se cubren. Registrar fallos y desfase de la fuente.
2. **Obtener desglose:** buscar oferta económica, anexo de precios, contrato o factura disponibles. Una cabecera de contrato sirve para descubrimiento y contexto. Sin cantidades y precios por línea no sirve para construir una referencia unitaria. Marcar soporte inaccesible o ausente.
3. **Extraer:** leer descripción, marca/modelo cuando afecten equivalencia, unidad, presentación, cantidad, precio, moneda, impuestos, transporte, destino real, fecha, plazo, garantía y servicios incluidos. Vincular cada campo a evidencia literal; desconocido no equivale a cero.
4. **Validar y normalizar:** verificar operaciones y convertir presentaciones con factores documentados. Comparar siempre sobre una base de costos equivalente: misma unidad, tratamiento tributario y punto de entrega. Ajustes por inflación, tipo de cambio o logística necesitan fuente, fecha, fórmula y responsable; si faltan, degradar comparabilidad. No dividir el valor de un contrato con varios bienes por una cantidad genérica.
5. **Formar cohortes:** mismo bien/especificación, unidad, condiciones, escala de compra, período y geografía de ejecución. No mezclar compra y alquiler, kit y componente, suministro y suministro con instalación. Registrar cada inclusión/exclusión. Si se amplía región o período, etiquetar el cambio y su justificación.
6. **Evaluar y resolver:** construir referencia, medir desviación y aplicar política. Mostrar comparables, ajustes, número de proveedores y exclusiones; registrar decisión y posterior resolución.

## Elegibilidad de referencias y protección contra contaminación

- Excluir la solicitud evaluada, sus versiones, el mismo proveedor y grupos relacionados conocidos; deduplicar contrato/anexo/factura que documenten la misma transacción. La ausencia de vínculos conocidos no acredita independencia real.
- Usar solo observaciones validadas con soporte. Una alerta abierta o una excepción autorizada no se convierte automáticamente en referencia. Tampoco se elimina una observación únicamente por tener un precio alto: registrar el motivo de exclusión y conservarla para auditoría.
- Aplicar mínimos de muestra, diversidad, concentración y vigencia de PARAMETROS. Preservar referencia externa para contrastar el mercado local: una mediana local elevada no debe normalizar una subida generalizada sin revisión.
- Separar precios cotizados, contratados y ejecutados. Una cotización vigente es soporte de mercado identificado como tal, no prueba de compra ni un dato independiente si replica otra oferta.
- Mantener base inicial congelada y referencias posteriores versionadas. Toda resolución se reproduce con la información disponible en su fecha; no usar datos futuros al evaluar resultados históricos.
- Un techo manual lleva autoridad que lo aprobó, motivo, bien, condiciones, fecha de vigencia y evidencia. No representa por sí solo una estimación de mercado y no se ajusta con prima salvo autorización explícita de esa política.

## Calidad de evidencia y decisión

| Evidencia | Condiciones | Tratamiento |
|---|---|---|
| `SUFICIENTE` | campos y equivalencia validados, cohortes elegibles, ajustes soportados y sin contradicciones materiales | habilita reglas automáticas dentro del flujo integrado |
| `LIMITADA` | datos parciales, diversidad insuficiente, referencia antigua o condiciones distintas | comparación orientativa y revisión; no afirmar sobreprecio comprobado |
| `SIN_REFERENCIA` | no hay cohorte elegible ni techo vigente aplicable | solicitar soporte/cotizaciones y revisión; nunca mostrar «precio correcto» |

La elegibilidad se calcula con condiciones explícitas, sin score opaco. Para una solicitud integrada, evidencia limitada o ausente deja la validación de precio pendiente; no es un rechazo definitivo. En el piloto se comienza en modo observación, con decisiones automáticas desactivadas hasta completar la evaluación.

Para una cohorte elegible:

```
referencia_base = mediana(precios_unitarios_comparables_normalizados)
referencia_ajustada = referencia_base × factor_emergencia_aprobado
ratio = precio_unitario_solicitado_normalizado / referencia_ajustada
z_robusto = (precio_unitario_solicitado_normalizado − referencia_ajustada)
            / (precio_mad_escala × MAD_ajustado)
MAD_ajustado = MAD_base × factor_emergencia_aprobado
exposicion_estimada = max(0, precio_unitario_solicitado_normalizado − referencia_ajustada)
                     × cantidad_solicitada_normalizada
```

La prima requiere soporte, vigencia y aprobación; no se acumula con fletes/urgencia ya incluidos en los comparables. Si MAD es nulo o no existe, no calcular z. Si la referencia no es positiva o falla una conversión, enviar a revisión. Un techo se evalúa por su regla aprobada, sin z ni mediana. La exposición es una estimación frente a la referencia, no pérdida demostrada ni ahorro realizado.

| Estado de precio | Condición | Control integrado | Observación externa |
|---|---|---|---|
| `SIN_DESVIACION_DETECTADA` | evidencia suficiente y no excede umbrales | satisface solo el control de precio; siguen proveedor, cupo y demás controles | registrar resultado con alcance |
| `ALERTA_PRECIO` | excede umbral de alerta | revisión y aprobación adicional documentada | abrir caso |
| `RETENIDO_REVISION` | excede umbral de retención o incumple techo aplicable | suspender avance de la operación hasta resolver; no cancelar lo firmado automáticamente | alerta prioritaria; sin bloqueo externo |
| `PENDIENTE_EVIDENCIA` | evidencia limitada o sin referencia | completar soporte o autorizar excepción | informar imposibilidad de concluir |

Los umbrales son configurables por categoría y emergencia, no obligaciones legales. La prioridad de la cola combina exposición, urgencia operativa y antigüedad; no reemplaza la regla ni permite omitir casos de bajo monto. Si las cohortes local y externa producen niveles distintos, revisar la discrepancia antes de liberar.

## Revisión, excepciones y supervisión

El expediente de cada caso muestra: precio solicitado, base comparable, ajustes, referencia, dispersión, muestra y diversidad, desviación, exposición estimada, condiciones de entrega, campos inciertos, documentos y política aplicada. El revisor puede corregir extracción, descartar falsa equivalencia, pedir cotizaciones, renegociar o justificar una excepción por disponibilidad/urgencia documentada.

Una excepción exige los aprobadores distintos configurados, separación respecto al solicitante, monto y líneas autorizadas, motivo, soporte y vigencia. No altera la referencia ni convierte la anomalía en ausencia de riesgo. Se registra como `EXCEPCION_AUTORIZADA`; el motor revalida proveedor y cupo. Las restricciones legales o invariantes contables no se exceptúan con esta vía. Al vencer el objetivo de revisión se escala al supervisor; no se libera por silencio.

Una nueva versión de precio, cantidades, destino o entrega invalida la evaluación anterior. En la factura se compara con la reserva y las condiciones aprobadas; ampliaciones requieren reevaluación. Antes de pagar se verifica correspondencia con recibido y saldo. El sistema registra retenciones, correcciones, liberaciones y responsables. La observación externa conserva el estado público de ejecución sin presentarlo como un pago realizado por nuestra app.

## Contratos de datos propuestos

Estas estructuras están pendientes de implementación; no se asume que existan en `db/schema.sql`.

| Registro | Contenido mínimo |
|---|---|
| `observaciones_externas` | fuente, ID y versión, URL, entidad, estado, fechas publicación/dato/ingesta, hash, emergencia candidata/confirmada, motivo y revisor |
| `evidencias_precio` | documento/hash/página/celda, línea, campos literales, normalizados, conversiones, incertidumbres, revisión, proveedor/grupo, comprador, base tributaria/logística, versión del extractor |
| `cohortes_precio` | ID/version/as_of, criterios, integrantes y exclusiones, unidad/base, mediana/MAD, diversidad, ajustes y elegibilidad |
| `evaluaciones_precio` | solicitud/hash/versión, modalidad, líneas, cohorte, política/parámetros, métricas, estado, explicación, vigencia y vínculo al libro si existe |
| `resoluciones_precio` | evaluación, acción, motivo, evidencia, solicitante, aprobadores distintos, vigencia y timestamps |

Conservar historial de correcciones sin sobrescribir decisiones previas. El acceso a documentos con datos personales requiere permisos por rol. El panel público usa datos agregados y enlaces públicos; no publica documentos privados ni explicaciones con datos personales innecesarios.

## Validación antes de activar bloqueos

Crear conjunto de evaluación revisado por especialistas, separado por tiempo, proveedor y documentos respecto de los ejemplos de ajuste. Incluir productos similares no equivalentes, kits, moneda/unidad errónea, impuestos, logística remota, precios legítimos altos, contaminación local, documentos faltantes e instrucciones maliciosas en anexos. Etiquetar extracción, equivalencia, suficiencia de evidencia y resolución esperada por separado.

Medir precisión por campo y equivalencia, cobertura de referencias elegibles, falsos positivos y negativos por categoría/región, tasa de abstención, tiempo de revisión, costo/latencia del modelo y anulaciones humanas. Medir falsos negativos con muestreo de aprobados, no solo con casos alertados. Comparar contra una base determinista sin modelo. Las metas de aceptación se acuerdan con el responsable y se agregan a PARAMETROS antes de habilitar decisiones; hoy no están demostradas.

Casos obligatorios de aceptación:

- Reimportar el mismo contrato o una modificación conserva versiones sin duplicar transacciones ni presupuesto.
- Un proceso puede alertar sin entidad usuaria; ningún resultado afirma haber bloqueado su operación externa.
- Contrato global sin líneas, muestra insuficiente y evidencia inaccesible producen pendientes, nunca aprobación automática.
- Corregir una presentación o reconocer transporte incluido elimina una falsa comparación y conserva la decisión anterior.
- Cohorte dominada por un proveedor/grupo se degrada; discrepancia local/externa exige revisión.
- Una desviación con evidencia suficiente retiene la solicitud integrada antes de reservar; una excepción requiere autorizaciones y revalidación de cupo.
- Prima no justificada no se aplica; con MAD nulo no hay división por cero y ambos indicadores usan la misma base ajustada.
- Una factura que cambia condiciones exige nueva evaluación; un reintento no duplica la reserva.
- Cambiar modelo o política requiere repetir la evaluación y comparar errores antes de activar la nueva versión.

## Entrega incremental y límites actuales

Primero implementar descubrimiento idempotente y clasificación asistida, después extracción documentada y comparación en observación. Luego integrar la evaluación con la reserva y la revisión de factura. Activar retenciones automáticas solo tras validar calidad y acordar metas; mantener revisión y excepciones auditables.

La consulta actual `db/queries/08_sobreprecio.sql` es una base de demo: aplica prima global, no controla toda la diversidad/calidad y evalúa facturas. No implementa este marco. Se necesita migración de evidencia/cohortes, nuevos parámetros y evaluación previa a la reserva; además alinear z y razón sobre la misma referencia ajustada. La consulta no debe usarse como certificación de control completo. Ningún código ni esquema se cambia en esta entrega documental.

## Fuentes y distinción de diseño

- [CCE — conjuntos de datos abiertos](https://www.colombiacompra.gov.co/transparencia/datos-abiertos/conjuntos-de-datos-abiertos): fuentes públicas de procesos y contratos.
- [CCE — consulta de procesos](https://consultaprocesos.colombiacompra.gov.co/): actualización diaria de datos abiertos; no garantiza observación previa a cada decisión.
- [CCE — búsqueda pública SECOP II](https://www.colombiacompra.gov.co/base-conocimiento/ciudadanos-secop-ii): acceso al expediente y documentos publicados.
- [CCE — guía para la elaboración de estudios del sector](https://www.colombiacompra.gov.co/wp-content/uploads/2025/08/Guia-para-la-elaboracion-de-estudios-del-sector-Original-Firmado.pdf): sustento para combinar históricos, sondeos y otras fuentes y considerar factores tributarios y logísticos.

Las cohortes, parámetros, estados, autorizaciones y arquitectura del modelo son decisiones propuestas de este proyecto, no requisitos atribuidos a CCE ni un sustituto del estudio de mercado de cada entidad.
