# Pitch de 3 minutos y preguntas del jurado

El video de entrega (60–90 s) está en [`video/`](../video/) y sigue [SPEC §6](SPEC.md). Este documento es el guion hablado de 3 minutos para la defensa en vivo (demo completa en [PLAN §4](PLAN.md)) y las respuestas cortas a lo que el jurado va a preguntar. Toda cifra sale de una escena de `db/escena.sh`; si se cambian parámetros, hay que recalcular.

## Guion de 3 minutos

| Min | Qué se dice | Qué se ve (quién hace clic) | Criterio |
|---|---|---|---|
| 0:00–0:20 | «En una emergencia el sobrecosto se ve cuando la plata ya se giró. Una carpa a $1.850.000 con techo de $980.000 se descubre en una auditoría, no antes del pago.» | Cuadre de la escena, 6 rubros. | Impacto |
| 0:20–0:35 | «El reto pregunta cómo reconstruir sin perder el control. Nuestra respuesta, en una frase: ningún peso sale sin pasar la compuerta.» | Cuadre: AGUA en rojo (100 %), SAL en naranja (95 %). | Innovación |
| 0:35–0:55 | «Cada tope es un porcentaje del total vigente, y el total cambia con cada compromiso. Diez millones a Albergue: hay cupo, el proveedor está validado, pasa y la barra sube.» | `coord1` asigna 10 M a ALB; la barra pasa de 81,5 % a 83,5 %. | Técnica |
| 0:55–1:25 | «Treinta millones a Agua: bloqueado, y el rechazo queda en el libro con su motivo y su número. Nadie pasa del 10 % del tope en una asignación. Cerca del tope se exigen dos firmas distintas.» | `coord1` asigna 30 M a AGUA (CUPO), 60 M a ALB (MONTO_MAX), 10 M a SAL (segunda firma de `aprob1`). | Técnica, auditoría |
| 1:25–1:35 | «En SECOP real, esta fundación recibió $10.100 M con $89 M de patrimonio. En nuestra compuerta, esa asignación habría pedido dos firmas antes de firmarse.» | `/auditoria`, contrato de la Fundación Prosperidad y Futuro del Pacífico (NIT 901894980): A27, 113 veces el patrimonio en RUES, y la nota «en la compuerta esto exige segunda firma (S9)». | Impacto, innovación |
| 1:35–2:05 | «Un cooperante retira 400 millones. Los topes se recalculan al instante, la reserva absorbe primero, Agua y Salud quedan sobregiradas: nada se cancela, pero no pueden asignar más. Una adición solo la acepta un actor verificado y, sobre 200 millones, con segunda firma: un donante anunciado no reabre nada; 500 millones de un actor verificado, con la firma de `aprob1`, las reabren sola.» | Recorte con la barra deslizante; adición de `act-anun` (rechazo ACTOR) y de `act-ong` (modal «Segunda firma», `aprob1`); tarjetas antes y después. | Recálculo |
| 2:05–2:35 | «Una factura sana con recibido se paga. Sin recibido, no. El mismo CUFE no entra dos veces. Carpas a +89 % sobre el techo: pago retenido antes del giro. Y quien recibió no puede pagar. El recibido es una acción con constancia; el pago retenido tiene salida, con dos firmas.» | `/factura`: FE-1001 paga; FE-1100 (I3), CUFE repetido (D1), FE-1090 (SOBREPRECIO), FE-1200 con `pagador1` (R1); `receptor1` registra el recibido de FE-1100; en «Pagos retenidos» `coord1` (que no cargó la factura) propone resolver FE-1090, `aprob1` firma y el giro pasa. | Impacto, auditoría |
| 2:35–2:50 | «Seis solicitudes detenidas por 144 millones, cada una con quién y por qué. El libro es completo en ClickHouse: reconstruimos el cuadre a la fecha anterior al recorte con una consulta.» | Panel «Lo que el sistema detuvo»; `db/queries/02_cuadre_a_fecha.sql`. | ClickHouse |
| 2:50–3:00 | «Todo es público por API y en píldoras de video. Siguiente paso: lock distribuido e integración real con DIAN y RUES.» | `/api/v1/.../cuadre`, `/pildoras`. | Viabilidad |

## Preguntas probables

**¿Quién puede saltarse el bloqueo?**
Nadie con un clic. Un rubro bloqueado o sobregirado no recibe asignaciones nuevas. Las salidas son tres y todas quedan en el libro con firmas: mover peso entre rubros, liberar saldo de una asignación o aceptar el sobregiro con dos firmas (`aprobaciones_sobregiro`, PARAMETROS §2). Cada acción revisa el rol en el servidor, y quien solicita no puede firmarse a sí mismo. Un intento sin rol también se registra (R1).

