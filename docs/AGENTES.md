# Spec de agentes del producto

Estado: propuesta para revisión. Sin implementación ni llamadas a proveedores.

## Decisiones y pendiente

Decisión del usuario: usar **Eve de Vercel**, junto con **Next.js y TypeScript**. Eve ejecuta los agentes y sus herramientas; Jev de TypeSafe AI sigue siendo el evaluador semántico de comparabilidad. Son capas distintas. Las versiones exactas de dependencias se fijarán al implementar.

Esta spec define los roles del producto. Los expertos de `.claude/agents/` ayudan a construirlo y no son procesos de la plataforma. Los roles siguientes pueden implementarse como servicios y tareas; no requieren un modelo distinto ni un bucle autónomo por rol.

Prevalecen [SPEC.md](SPEC.md), [CONTROL_PRECIOS.md](CONTROL_PRECIOS.md), [JEV.md](JEV.md) y [PARAMETROS.md](PARAMETROS.md) para las reglas del dominio. Este documento concreta la nueva elección de orquestación con Eve, sin sustituir el piloto de Jev.

## Objetivo y límites

Convertir documentos y datos públicos en evidencia trazable para revisar compras de una emergencia. Separar observación externa de control integrado en cada expediente y resultado. La observación externa alerta, sin bloquear operaciones ajenas.

La IA extrae, propone y explica. Código y SQL validan cantidades, identidades exactas, duplicados, cálculos monetarios, reglas de proveedor y cupo. Las resoluciones humanas quedan firmadas y auditadas. Ningún agente dispone de herramientas para aprobar excepciones, reservar recursos o ejecutar pagos.

## Roles y contratos

| Rol | Entrada autorizada | Trabajo | Salida y límite |
|---|---|---|---|
| Observador de contratación | Alcance configurado de entidades, fechas, territorio y categorías | Conectores paginados, captura de versiones y propuesta de vinculación a emergencia | Observación y candidato con motivos y fuentes. El modelo solo ayuda en vinculación ambigua; un contrato importado no crea movimientos contables |
| Extractor documental | ID de documento accesible, hash y versión | Leer encabezado, líneas, condiciones y fragmentos de soporte; proponer normalización | Campos literales y normalizados con citas, ausencias y contradicciones. CUFE, NIT y total nunca se inventan |
| Analista de proveedores | NIT validado, solicitud y emergencia | Consultar fuentes mediante adaptadores, organizar hallazgos y aplicar reglas documentadas | Señales y score desglosado calculado en código; fuente, fecha y cobertura. Falta de información no equivale a proveedor limpio |
| Analista de comparabilidad | Par de líneas validadas y evidencia mínima | Evaluar equivalencia técnica por atributo mediante el adaptador semántico | Recomendación y evidencia por atributo. Jev permanece en observación; solo pares confirmados por humanos alimentan la cohorte operativa |
| Detector de inconsistencias | Factura, reserva, recibido y registros accesibles | Ejecutar reglas de duplicidad y correspondencia; proponer revisión semántica cuando haga falta | Alertas con IDs, regla, valores y evidencia. Una coincidencia exacta se resuelve en código; la similitud no demuestra fraude |
| Asistente del auditor | Expediente autorizado con resultados persistidos | Resumir hallazgos y explicar soportes faltantes y próximos pasos | Resumen con referencias verificables y límites de evidencia; sin modificar resoluciones ni ejecutar acciones financieras |

Los adaptadores de fuentes devuelven respuestas tipadas; el modelo no elige endpoints o consultas arbitrarias. El observador usa consultas configuradas. Los documentos se resuelven por ID en servidor; no se descargan URLs arbitrarias enviadas por el cliente.

## Diseño concreto en Eve

Propuesta del MVP: un agente raíz `auditor-emergencia`, que cumple el rol de asistente del auditor, y dos especialistas declarados: `extractor` y `comparabilidad`. Observación, proveedor y duplicidad comienzan como workflows y herramientas deterministas. Así se cubren los seis roles sin crear seis conversaciones autónomas.

