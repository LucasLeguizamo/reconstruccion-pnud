# ADR-0008: Consumir reserva exige sus firmas, la compuerta verifica el rol del firmante, D4 por ítem agregado y dirección de toda clave

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0007](0007-ataques-a-la-compuerta.md) (la completa y cierra su riesgo «el rol del firmante lo verifica la server action») · [0005](0005-reserva-y-salidas-del-sobregiro.md) · [0001](0001-parametrizacion.md) · [PARAMETROS.md](../PARAMETROS.md) §2, §3, §4, §16, §17

## Contexto

El jurado atacó `evaluar()` sobre `main` a23b16f y pasaron cuatro ataques:

- **A. Un COORDINADOR solo vacía la reserva.** `REDUCCION` de 200 M atribuida al actor `gob` y luego `ADICION` de 200 M del mismo actor. Ninguna pedía firma (las dos ≤ `adicion_monto_segunda_firma`). El recorte consumió los 100 M libres de `RES` (la reserva absorbe primero), le devolvió a `gob` su saldo de compromiso, y la adición repartió por pesos base: `RES` recibió solo su 5 %. Resultado: `RES` pasó de 100 M a 10 M de tope, 90 M de la reserva terminaron en los demás rubros y `AGUA` pasó de BLOQUEADO a CRITICO. La reserva «se recupera con las adiciones» (ADR 0005), pero a su ritmo base, no de golpe.
- **B. D4 casi duplicado se esquivaba.** Comparaba `ítem|cantidad|precio` exactos: $19.999 por $20.000, la fecha corrida 4 días (ventana de 3) o la misma compra en dos líneas de 500 pasaban. Además `normNumero` hacía iguales `FE-10-01` y `FE-100-1`: rechazaba por D2 una factura legítima.
- **C. Quien cargó la factura pedía la resolución de su alerta.** `rev1` cargó FE-9 al doble del techo (SOBREPRECIO retiene), pidió él mismo `RESOLVER_ALERTA` y la firmó `aprob1`: se aceptó y el pago pasó. Solo se miraba al aprobador.
- **D. Claves que aflojan sin firma.** `AFLOJA` (§16) no tenía `dias_inscripcion_temprana`, `tolerancia_cantidad` ni `fracc_umbral_cop`: subirlas aflojaba un control con una sola persona.

## Decisión

Todo en `evaluar()`, dentro del turno de la cola; cada rechazo va al libro con regla y número; cada número nuevo en PARAMETROS y la semilla.

| Ataque | Regla | Dónde |
|---|---|---|
| A | Una `REDUCCION` que **baja el tope de la reserva** exige `aprobaciones_reserva` firmas (regla `FIRMAS`; el motivo dice cuánto consume y el tope antes → después). Es la misma regla que ya tenía la `REPROGRAMACION` que baja la reserva. El peso de la reserva redondea **hacia arriba** al pasar a ppm y nunca absorbe el residuo, así su tope no baja por redondeo; la única excepción sin firma es devolver la migaja de ese redondeo (lo libre de la reserva ≤ un ppm del total) sin quedar bajo lo comprometido en ella. | `reducir()`, `aPpm()` |
| B | D4 agrega cada factura **por ítem** (Σ cantidad, precio medio = Σ importe / Σ cantidad) y compara con tolerancia: `dup_tolerancia_cantidad` y `dup_tolerancia_precio`, relativas al mayor de los dos. `dup_ventana_dias` pasa de 3 a 7 (fila versión 2 en bases ya sembradas). D2 conserva el separador entre dos tramos de dígitos: `FE-10-01` ≠ `FE-100-1`; `FE-1001` = `FE1001` = `fe 001001` sigue. La consulta `db/queries/07` aplica la misma regla. | `casiDuplicado()`, `normNumero()` |
| C | `RESOLVER_ALERTA` rechaza con `R1` si **quien la pide** cargó la factura (además de si la firma). Y toda segunda firma, en cualquier evento, tiene que ser de un usuario con rol `APROBADOR` vigente: `leerEstado()` lee `roles_vigentes` en el turno (`Estado.aprobadores`) y `evaluar()` rechaza con `R1` cualquier otra. | `evaluar()`, `resolverAlerta()`, `leerEstado()` |
| D | Toda clave sembrada editable tiene dirección en `AFLOJA` o está en `SIN_DIRECCION` con su porqué, en el código y en §16. Un test lee la semilla de `db/schema.sql` y falla si aparece una clave sin decidir. Los patrones admiten `*` en cualquier lugar (`s*_puntos`). | `web/lib/parametros.ts` |

**Propiedad que lo sostiene**: ninguna secuencia de eventos con una sola firma (recortes con y sin actor, adiciones, reprogramaciones, asignaciones, liberaciones), desde la reserva intacta, consumida o comprometida y con `reserva_absorbe_reducciones_primero` en 1 o en 0, baja el tope de la reserva más allá de la migaja de su propio redondeo, ni en un paso ni acumulado (test en `web/test/compuerta.test.ts`).

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| La adición rellena primero la reserva hasta su peso base | También cierra el ataque, pero cambia el reparto de toda adición (en el guion, la adición de 500 M daría 105 M a la reserva antes que a los rubros bloqueados) y es una decisión de política, no de control. Con la firma, el recorte deja de ser unilateral y el reparto de ADR 0005 sigue igual. |
| Exigir actor o firma en toda `REDUCCION` | Un recorte que no toca la reserva solo baja topes; no abre cupo ni mueve dinero entre rubros. |
| Tolerancia de un ppm en cualquier baja de la reserva | Permitiría sacar la reserva de a migajas, un recorte chico por vez, sin firma. La excepción se limita a lo que la reserva ganó por su propio redondeo. |
| Ventana de D4 sin límite | Toda entrega recurrente del mismo pedido (agua cada semana) quedaría retenida. Siete días alinea D4 con `fracc_ventana_dias`; una copia corrida más de una semana sigue sin atraparse por D4 (ver Riesgos). |
| D2 sin separadores (lo de 0007) | Junta números distintos y rechaza facturas legítimas. Partir los dígitos de una factura ya cargada lo atrapan D1 (el CUFE de la DIAN se calcula con el número) y D4. |
| Verificar el rol del firmante solo en la server action | Un pedido armado fuera de la app (script, API futura) traía cualquier id en `aprobaciones`. Leer `roles_vigentes` en el turno cuesta una consulta y deja la compuerta como única fuente. |

## Consecuencias

**Positivas**: los cuatro ataques fallan con regla y número y quedan como `RECHAZO` en el libro; «nadie se salta el bloqueo solo» vale también para la reserva; la compuerta ya no depende de la pantalla para saber quién firma.

**Negativas**: el recorte de 400 M del guion consume la reserva y ahora pide la segunda firma de `aprob1` (modal de segunda firma, como la adición grande). Los tests y la escena que firmaban con usuarios sin rol (`u2`) firman con `aprob1`. Con la reserva comprometida completa, un recorte sin firma le deja algunos pesos de más (la migaja del redondeo hacia arriba sale del rubro de mayor peso).

**Riesgos**: D4 no atrapa una copia con más de `dup_ventana_dias` días de diferencia, ni una con precio o cantidad fuera de la tolerancia; D1 (CUFE) y la revisión humana siguen siendo la defensa. El rol `APROBADOR` se lee al evaluar, pero el PIN y la identidad del firmante siguen saliendo de la server action (ADR 0002: en producción, firma desde la sesión propia del aprobador).
