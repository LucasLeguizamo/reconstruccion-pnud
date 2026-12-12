# ADR-0005: Pesos base para que la reserva se recupere, recorte proporcional sin corrimiento y tres salidas del sobregiro

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [PARAMETROS.md](../PARAMETROS.md) §2 y §17 · [SPEC.md](../SPEC.md) §2 · [0002](0002-roles-y-login.md) (segunda firma)

## Contexto

1. **La reserva quedaba en 0 % para siempre.** `reducir()` reescribía los pesos (la reserva absorbe primero y su peso baja a 0) y `adicionar()` sumaba al total con esos mismos pesos. Tras `REDUCCION −400 M` y `ADICION +700 M`, `RES` seguía en 0 %: la contingencia se consumía una vez y no volvía.
2. **El recorte proporcional deja rubros sobregirados aunque otros tengan saldo** (en el escenario, Salud queda sobregirada mientras Agua tiene cientos de millones libres). Había que decidir si eso es un error o la política.
3. **El sobregiro no tenía salida en la app.** SPEC §2 promete tres (mover peso, liberar saldo, aceptarlo con dos firmas); solo existía el estado.

## Decisión

**Pesos vigentes y pesos base.** El tope sigue siendo `total × peso vigente` (la última `REPROGRAMACION`; ninguna consulta SQL cambia). Además, cada `REPROGRAMACION` guarda en `detalle` los **pesos base** (`{"pesos_base": {...}}`): la distribución que decidieron personas.

- Un **recorte** consume reserva: baja el peso vigente de `RES`, no su peso base.
- Una **adición** reparte por pesos base: cada rubro recibe `monto × peso_base`. Si los vigentes ya son los base, no se emite `REPROGRAMACION`. Con adiciones sucesivas los vigentes convergen a los base.
- Una **reprogramación manual** mueve los base por la misma diferencia que los vigentes. Mover Agua → Salud no borra la reserva consumida: sigue esperando la próxima adición. Bajar la reserva es una decisión explícita y exige `aprobaciones_reserva`.
- La `REPROGRAMACION` inicial de la semilla no trae `detalle` y vale como su propia base.

**Recorte proporcional, sin corrimiento automático.** Se mantiene §2 tal cual: reserva primero (solo su disponible), resto proporcional a los pesos vigentes de los demás. No se corre el recorte hacia rubros con saldo: hacerlo es una reprogramación que nadie aprobó, y cambiaría las prioridades de la evaluación de necesidades en silencio. A cambio, el evento `SOBREGIRO` dice cuánto disponible hay en otros rubros, y la cola ofrece moverlo en un clic. El parámetro `reserva_absorbe_reducciones_primero` (ya sembrado, antes ignorado) ahora se respeta: en 0 la reserva entra al reparto como un rubro más.

**Tres salidas, todas en `evaluar()` y en el libro:**

| Salida | Solicitud | Evento | Regla |
|---|---|---|---|
| Mover peso | `REPROGRAMACION` | `REPROGRAMACION` (+ `SOBREGIRO` si se marca, + `DESBLOQUEO`) | Σ = 100 %, mismos rubros; ningún rubro queda o empeora bajo lo comprometido salvo marca explícita; bajar la reserva exige `aprobaciones_reserva`; `pesos_previos` distintos a los vigentes → `CONCURRENCIA` |
| Liberar saldo | `LIBERACION` | `LIBERACION` (+ `DESBLOQUEO`) | solo `asignado − liberado − facturado` (invariante 2 por asignación) |
| Aceptar | `ACEPTAR_SOBREGIRO` | `SOBREGIRO` regla `ACEPTADO`, monto = sobregiro | justificación; `aprobaciones_sobregiro` firmas distintas |

Un sobregiro aceptado sigue `SOBREGIRADO` y bloqueado para asignaciones nuevas, pero sale de la cola mientras no crezca: si la última marca `SOBREGIRO` del rubro es la aceptación y el sobregiro actual ≤ lo aceptado. No hizo falta tocar el `Enum8` de `eventos_libro`.

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Restituir la reserva con prioridad (la adición llena primero `RES` hasta su peso inicial) | §2 dice «se reparte por pesos»; además ataría la reserva a `peso_inicial_RES`, que no cambia en una emergencia viva. |
| Llevar el consumo de reserva como una columna aparte (`tope_RES = total × peso − consumido`) | Cambia la fórmula del tope en 01, 02, 12 y 13. Los pesos base viven en `detalle` y solo los lee la compuerta. |
| Base = última reprogramación manual completa | Al resolver un sobregiro, el coordinador parte de los vigentes (con `RES` en 0) y fijaría la reserva en 0 sin quererlo: el bug volvía por otro camino. |
| Correr el recorte a los rubros con saldo (relleno por disponible) | Evita el sobregiro, pero es una reprogramación sin dueño; la demo y la rúbrica piden ver qué pasa con el rubro que queda por encima y cómo se resuelve. |
| Tipo de evento nuevo `ACEPTACION_SOBREGIRO` | Exige migrar el `Enum8` en bases ya creadas; `SOBREGIRO` con regla `ACEPTADO` y `aprobaciones` dice lo mismo. |

## Consecuencias

**Positivas**: la reserva se recupera sola con cada adición; el sobregiro tiene tres salidas auditables; los recortes siguen siendo predecibles (proporcionales).

**Negativas**: dos conjuntos de pesos que explicar; los base solo están en `detalle` (JSON), no en una columna. El redondeo a ppm hace que un tope difiera unos pesos del ideal (§12).

**Riesgos**: una `REPROGRAMACION` insertada a mano sin `detalle` reinicia la base a sus pesos vigentes. La app nunca lo hace; la semilla inicial es el único caso.
