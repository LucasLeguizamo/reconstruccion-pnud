# ADR-0007: Adición con actor verificado, D4/D5 y catálogo en la compuerta, y la resolución con dos firmas como única salida de un pago retenido

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0006](0006-ciclo-de-pago-en-la-compuerta.md) (la completa: su consecuencia negativa «una factura retenida queda retenida» deja de valer) · [0005](0005-reserva-y-salidas-del-sobregiro.md) · [0002](0002-roles-y-login.md) · [PARAMETROS.md](../PARAMETROS.md) §3, §4, §8, §16, §17

## Contexto

El jurado atacó `evaluar()` sobre `main` f7fed46 y pasaron cinco ataques:

1. **Desvío del cupo por adición.** Con `AGUA` BLOQUEADO, un `COORDINADOR` solo registró una `ADICION` inventada de 50 billones, el rubro se reabrió, asignó 900 M y una `REDUCCION` del mismo monto dejó `AGUA` con 1.300 M comprometidos sobre un tope de 421 M. PARAMETROS §8 dice «Σ compromisos verificados», pero la compuerta no miraba `actores`.
2. **Ítem sin referencia.** Un ítem inexistente («CARPA-X» a $2,5 M) no tenía techo, y sin techo la compuerta no retenía. Tampoco se validaba la fecha de emisión.
3. **Duplicado renumerado.** D2 comparaba el número casi literal: `FE-1001` y `FE1001` pasaban como facturas distintas. D4 (casi duplicado) solo existía como consulta, después de pagar.
4. **Fraccionamiento en asignaciones.** Nueve asignaciones de 50 M al mismo NIT en el mismo rubro pasaron: cada una respetaba el máximo por asignación.
5. **Sin salida para lo retenido.** Un pago retenido no tenía cómo liberarse (ADR 0006, consecuencias negativas) y el pago no volvía a mirar al proveedor: uno sancionado después de la asignación cobraba igual.

## Decisión

Todo se decide en `evaluar()` (dentro de la cola por emergencia, con el estado leído en el turno), todo rechazo va al libro con su regla y su número, y cada número nuevo está en PARAMETROS.

| Ataque | Regla | Dónde |
|---|---|---|
| 1 | `ADICION` exige `actor_id` de un actor `VERIFICADO` y `aportado + monto ≤ compromiso_monto` (regla `ACTOR`); sobre `adicion_monto_segunda_firma`, `aprobaciones_adicion` firmas (`FIRMAS`, modal de segunda firma). `aportado` = Σ `ADICION` − Σ `REDUCCION` del libro con ese `actor_id`. | `adicionar()`; `Estado.actores` lo arma `leerEstado()` desde `actores FINAL` + libro |
| 2 | Ítem fuera del catálogo activo → factura rechazada (`CATALOGO`). Ítem del catálogo sin techo vigente → factura aceptada con alerta `BLOQUEA` `SIN_REFERENCIA` que retiene el pago. Fecha de emisión inválida, anterior a la declaratoria o futura → `FECHA`. | `facturar()`, `pagar()`; `en_catalogo` lo pone `conTecho()` |
| 3 | D2 compara el número normalizado (`normNumero`: alfanumérico, mayúsculas, sin ceros a la izquierda por tramo). D4 se porta a la compuerta con los parámetros de `db/queries/07`: la factura casi duplicada entra con alerta `D4` `BLOQUEA` que retiene el pago. | `facturar()`; la cabecera del evento `FACTURA` guarda fecha e ítems |
| 4 | D5 en asignaciones: si lo asignado al mismo NIT en el mismo rubro dentro de `fracc_ventana_dias` más la nueva supera el **máximo por asignación** aplicable, exige `aprobaciones_fraccionamiento` firmas (regla `D5`; `FIRMAS` si además falta otra firma). | `asignar()`; `Asignacion.fecha` |
| 5 | `RESOLVER_ALERTA`: alerta `BLOQUEA` `ABIERTA` de una factura aceptada, justificación obligatoria, `aprobaciones_resolver_alerta` firmas, y el aprobador no es quien cargó la factura (`R1`). Escribe una **versión nueva** de la alerta (`RESUELTA` o `DESCARTADA`, mismo id, `version` mayor) y un evento `RESOLUCION` en el libro. El `PAGO` se libera solo si toda alerta `BLOQUEA` de la factura está `RESUELTA`; además relee el proveedor y retiene si hoy no está validado (`PROVEEDOR`). | `resolverAlerta()`, `pagar()`; UI en `/factura` |

**Quién puede saltarse un bloqueo: nadie solo.** Reabrir un rubro exige dinero de un actor verificado (y firma sobre el umbral); mover peso, liberar o aceptar un sobregiro quedan como en ADR 0005; liberar un pago retenido exige `REVISOR_COMPRAS` + un `APROBADOR` distinto que no cargó la factura.

**`DESCARTADA` no libera.** Se usa para cerrar una retención confirmada (p. ej. el duplicado era real): la factura no se paga y la alerta sale de la lista de pendientes. Solo `RESUELTA` (revisada y autorizada) libera el giro.

**Evento `RESOLUCION`.** Valor nuevo al final del `Enum8` de `eventos_libro` (`ALTER ... MODIFY COLUMN`, solo metadatos, idempotente). Monto 0: no toca el cuadre. La alerta guarda en `evidencia` la justificación, las firmas y el id del evento; `resuelta_por` lista a quienes firmaron.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Exigir actor también en `REDUCCION` | Un recorte endurece: baja el total y no abre cupo. Si trae actor, se descuenta de lo aportado (así el actor puede volver a aportar hasta su compromiso). |
| Umbral de adición como fracción del total vigente | Con un total chico la segunda firma saltaría por montos ínfimos; un monto en COP es lo que se audita (como `fracc_umbral_cop`). |
| D5 de asignaciones contra `fracc_umbral_cop` | Ese umbral es de facturas (proceso más exigente). Lo que el fraccionamiento de asignaciones esquiva es el máximo por asignación de §5, y es el que depende del tope del rubro. |
| Rechazar la factura casi duplicada (D4) | Puede ser una segunda entrega legítima del mismo pedido. Se acepta, se retiene el giro y una persona decide. |
| Rechazar la factura con ítem sin techo | El ítem existe en el catálogo; falta la referencia, no la compra. Se retiene el pago para revisión humana (§4: `SIN_REFERENCIA`). |
| Guardar las resoluciones solo en `alertas` | `alertas` es `ReplacingMergeTree`: la versión vieja desaparece al hacer merge. El evento `RESOLUCION` deja el rastro append-only en el libro. |
| Usar `DESBLOQUEO` para la resolución | Se confunde con la reapertura de un rubro (píldoras, auditoría y consultas lo leen como tal). |

## Consecuencias

**Positivas**: los cinco ataques fallan con regla y número; la retención tiene salida auditable; el guion responde «¿quién puede saltarse el bloqueo?» en vivo.

**Negativas**: toda adición de la escena y de los tests necesita actor; las adiciones grandes de la escena las firma `aprob1`. Tras llenar un rubro con un mismo proveedor, la siguiente asignación a ese NIT en la ventana pide segunda firma (la escena usa un proveedor nuevo para la asignación de 10 M del guion). D5 de facturas sigue solo como consulta.

**Riesgos**: el rol `APROBADOR` del firmante lo verifica la server action (segunda firma), no `evaluar()`; un pedido armado fuera de la app podría traer cualquier id en `aprobaciones`. Es el mismo límite de todas las firmas (ADR 0002): en producción la firma viene de la sesión propia del aprobador.