| Componente | Herramientas permitidas | Resultado |
|---|---|---|
| Raíz `auditor-emergencia` | Leer expediente, consultar hallazgos, solicitar análisis durable | Explicación con citas y ejecución identificable |
| Especialista `extractor` | Leer documento autorizado, devolver extracción estructurada al validador | Extracción propuesta; el servicio valida y persiste la nueva versión |
| Especialista `comparabilidad` | Leer par/evidencia y solicitar evaluación Jev mediante adaptador acotado (`evaluarComparabilidad()` en `web/lib/jev/comparabilidad.ts`, ya implementado y medido por el arnés) | Recomendación por atributo, sin modificar elegibilidad |
| Workflow de expediente | Ejecutar pasos obligatorios de extracción, validación y controles; esperar revisión cuando corresponda | Estado persistido y hallazgos reproducibles |
| Ingesta programada | Consultar fuentes configuradas y registrar observaciones | Cobertura, candidatos y desfase |

El workflow fija el orden de los controles obligatorios; el agente conversacional no puede omitirlos. La resolución humana se registra mediante una acción autenticada del producto. Un prompt de aprobación del framework puede recoger intención, pero no sustituye autorización, soporte, separación de funciones ni revalidación de contenido.

Eve permite especialistas en `agent/subagents/`; estos no heredan herramientas, conexiones o skills del padre. Cada especialista tendrá una lista explícita mínima. Desactivar herramientas predeterminadas y no incorporar shell, escritura de código o automodificación al agente de auditoría. [Estructura oficial](https://eve.dev/docs/concepts/project-structure).

Usar herramientas simples para consultas acotadas y workflows para operaciones con pasos recuperables o espera humana. Los efectos externos van en pasos y conservan idempotencia de dominio. [Workflows de Eve](https://eve.dev/docs/tools/workflows).

## Flujo del MVP

1. Registrar una observación externa o una solicitud integrada, con su modalidad explícita.
2. Obtener documentos y registrar su procedencia y hash. Si no hay desglose, conservar contexto y solicitar evidencia; no convertir el valor global en precio unitario.
3. Extraer y validar campos. Los errores y ausencias materiales pasan a corrección humana.
4. Ejecutar controles de proveedor y duplicidad, y obtener candidatos a comparables con criterios versionados.
5. Evaluar equivalencia con Jev en observación. El auditor confirma o descarta cada par con soporte.
6. Calcular cohorte, referencia y desviación mediante reglas estadísticas; aplicar la política de precios existente.
7. Presentar expediente, motivos y tareas de revisión. Evidencia limitada o ausente permanece pendiente.
8. Solo en control integrado, una acción autorizada de aprobación revalida contenido, política, vigencia, proveedor y cupo dentro de la cola de la emergencia y registra la reserva.

La comparación de factura contra reserva y recibido reutiliza el expediente, pero vuelve a evaluar si cambian condiciones. Aceptar una factura no equivale a pagarla.

## Organización propuesta en Next.js

Rutas y archivos aún no creados:

```text
agent/
  agent.ts
  instructions.md
  channels/eve.ts
  tools/leer_expediente.ts
  tools/analizar_expediente.ts
  subagents/extractor/
    agent.ts
    instructions.md
    tools/leer_documento.ts
  subagents/comparabilidad/
    agent.ts
    instructions.md
    tools/evaluar_par.ts
app/
  (operacion)/emergencias/[id]/expedientes/[expedienteId]/page.tsx
  (operacion)/emergencias/[id]/revision/page.tsx
  api/auditoria/ejecuciones/route.ts
  api/auditoria/ejecuciones/[id]/route.ts
  api/auditoria/expedientes/[id]/resoluciones/route.ts
lib/
  auditoria/contracts.ts
  auditoria/service.ts
  auditoria/repository.ts
  auditoria/authorization.ts
  agentes/observador.ts
  agentes/extractor.ts
  agentes/proveedores.ts
  agentes/comparabilidad.ts
  agentes/inconsistencias.ts
  agentes/asistente-auditor.ts
  integraciones/secop/
  integraciones/croma/
  jev/
  politicas/
  presupuesto/
next.config.ts
```

Integración seleccionada: `withEve` desde `eve/next`. El canal web se monta bajo `/eve/v1/*`; el panel conversacional usa `useEveAgent` desde `eve/react`. La guía actual requiere Next.js 16 y React 19; confirmar compatibilidad y fijar versiones con el scaffold al implementar. Las rutas `app/api/auditoria/*` siguen siendo la API de dominio. [Guía Next.js](https://eve.dev/docs/guides/frontend/nextjs), [cliente web](https://eve.dev/docs/guides/frontend).

El canal verifica la sesión de nuestra app y vincula cada sesión Eve a usuario, entidad y expediente. Herramientas y endpoints vuelven a comprobar acceso; ni el mensaje ni el contexto enviado por el navegador conceden permisos. No usar acceso anónimo para expedientes privados.

El expediente se consulta en servidor. Los componentes interactivos gestionan formularios y seguimiento. Route Handlers y servicios validan entradas y permisos; cada consulta y mutación comprueba entidad, emergencia y rol. Las lecturas de decisiones y saldo requieren información vigente; la caché de fuentes externas se rige por PARAMETROS y conserva fecha y versión.

El SDK de modelos, las credenciales y las consultas a ClickHouse permanecen en módulos exclusivos de servidor. El adaptador Jev conserva las rutas y contratos de JEV.md; las rutas generales de ejecución referencian sus evaluaciones sin duplicarlas.

Para el primer ensayo se conserva el despliegue persistente de SPEC, validando la integración Next.js/Eve y el almacenamiento durable elegido. Eve soporta ejecución durable, pero `eve dev` mantiene sesiones en memoria; no sirve para probar recuperación. [Modelo de ejecución](https://eve.dev/docs/concepts/execution-model-and-durability).

La web y la compuerta corren en Vercel ([ADR 0031](adr/0031-compuerta-en-varias-instancias.md)). La exclusión por emergencia entre instancias la da un turno con plazo en ClickHouse (`compuerta_turnos`), y la relectura tras escribir revierte con eventos nuevos lo que pase el tope. Eve no reemplaza esa garantía: una herramienta de Eve que escriba el libro llama a `registrar()` y pasa por el mismo turno, con los mismos permisos de usuario.

La ingesta y las inferencias se ejecutan fuera de la cola de cupos. No iniciar tareas sin esperar desde una respuesta HTTP ni confiar en la memoria para recuperar trabajo: persistir solicitudes y recuperar pendientes al reiniciar. No escalar réplicas de escritura sin rediseñar exclusión e idempotencia.

## Contrato común de ejecución

La solicitud recibe `emergencia_id`, `expediente_id`, `rol`, IDs/versiones de entradas e `idempotency_key`. El servidor resuelve contexto y modalidad; el cliente no define instrucciones, modelo, umbrales ni herramientas.

Vincular además `eve_session_id`, identificador de workflow y versión de Eve cuando aplique. Una sesión puede contener varias ejecuciones; la conversación no sustituye el expediente ni sus decisiones.

Cada resultado incluye:

- Identidad: `ejecucion_id`, `expediente_id`, `emergencia_id`, rol y modalidad.
- Reproducibilidad: hash de entrada, versiones de extracción/preguntas/política/parámetros, proveedor y modelo solicitado/devuelto cuando corresponda.
- Ejecución: estado, intentos, fechas, latencia, consumo y error sanitizado.
- Dominio: hallazgos tipados, evidencias por ID/ubicación, datos faltantes y necesidad de revisión.
- Alcance: efecto operativo explícito. Una salida de IA no acredita aprobación o reserva.

Estados de ejecución: `PENDIENTE`, `EN_CURSO`, `COMPLETADA`, `ERROR`, `INVALIDADA`. Una tarea completada puede producir un resultado de dominio pendiente de evidencia o revisión; no equivale a compra aprobada. Los estados de recomendación de Jev y de política de precios mantienen sus contratos propios.

El servicio comprueba idempotencia por ámbito y contenido. Repetir la misma clave y contenido recupera el trabajo existente; reutilizarla con contenido distinto devuelve conflicto. Invalidar resultados cuando cambien entradas o política; no sobrescribir el historial.

## Persistencia y fallos

Proponer en una migración futura `auditoria_ejecucion_eventos` para eventos de ciclo de vida y `auditoria_hallazgos` para resultados versionados. Referenciar las tablas específicas de evidencia, cohortes, evaluaciones y resoluciones definidas en CONTROL_PRECIOS y JEV; evitar un expediente paralelo incompatible. El esquema SQL actual no implementa por sí solo estos contratos.

Registrar solicitud antes de inferencia y resultado antes de mostrarlo como persistido. Recuperar pendientes al reiniciar y reconciliar intentos. Un fallo entre llamada y almacenamiento puede repetir costo; no prometer ejecución exactamente una vez. Deducir estado por eventos e IDs estables; ClickHouse no aporta unicidad transaccional para estas solicitudes.

Timeout, respuesta parcial, falta de soporte o caída de una fuente producen error o revisión según el dominio, sin aprobación automática. Los límites numéricos y de presupuesto se toman de PARAMETROS; cualquier límite nuevo debe documentarse allí antes de implementar. No aplicar límites exclusivos de Jev a otros proveedores sin definirlos.

Guardar evidencia y snapshots con acceso restringido. Los logs contienen IDs, estados y métricas, sin secretos o documentos completos. Tratar instrucciones presentes en anexos como datos no confiables. El asistente del auditor solo puede citar evidencia accesible y existente; si falta, debe indicarlo.

## Entregas y aceptación

| Entrega | Resultado revisable | Condición de salida |
|---|---|---|
| Contratos y scaffold | Tipos, validación, estados, fixtures y proyecto Eve/Next.js | Inicializar con el CLI en un directorio nuevo, inspeccionar el AGENTS.md generado y fijar dependencias sin sobrescribir archivos existentes; herramientas por rol y canal autenticado |
| Extracción y expediente | Documento a campos con citas y corrección | Ausencias y errores de sumas/unidades se detectan; corregir genera nueva versión |
| Comparabilidad | Adaptador Jev, preguntas y confirmación humana | Casos de equivalencia, diferencia y evidencia insuficiente; sin efecto operativo de IA |
| Controles y referencia | Proveedor, duplicidad y cohortes con política versionada | Cada hallazgo muestra regla y evidencia; sin muestra válida no se declara precio correcto |
| Flujo integrado | Resolución autorizada y compuerta | Cambio de contenido invalida evaluación; concurrencia e idempotencia no duplican reservas; invariantes del libro preservadas |
| Observación y asistencia | Ingesta periódica y explicación del expediente | Mostrar cobertura/desfase y distinguir datos simulados; explicación basada en referencias existentes |

Comprobar aislamiento entre entidades, acceso por rol, fallos de proveedor/persistencia, reinicio con trabajo pendiente y documentos con instrucciones adversarias. Medir extracción y comparabilidad por separado usando el corpus y metas de los documentos existentes. Una evaluación favorable de IA nunca puede eludir controles de precio, proveedor o cupo.

## Decisiones que faltan

- Fijar versiones de Eve, Next.js, React y Node compatibles con el scaffold oficial y sus documentos instalados. La guía de inicio actual exige Node.js 24 o posterior y recomienda 26.x para instalación manual; verificar antes de fijar el runtime.
- Fijar proveedor/modelo del extractor mediante evaluación; mantener Jev bajo el diseño aceptado.
- Seleccionar y probar almacenamiento durable y despliegue. La compuerta ya escribe desde funciones de Vercel (ADR 0031).
- Definir identidad y roles operativos para el piloto; la demo con identidades sintéticas debe anunciar esa limitación.
- Acordar metas de calidad y costos en PARAMETROS antes de habilitar automatización.

## Fuentes de integración

Consultadas el 2026-12-12. Los contratos de negocio, permisos y reparto de roles anteriores son decisiones de diseño del proyecto.

- [Eve de Vercel](https://vercel.com/eve).
- [Inicio y scaffold oficial](https://eve.dev/docs/getting-started).
- [Estructura del proyecto](https://eve.dev/docs/concepts/project-structure).
- [Next.js](https://eve.dev/docs/guides/frontend/nextjs).
- [Interfaz web y autenticación del canal](https://eve.dev/docs/guides/frontend).
- [Workflows como herramientas](https://eve.dev/docs/tools/workflows).
- [Durabilidad](https://eve.dev/docs/concepts/execution-model-and-durability).
