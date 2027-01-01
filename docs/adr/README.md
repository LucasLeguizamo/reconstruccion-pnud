# Decisiones de arquitectura (ADR)

Decisiones difíciles de revertir, con su contexto y las alternativas descartadas. El lenguaje del dominio está en [CONTEXT.md](../CONTEXT.md); los números, en [PARAMETROS.md](../PARAMETROS.md).

| ADR | Título | Estado | Fecha |
|---|---|---|---|
| [0001](0001-parametrizacion.md) | Parámetros versionados en ClickHouse, lectura única y cambios en vivo por emergencia | Aceptada | 2026-12-12 |
| [0002](0002-roles-y-login.md) | Seis roles append-only, login solo para escribir y separación de funciones en el servidor | Aceptada (demo); producción propuesta | 2026-12-12 |
| [0003](0003-lectura-publica-y-api-para-agentes.md) | Lectura pública por API JSON de solo lectura, PII oculta y MCP después | Aceptada | 2026-12-12 |
| [0004](0004-pildoras-de-video-para-la-ciudadania.md) | Píldoras de video para la ciudadanía: Claude redacta, el libro pone las cifras, COMUNICACIONES aprueba | Aceptada (demo) | 2026-12-12 |
| [0005](0005-reserva-y-salidas-del-sobregiro.md) | Pesos base para que la reserva se recupere, recorte proporcional sin corrimiento y tres salidas del sobregiro | Aceptada | 2026-12-12 |
| [0006](0006-ciclo-de-pago-en-la-compuerta.md) | Factura, recibido y pago pasan por la compuerta; el pago se retiene contra el precio techo | Aceptada (completada por 0007) | 2026-12-12 |
| [0007](0007-ataques-a-la-compuerta.md) | Adición con actor verificado, D4/D5 y catálogo en la compuerta, y la resolución con dos firmas como única salida de un pago retenido | Aceptada (completada por 0008) | 2026-12-12 |
| [0008](0008-reserva-firmas-y-d4-agregado.md) | Consumir reserva exige sus firmas, la compuerta verifica el rol del firmante, D4 por ítem agregado y dirección de toda clave | Aceptada | 2026-12-12 |
| [0009](0009-umbrales-de-observacion-calibrados-con-el-historico.md) | Umbrales de observación calibrados con el histórico de urgencia manifiesta y precios de referencia de la TVEC | Aceptada | 2026-12-12 |
| [0010](0010-score-de-auditoria.md) | Score de auditoría de cada contrato SECOP, con régimen legal, tipo de regla y desglose que suma exacto | Aceptada (calibración preliminar); en parte reemplazada por 0026 | 2026-12-12 |
| [0011](0011-regimen-especial-de-emergencia.md) | Las reglas se leen contra el régimen especial de emergencia: lo que la ley permite no alerta como irregular y solo la inhabilidad en firme bloquea por ley | Aceptada (implementada en ADR 0010) | 2026-12-12 |
| [0012](0012-pqr-a-la-contraloria.md) | El sistema prepara la PQR a la Contraloría desde una anomalía; una persona la firma y otra la radica | Aceptada (demo) | 2026-12-12 |
| [0013](0013-recalibracion-de-ruido-del-score.md) | Recalibración de ruido del score de auditoría, reglas por entidad y vocabulario | Aceptada (calibración preliminar); en parte reemplazada por 0026 | 2026-12-12 |
| [0014](0014-capacidad-en-la-compuerta.md) | Señal S9 «capacidad» en la compuerta: lo asignado frente al patrimonio en RUES pide segunda firma antes de girar | Aceptada | 2026-12-12 |
| [0015](0015-experiencia-y-precio-unitario-con-datos-abiertos.md) | Experiencia del contratista y precio unitario con datos abiertos | Aceptada | 2026-12-12 |
| [0016](0016-procesos-contra-contratos-y-universo-art66.md) | El art. 66 se busca fuera del SNGRD (gobernaciones y alcaldías del ámbito), el régimen especial propio se separa y la publicidad se mide con procesos contra contratos (A23, A29) | Aceptada (calibración preliminar); en parte reemplazada por 0026 | 2026-12-12 |
| [0017](0017-pnpm.md) | pnpm como gestor de paquetes, con web/ y video/ como proyectos independientes | Aceptada | 2026-12-12 |
| [0018](0018-fngrd-sismo-se-audita-por-transferencias.md) | La plata del FNGRD para el sismo se audita por transferencias, no por contratos | Aceptada | 2026-12-12 |
| [0019](0019-indexacion-publica.md) | Vistas públicas indexables con origen explícito, canónicas y exclusión de rutas de operación | Aceptada | 2026-12-12 |
| [0020](0020-system-one-dos-proveedores.md) | System One con dos proveedores: Jev para juicios cortos y SubQ para contexto largo | Aceptada | 2026-12-13 |
| [0021](0021-comunidad-open-source.md) | Licencia MIT, contribución, convivencia y comprobaciones públicas sin secretos | Aceptada | 2026-12-12 |
| [0022](0022-ciclo-de-auditoria-programado.md) | Ciclo de auditoría programado: ingesta, agentes, Croma con presupuesto por ciclo y delta entre corridas | Aceptada (programación reemplazada por 0032) | 2026-12-13 |
| [0022](0022-actualizaciones-dependencias.md) | Actualizaciones verificadas, parejas compatibles y límites explícitos del toolchain | Aceptada | 2026-12-13 |
| [0023](0023-reputacion-de-contratistas-con-croma.md) | Reputación de los contratistas de la crisis con Croma: antecedentes, vínculos y capacidad para todos, por valor y con presupuesto propio | Aceptada | 2026-12-13 |
| [0024](0024-persona-natural-efectiva-ley-1581.md) | Persona natural efectiva: lo público no muestra la cédula ni el nombre de quien SECOP marca como jurídica (Ley 1581) | Aceptada | 2026-12-13 |
| [0025](0025-evidencia-vencida-y-reglas-ruidosas.md) | Evidencia vencida (A17, A27, A21) y alcance de las reglas ruidosas (A3, A6, A13), con la tasa de acierto de cada regla | Aceptada | 2026-12-13 |
| [0026](0026-historial-secop-en-la-compuerta.md) | Señal S10 «historial»: el peor contrato del proveedor en SECOP pide segunda firma antes de asignarle | Aceptada (ampliada por 0033) | 2026-12-13 |
| [0027](0027-instancia-unica-de-la-compuerta.md) | La compuerta escribe desde una sola instancia; el lock distribuido queda como camino de subida | Reemplazada por 0031 (la instancia única); vigente el test en proceso | 2026-12-13 |
| [0028](0028-contratista-sin-identificacion-a31.md) | A31 marca al contrato de la crisis cuyo contratista no trae un identificador usable («No Definido»): razón para revisar, 30 puntos, alcance CRISIS | Aceptada (calibración preliminar) | 2026-12-13 |
| [0029](0029-entidad-clasificada-como-persona-natural.md) | Consorcios, sociedades y convenios del Decreto 092 que SECOP llama persona natural van por la ruta de empresa; A32 marca a la persona natural con contrato de cuantía atípica | Aceptada (calibración preliminar) | 2026-12-13 |
| [0030](0030-valores-con-decimales-de-secop.md) | La ingesta de SECOP lee los valores con decimales como Decimal128 y los redondea al peso; antes los guardaba como $0 | Aceptada | 2026-12-13 |
| [0031](0031-compuerta-en-varias-instancias.md) | La compuerta escribe desde varias instancias con un turno en ClickHouse y un reverso compensatorio | Aceptada | 2026-12-13 |
| [0032](0032-ciclo-de-auditoria-en-vercel-cron.md) | El ciclo de auditoría corre en un cron de Vercel (dos fases, un ciclo a la vez) con el SQL en un solo lugar para bash y TypeScript; reemplaza la programación en GitHub Actions de 0022 | Aceptada | 2026-12-13 |
| [0033](0033-a32-pide-segunda-firma-en-s10.md) | A32 (persona natural con contrato de cuantía atípica) pide la segunda firma de S10 sin importar el nivel; lista parametrizada `gate_historial_reglas_firma` | Aceptada | 2026-12-13 |
| [0034](0034-antecedentes-de-persona-natural-a32.md) | Antecedentes de la persona natural de A32 con Croma, sin publicarla (tabla interna pn_antecedentes, A11); corrida nombrada de la reputación con presupuesto propio; NIT con guion | Aceptada | 2026-12-13 |
| [0035](0035-reputacion-de-contratistas-historicos.md) | Reputación de las 100 empresas contratistas de antes del sismo con Croma: mismo embudo de 0023, tope propio en el ledger y jobs 202 | Aceptada | 2026-12-13 |
| [0036](0036-voz-en-off-de-las-pildoras.md) | Voz en off de las píldoras con ElevenLabs: la cifra se dice en palabras desde el libro, nunca desde un modelo | Propuesta (enmienda 0004) | 2026-12-12 |
| [0037](0037-plataforma-por-actor.md) | Paneles por actor (validador, contratista, proveedor, ciudadano, público) sobre la misma compuerta, entidad por usuario y Croma con respaldo rotulado | Aceptada (demo) | 2026-12-12 |
| [0038](0038-contratos-de-bogota-en-lenguaje-sencillo.md) | Contratos de Bogotá en lenguaje sencillo (`/bogota`): todos los del Distrito, en una tabla aparte de la auditoría | Aceptada | 2026-12-31 |

## Cómo agregar una

1. Copiá la estructura de una existente a `NNNN-titulo-con-guiones.md` (siguiente número).
2. Secciones: Estado, Fecha, Relacionadas, Contexto, Decisión, Alternativas descartadas, Consecuencias.
3. Sin números nuevos en el ADR: van a PARAMETROS.md y el ADR los referencia.
4. Actualizá este índice en el mismo PR.

Una decisión aceptada no se edita: se escribe otra que la reemplaza y la vieja pasa a «Reemplazada por NNNN».

Estados: Propuesta · Aceptada · Rechazada · Obsoleta · Reemplazada.