**¿Por qué ClickHouse?**
Porque el libro es append-only y completo: más de 60 eventos en la escena de grabación, rechazos incluidos, sin UPDATE ni DELETE. Eso da el cuadre a cualquier fecha con una consulta (`02_cuadre_a_fecha.sql`), vistas materializadas para el cuadre actual y alertas (duplicados, sobreprecio) como SQL sobre datos públicos de SECOP. Un tablero de lo ejecutado no puede impedir nada; la regla de cupo sí, y necesita el libro entero para decidir.

**¿Qué pasa si dos personas asignan a la vez?**
Pasa una y la otra queda como rechazo en el libro, aunque lleguen a servidores distintos. Cada emergencia tiene un turno en ClickHouse: una instancia de Vercel anota que lo pide, relee con lectura fuerte y solo escribe si su pedido es el único vivo; si el turno vence antes de escribir, no escribe (ADR 0031). Además, después de aceptar una asignación la compuerta relee el rubro y, si quedó por encima del tope, la revierte con una `LIBERACION` y un `RECHAZO` de regla `CONCURRENCIA`, sin borrar nada. Prueba: dos procesos `node` contra la misma base lanzan 8 asignaciones a la vez por los últimos 10 M de un rubro; pasa exactamente una, las otras siete quedan como `RECHAZO CUPO` y el comprometido termina igual al tope (`pnpm test:cola`; salida guardada en [docs/evaluaciones/concurrencia-multiproceso-2026-12-13.md](evaluaciones/concurrencia-multiproceso-2026-12-13.md)). Límite honesto: el reverso automático cubre las asignaciones, que es donde se va la plata; facturas y pagos los protege el turno, sin reverso.

**¿Cómo sabe que el precio es alto?**
Compara contra el precio techo vigente del catálogo, cargado con responsable, soporte y vigencia (PARAMETROS §4). Si `precio / techo` supera `sobreprecio_alerta` se paga con alerta; si supera `sobreprecio_bloqueo` (×1,5) el pago se rechaza y se retiene. En la demo: $1.850.000 contra $980.000, +89 %. La alerta siempre dice la regla, el número y el umbral; no hay puntajes opacos. Un ítem sin techo vigente tampoco pasa solo: se acepta la factura pero el pago se retiene con la alerta `SIN_REFERENCIA`, y un ítem fuera del catálogo se rechaza (`CATALOGO`). La mediana local y SECOP solo alertan, no bloquean.

**¿Y los contratos que ya se firmaron por urgencia del sismo?**
La regla A19 marca toda urgencia del DL 1420 cuyo objeto no nombra el sismo: 485 contratos, sin distinguir. Un modelo System One (SubQ Snap) lee el objeto de cada uno y responde qué necesidad describe; una regla de código lo convierte en prioridad. Resultado: 485 alertas → 86 para revisar primero ($4.316 M). Por ejemplo, unos 50 contratos de personal de la Secretaría de Gobierno de Cali pagados por la de Gestión del Riesgo con la urgencia del sismo. Cada fila muestra el objeto literal, las cuatro probabilidades y la regla; es observación, no cambia el score ni bloquea (`/auditoria/a19`, `GET /api/v1/contratos/auditoria/a19`). La precisión medida y sus límites están en `docs/evaluaciones/`.

**¿Y un falso positivo?**
El costo de un falso positivo es una demora, no una pérdida: lo que se retiene es el giro, la factura queda aceptada y la retención dice «hasta resolución autorizada». La decisión final es humana, con rol, y queda en el libro. Cada rechazo muestra su regla y su cifra para que quien revisa pueda refutarla, y el techo es un límite de política con responsable, no una opinión del modelo. Los umbrales viven en PARAMETROS y los cambios son auditables. Esa salida existe y queda en el libro (ADR 0007): `RESOLVER_ALERTA` con justificación obligatoria, la propone un REVISOR_COMPRAS que no cargó la factura y firma un APROBADOR distinto; escribe un evento `RESOLUCION`, y el pago relee al proveedor antes de salir. Está en la sección «Pagos retenidos» de `/factura` y en el video.

## Lo que no mostramos en el video, por honestidad

- Píldoras de video: la página y la API existen, pero la generación llama a Claude y necesita credencial; en la grabación no había ninguna aprobada.
- S9 en vivo: la escena no tiene un proveedor con patrimonio en RUES sobre el umbral, así que el beat de la Fundación se muestra en `/auditoria` y lo respalda el test «caso real» de `web/test/compuerta.test.ts`, que lee su patrimonio de `croma_cache` y verifica que la asignación pide dos firmas (ADR 0014).
- Validación en vivo de un NIT nuevo con Croma (RUES/SECOP): cuesta créditos; el video muestra `/proveedores` con las señales ya evaluadas, cada una con su número, umbral, fuente y fecha.
