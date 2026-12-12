# ADR-0006: Factura, recibido y pago pasan por la compuerta; el pago se retiene contra el precio techo

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0005](0005-reserva-y-salidas-del-sobregiro.md) · [0002](0002-roles-y-login.md) · [PARAMETROS.md](../PARAMETROS.md) §2, §3, §4, §6, §17 · [CONTROL_PRECIOS.md](../CONTROL_PRECIOS.md)

## Contexto

La rúbrica premia el sobrecosto y la factura duplicada **detenidos antes del giro**. Hasta ahora el ciclo factura → recibido → pago no existía en la app: D1–D3 y el sobreprecio eran consultas que miraban lo ya registrado, y nada impedía girar. Una consulta de duplicados fuera de la cola no sirve como control: dos cargas simultáneas de la misma factura la ven ausente las dos.

## Decisión

1. **`FACTURA`, `RECIBIDO` y `PAGO` son solicitudes de `evaluar()`** y se registran con `registrar()`, dentro de la cola por emergencia, como las asignaciones. Invariantes 2–4 por asignación y por factura; D1 (CUFE), D2 (NIT + número) y D3 (SHA-256) contra las facturas aceptadas, leídas en el mismo turno. Todo rechazo va al libro con su regla y su número, y los D1–D3 además como alerta `BLOQUEA`.
2. **La cabecera que decide los duplicados viaja en el `detalle` del evento `FACTURA`**: el estado se relee del libro, sin depender de un join con `facturas`. `facturas`, `factura_items` y `recibidos` guardan el soporte de lo presentado (también lo rechazado), antes de decidir.
3. **El sobreprecio retiene el pago, no la factura.** La factura se acepta con su alerta (`SOBREPRECIO`, `ALERTA` o `BLOQUEA`) y el `PAGO` se rechaza mientras una línea supere `techo × sobreprecio_bloqueo` o haya una alerta `BLOQUEA` abierta (invariante I6). Sobre `sobreprecio_alerta` se paga con alerta.
4. **La compuerta compara contra el precio techo vigente del catálogo** (referencia 3 de §4), con responsable, soporte y vigencia en `catalogo_items`. Sin prima ni z, como pide CONTROL_PRECIOS para un techo. La mediana local y SECOP siguen alertando desde `db/queries/08` sin retener: la política de evidencia de §13 (diversidad, vigencia, mínimos) no está implementada, y retener un pago con una cohorte que no la cumple no se puede defender.
5. **Separación de funciones en la compuerta**: quien registró el `RECIBIDO` de una factura no registra su `PAGO` (`conflictoFunciones`, regla `R1`). El rol lo sigue exigiendo `exigir()` en cada server action (`REVISOR_COMPRAS`, `RECEPTOR`, `PAGADOR`).
6. **Constancia mínima de §6** obligatoria; una constancia por factura en la demo; se causa solo lo recibido (nunca más de lo facturado) y la diferencia sale como alerta `CANTIDAD`.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| D1–D3 como consulta previa en la server action | Carrera: dos cargas simultáneas pasan las dos. Dentro de la cola, una sola. |
| Rechazar la factura con sobreprecio | La factura es un hecho (el proveedor la emitió). Lo que se controla es el giro: se acepta, se alerta y se retiene el pago hasta resolución autorizada. |
| Retener contra la mediana local o SECOP en la compuerta | Sin las condiciones de evidencia de §13, un falso positivo detiene una compra urgente legítima. El techo es un límite de política con dueño. |
| Leer la cabecera desde `facturas` con join al libro | Dos fuentes para un mismo hecho; el libro ya trae la decisión y basta con el `detalle`. |
| Varias constancias parciales por factura | Exige llevar lo recibido por línea entre eventos. Queda para después; hoy un faltante queda alertado. |

## Consecuencias

**Positivas**: duplicado, pago sin recibido, sobreprecio y recibe = paga se detienen antes del giro y quedan en el libro con la regla y el número; `13_integridad_libro` queda en verde sobre la escena de demo.

**Negativas**: resolver una retención de precio (excepción con dos firmas, CONTROL_PRECIOS) todavía no tiene pantalla: una factura retenida queda retenida. El CUFE no se valida aún contra la DIAN (Croma `dian/electronic-document`): la compuerta solo exige que exista y no se repita.

**Riesgos**: el soporte se guarda antes de decidir; si el proceso cae entre el soporte y el evento, queda una factura `CARGADA` sin decisión (visible en `v_facturas_estado`), que se puede volver a presentar.
