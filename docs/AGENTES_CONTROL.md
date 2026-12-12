# Agentes de control

Un agente de control es una regla, o un grupo de reglas, que mira una fuente y deja **alertas explicables** en `alertas`: regla, número observado, umbral y texto legible. Las reglas deciden. El modelo de lenguaje solo extrae y propone (CONTROL_PRECIOS). Los números viven en PARAMETROS.

Hay dos modos (SPEC §1.2). La diferencia se dice siempre:

| Modo | Fuente | Puede bloquear | Dónde queda |
|---|---|---|---|
| **Observación** | contratos públicos de SECOP | no: solo alerta | `alertas` con `emergencia_id = 'observacion'` |
| **Control integrado** | solicitudes, facturas y pagos que pasan por nuestra compuerta (app o API) | sí: `RECHAZO` en el libro, pago retenido | libro (`RECHAZO`) + `alertas` de la emergencia |

## Agentes

| Agente | Modo | Reglas | Entrada | Estado |
|---|---|---|---|---|
| **Contratos de urgencia** | observación | C1 fraccionamiento · C2 concentración · C3 posible duplicado · C4 monto atípico · C5 ejecución sobre lo contratado (PARAMETROS §15) | `contratos_observados` (SECOP II, urgencia manifiesta) | **hecho**: `db/agentes/`, en la app `web/` |
| **Integridad del libro** | integrado | I0–I6 + IMV (`13_integridad_libro.sql`) | `eventos_libro`, `facturas`, `alertas` | consulta hecha. Falta correrla tras cada evento y alertar si algo da `ok = 0` |
| **Factura** | integrado | D1 CUFE · D2 NIT+número · D3 archivo · D4 casi duplicado · D5 fraccionamiento · sobreprecio | factura cargada (modo compuerta: `factura_id`) | consultas hechas (`04`–`08`, `16`). Falta la compuerta que las llame antes de aceptar |
| **Proveedor** | ambos | S1–S8 (PARAMETROS §5) | Croma `secop/profile` (1 cr.), RUES (10 cr.), Contraloría/Procuraduría (10 + 10) | score y desglose hechos (`14`). Falta el mapa rubro → CIIU (S2) y correrlo sobre los proveedores que ya tienen alerta C1–C5 |
| **Cupo** | integrado | proveedor validado · tope y semáforo · monto máximo por inscripción · firmas · recorte con reserva primero · desbloqueo al adicionar (PARAMETROS §2 y §5) | asignación, adición, recorte | **hecho**: `web/lib/compuerta.ts` (`evaluar()` pura) + `web/lib/libro.ts` (cola por emergencia), pantalla `/cuadre` |
| **Vinculación a la emergencia** | observación | objeto, lugar de ejecución y fechas → `CANDIDATO` / `CONFIRMADO` / `DESCARTADO` | `contratos_observados` + declaratoria | pendiente. El índice ya trae `rubro_sugerido` por UNSPSC |

## Ciclo del agente de observación

```
db/ingesta_secop.sh   → contratos_observados (relee el índice, no duplica)
db/agentes/correr.sh  → cada C*.sql inserta su versión de las alertas (id = regla:contrato)
                        → la alerta abierta que ya no sale pasa a RESUELTA (resuelta_por = agente)
web/                  → alertas de afectados + índice, con filtros por departamento, rubro y regla
```

Primera corrida, 12 dic 2026: 9.295 contratos indexados, 1.173 con alerta. C1 = 59, C2 = 309, C3 = 33, C4 = 839, C5 = 34. Un caso de C5: un contrato publicado con valor $0 ya tiene $222.146 M facturados.

## Orden de construcción

1. **Hecho.** Observación de urgencia manifiesta (C1–C5) y la app que lista a los afectados.
2. Agente de proveedor sobre los NIT con alerta C1–C5: `secop/profile` (1 crédito) da S3, S4 y S8. RUES solo si el contrato pasa `croma_monto_controles_completos`. Presupuesto en PARAMETROS §11.
3. **Hecho (cupo).** Compuerta `evaluar()` + cola por emergencia; todo rechazo queda como `RECHAZO` en el libro. Falta la compuerta de factura (D1–D5, sobreprecio, recibido, pago).
4. El agente de integridad corre tras cada evento: si alguna invariante cae, se alerta en el tablero.
5. Vinculación a la emergencia y precios por línea según CONTROL_PRECIOS.

## Límites

- C4 compara **montos totales**, no precios unitarios. Sirve para encontrar contratos fuera de escala, no para afirmar sobreprecio.
- Una alerta de observación no prueba nada: es una razón para revisar. La app lo dice.
- Ley 1581: un proveedor persona natural queda como `Persona natural` y un hash de su documento. Es un hash sin sal, así que cualquiera puede revertirlo, y la cédula ya la publica SECOP. El tablero no muestra personas.
