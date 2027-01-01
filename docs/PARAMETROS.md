# Parámetros

Todos los números del sistema viven aquí. Cada uno es configurable por emergencia; los valores son los **por defecto** de la demo. Si un agente necesita un número que no está acá, lo agrega acá primero.

---

## 1. Rubros y topes iniciales

Distribución por defecto de una emergencia (inspirada en las proporciones típicas de respuesta humanitaria; ajustable por emergencia según evaluación de necesidades).

| Código | Rubro | % del presupuesto | Ítems típicos |
|---|---|---|---|
| `AGUA` | Agua y saneamiento | 20 % | carrotanques, filtros, bolsas de agua, letrinas portátiles |
| `ALB` | Albergue | 25 % | carpas, colchonetas, cobijas, kits de cocina |
| `SAL` | Salud | 20 % | medicamentos, brigadas, kits de primeros auxilios |
| `ALI` | Alimentación | 20 % | mercados, raciones listas |
| `LOG` | Logística y transporte | 10 % | fletes, combustible, bodegaje |
| `RES` | Reserva de contingencia | 5 % | **no asignable** sin aprobación explícita (dos firmas) |

```
tope_rubro = presupuesto_vigente × peso_rubro
disponible_rubro = tope_rubro − comprometido_rubro
```

Los pesos siempre suman 100 %. Cambiar un peso es una **reprogramación** y queda en el libro como un movimiento más.

## 2. Bloqueo y recálculo de topes (el criterio que más pesa)

### Estados del libro por rubro

| Magnitud | Definición |
|---|---|
| `tope` | presupuesto vigente × peso |
| `comprometido` | suma de asignaciones (reservas) aprobadas |
| `causado` | facturas **con constancia de recibido** aceptadas |
| `pagado` | giros ejecutados |
| `disponible` | `tope − comprometido` |

**Invariantes (nunca se rompen; si un movimiento las rompería, se rechaza):**

1. `comprometido ≤ tope` — no se asigna por encima del cupo.
2. `causado ≤ comprometido` — no hay factura sin reserva previa.
3. `pagado ≤ causado` — no hay pago sin factura con recibido.
4. Cada factura cuelga de exactamente una asignación; cada asignación, de un proveedor validado.

### Semáforo del rubro

| Uso (`comprometido / tope`) | Estado | Efecto |
|---|---|---|
| < 80 % | 🟢 `ABIERTO` | asigna normal |
| 80 % – < 95 % | 🟡 `ALERTA` | asigna, aviso al coordinador |
| 95 % – < 100 % | 🟠 `CRITICO` | asigna solo con segunda aprobación |
| ≥ 100 % | 🔴 `BLOQUEADO` | rechaza toda asignación nueva |
| comprometido > tope (tras recorte) | ⛔ `SOBREGIRADO` | bloqueado + exige reprogramación |

### Recálculo cuando entra o sale presupuesto

Evento `ADICION(monto)` o `REDUCCION(monto)` sobre la emergencia:

1. `presupuesto_vigente ± monto`.
2. Para cada rubro: `tope_nuevo = presupuesto_vigente × peso`.
3. **Reducción:** primero se descuenta del `disponible` de la `RES` (reserva absorbe primero: es **consumo** de reserva, baja su peso vigente pero no su peso base), luego se reparte proporcional a los pesos vigentes de los demás rubros. Consumir reserva es decidir sobre la reserva: una reducción que **baja el tope de la `RES`** exige `aprobaciones_reserva` firmas (regla `FIRMAS`, con el tope antes y después), igual que bajarla con una reprogramación ([ADR 0008](adr/0008-reserva-firmas-y-d4-agregado.md)). El peso de la reserva redondea hacia arriba al pasar a ppm: su tope nunca baja por redondeo. Un tope **nunca** baja automáticamente por debajo de lo ya comprometido en una forma que libere compromisos: si `tope_nuevo < comprometido`, el rubro queda `SOBREGIRADO` y aparece en la lista de reprogramación (no se cancela nada solo). El recorte **no** se corre automáticamente a los rubros que todavía tienen saldo: eso cambiaría prioridades sin que nadie lo decida; mover peso es la salida 1 del sobregiro, a cargo del coordinador ([ADR 0005](adr/0005-reserva-y-salidas-del-sobregiro.md)).
4. **Adición:** se reparte por **pesos base** (cada rubro recibe `monto × peso_base`); así la reserva consumida por un recorte se recupera con las adiciones. Un rubro `BLOQUEADO` que recupera disponible se reabre solo y se registra el desbloqueo.
5. Todo recálculo es un movimiento en el libro con quién, cuándo y por qué → la línea de tiempo del cuadre se puede reproducir a cualquier fecha.

**Pesos vigentes y pesos base.** `tope = presupuesto_vigente × peso vigente` (el de la última `REPROGRAMACION`). Los **pesos base** son la distribución que decidieron personas (la inicial de §1 o una reprogramación manual); cada `REPROGRAMACION` los guarda en `detalle` (`{"pesos_base": {...}}`). Recortes y adiciones mueven los vigentes y conservan los base; una reprogramación manual mueve los base por la misma diferencia que los vigentes (lo que no tocó, como la reserva consumida, sigue esperando recuperarse).

### Salidas del sobregiro (SPEC §2)

| Salida | Evento | Regla | Firmas |
|---|---|---|---|
| Mover peso | `REPROGRAMACION` manual | Σ pesos = 100 %; ningún rubro queda (o empeora) con `tope < comprometido` salvo que se marque explícitamente, y entonces queda `SOBREGIRADO` con su evento `SOBREGIRO` | 1; `aprobaciones_reserva` si baja el tope de la reserva |
| Liberar saldo | `LIBERACION` | solo saldo no facturado de una asignación (`asignado − liberado − facturado`) | 1 |
| Aceptar el sobregiro | `SOBREGIRO` con regla `ACEPTADO` | justificación escrita; el rubro sigue `SOBREGIRADO` y bloqueado, pero sale de la cola mientras el sobregiro no crezca | `aprobaciones_sobregiro` |

| Parámetro | Valor |
|---|---|
| `reserva_absorbe_reducciones_primero` | `true` |
| `umbral_alerta` | 0.80 |
| `umbral_critico` | 0.95 |
| `umbral_bloqueo` | 1.00 (uso ≥ este valor = `BLOQUEADO`) |
| `aprobaciones_critico` | 2 |
| `aprobaciones_reserva` | 2 |
| `aprobaciones_sobregiro` | 2 (firmas para aceptar un sobregiro sin moverlo ni liberarlo) |

### Concurrencia de la compuerta

Decisión en [ADR 0031](adr/0031-compuerta-en-varias-instancias.md).

La compuerta escribe desde cualquier instancia: funciones de Vercel, varios `next start` o dos despliegues vivos a la vez. Cada clave tiene un turno en ClickHouse (`compuerta_turnos`): una emergencia, `parametros:<e>`, `pqr:<id>` o `pildora:<id>`.

- **Turno con plazo.** El que lo tiene no escribe el libro si le quedan menos del margen.
- **Defensa en profundidad.** Después de escribir una `ASIGNACION` aceptada, la compuerta relee el rubro. Si quedó por encima del tope, revierte la asignación entera con una `LIBERACION` y un `RECHAZO`, los dos con regla `CONCURRENCIA`. Ninguna regla de gasto cambia.
- **Turno que no llega en la espera máxima.** Queda un `RECHAZO` `TURNO`. El pedido no se evaluó y se puede reenviar.

Son configuración técnica, no filas de `parametros`: el turno se toma antes de poder leer el libro. Viven en `web/lib/turno.ts` (`TURNO`).

| Parámetro | Valor | Uso |
|---|---|---|
| `compuerta_turno_ms` | 30000 | plazo del turno; si la instancia muere, vence solo |
| `compuerta_turno_margen_ms` | 5000 | con menos plazo que esto, la compuerta no escribe (`TurnoVencido`) |
| `compuerta_espera_max_ms` | 45000 | espera máxima por el turno antes del `RECHAZO` `TURNO`; mayor que el plazo, para que un turno abandonado no rechace a nadie |
| `compuerta_reintento_min_ms` / `compuerta_reintento_max_ms` | 25 / 400 | espera entre intentos, exponencial con azar |

## 3. Factura repetida

| Regla | Nivel | Criterio |
|---|---|---|
| D1 — CUFE repetido | 🔴 bloquea | mismo CUFE (código único de la factura electrónica DIAN) ya cargado |
| D2 — Número + NIT | 🔴 bloquea | mismo `nit_proveedor` + `numero_factura` **normalizado**: tramos de letras (en mayúsculas, pegados) y de dígitos (sin ceros a la izquierda); dos tramos de dígitos seguidos quedan separados (`FE-1001` = `FE1001` = `fe 001001`, pero `FE-10-01` ≠ `FE-100-1`) |
| D3 — Archivo idéntico | 🔴 bloquea | mismo SHA-256 del PDF/XML |
| D4 — Casi duplicado | 🔴 retiene el pago (control integrado) · 🟡 alerta (consulta) | mismo NIT, total dentro de ±1 %, fecha dentro de ±7 días, ≥ 80 % de ítems iguales (ítem agregado por factura; cantidad y precio medio dentro de ±1 %) |
| D5 — Fraccionamiento | 🟡 alerta (facturas) · segunda firma (asignaciones) | facturas: ≥ 3 del mismo NIT en 7 días cuya suma supera el umbral de un proceso más exigente y cada una queda justo por debajo. Asignaciones: ver abajo |

En el control integrado, D1–D3 los decide la compuerta **dentro del turno de la cola** contra las facturas **aceptadas** (evento `FACTURA`): dos cargas simultáneas de la misma factura no pasan las dos. Una factura rechazada no cuenta como previa. El rechazo queda en el libro y como alerta `BLOQUEA` sobre la factura intentada, con la factura original enlazada.

**D1 entre emergencias.** El CUFE se busca además en las facturas aceptadas de **todas** las emergencias (cualquier proyecto o entidad): un CUFE ya cobrado en otra emergencia rechaza la factura con regla `D1`, y la alerta enlaza la factura y la emergencia originales. D2 y D3 siguen dentro de la emergencia.

**Número normalizado (D2).** El separador entre dos tramos de dígitos se conserva porque borrarlo junta facturas legítimas (`FE-10-01` y `FE-100-1` darían `FE1001`). El costo: partir los dígitos de una factura ya cargada (`FE-10-01` por `FE-1001`) no lo atrapa D2; lo atrapan D1 (el CUFE de la DIAN se calcula con el número) y D4 (mismo contenido).

**D4 en la compuerta.** Con los mismos parámetros que `db/queries/07`, contra las facturas aceptadas del mismo NIT. Cada factura se **agrega por ítem** (Σ cantidad y precio medio = Σ importe / Σ cantidad): partir 1.000 unidades en dos líneas de 500 da el mismo ítem. Ítem igual = mismo ítem del catálogo con cantidad dentro de ±`dup_tolerancia_cantidad` y precio medio dentro de ±`dup_tolerancia_precio` (ambos relativos al mayor de los dos): $19.999 contra $20.000 es el mismo precio. Similitud = ítems iguales / max(ítems distintos de A, de B) ([ADR 0008](adr/0008-reserva-firmas-y-d4-agregado.md)). La factura casi duplicada **se acepta** (puede ser una segunda entrega legítima) con alerta `D4` nivel `BLOQUEA` que **retiene el pago** hasta que una resolución con dos firmas la marque `RESUELTA` (§4, «Resolver una retención»).

**D5 en asignaciones.** Si lo asignado al mismo NIT en el mismo rubro dentro de `fracc_ventana_dias` más la asignación nueva supera el **máximo por asignación** aplicable (`monto_max_temprano` o `monto_max_tardio` × tope, §5), la asignación exige `aprobaciones_fraccionamiento` firmas (regla `D5`): partir una compra en varias chicas no esquiva el máximo. D5 de facturas sigue como consulta de alerta (`db/queries/16`).

| Parámetro | Valor |
|---|---|
| `dup_tolerancia_total` | 1 % |
| `dup_ventana_dias` | 7 (antes 3: una copia corrida 4 días pasaba; ADR 0008) |
| `dup_similitud_items` | 0.80 |
| `dup_tolerancia_cantidad` | 1 % (cantidad agregada de un ítem que todavía cuenta como igual) |
| `dup_tolerancia_precio` | 1 % (precio medio de un ítem que todavía cuenta como igual) |
| `fracc_ventana_dias` | 7 |
| `fracc_min_facturas` | 3 |
| `fracc_umbral_cop` | 20.000.000 (≈ USD 5.000, tope de micro-compra del PNUD; valor de demo, pendiente de calibrar) |
| `fracc_banda_debajo` | 0.30 («justo por debajo» = cada factura en [umbral × 0,70, umbral)) |
| `aprobaciones_fraccionamiento` | 2 (firmas para una asignación que, sumada a las del mismo NIT y rubro en la ventana, supera el máximo por asignación) |

## 4. Sobreprecio

Se compara el **precio unitario** de cada ítem (normalizado a unidad y catálogo) contra una referencia. La política objetivo aplica las condiciones de evidencia de [CONTROL_PRECIOS.md](CONTROL_PRECIOS.md) y §13 antes de usar estos umbrales. Son valores de demo, pendientes de calibración; no límites legales ni prueba de corrupción.

**Referencia, en orden de preferencia entre cohortes elegibles:**
1. Mediana del mismo ítem en esta emergencia (si hay `n ≥ n_min_mediana_local` observaciones comparables y se cumplen diversidad, vigencia y calidad de §13). Excluir solicitud evaluada y observaciones del mismo proveedor o grupo conocido.
2. Precio de referencia de SECOP I/II (vía Croma `secop/contracts-search`) para el ítem (últimos 12 meses, ajustado a la región si hay datos).
3. Precio techo cargado manualmente en el catálogo, con responsable, soporte, alcance y vigencia. Es un límite de política, no una observación de mercado. Si no hay referencia elegible: `SIN_REFERENCIA`, revisión humana.

**Reglas:**

| Nivel | Criterio |
|---|---|
| 🟡 alerta | precio > referencia × 1.20 **o** z-robusto > 2 |
| 🔴 retiene para revisión | precio > referencia × 1.50 **o** z-robusto > 3.5; solo con evidencia elegible. En control integrado retiene aprobación/pago hasta resolución autorizada; en observación externa emite alerta |

Política objetivo: `z_robusto = (precio − referencia_ajustada) / (precio_mad_escala × MAD_ajustado)`, donde `referencia_ajustada = mediana × factor_emergencia_aprobado` y `MAD_ajustado = MAD × factor_emergencia_aprobado`. Con MAD nulo no hay z; un techo se evalúa por su propia política sin z. La consulta SQL de demo aún requiere alineación con esta definición.

| Parámetro | Valor |
|---|---|
| `sobreprecio_alerta` | 1.20 |
| `sobreprecio_bloqueo` | 1.50 |
| `z_alerta` | 2.0 |
| `z_bloqueo` | 3.5 |
| `n_min_mediana_local` | 5 |
| `ventana_referencia_meses` | 12 |
| `prima_emergencia` | 1.10 (factor máximo de demo; solo con justificación aprobada y sin costos ya incluidos; por defecto efectivo = 1.00) |

**En la compuerta (control integrado)** la retención del pago usa el **precio techo vigente** del catálogo (referencia 3): `precio / techo > sobreprecio_bloqueo` → `PAGO` rechazado con regla `SOBREPRECIO`; `> sobreprecio_alerta` → se paga con alerta. Sin prima ni z: un techo se evalúa por su propia regla (CONTROL_PRECIOS). La factura se acepta igual (con alerta `SOBREPRECIO` del nivel que corresponda); lo que se retiene es el giro. La mediana local y SECOP alertan por `db/queries/08` hasta cumplir las condiciones de §13 ([ADR 0006](adr/0006-ciclo-de-pago-en-la-compuerta.md)).

**Referencia de mercado en la compuerta (referencia 2).** Al cargar la factura, cada línea se compara además con la mediana de `precios_referencia` del ítem (Tienda Virtual del Estado y acuerdos marco de Colombia Compra) en los últimos `ventana_referencia_meses`, si hay al menos `n_min_mediana_local` observaciones. `precio / mediana > sobreprecio_alerta` → alerta `SOBREPRECIO_MERCADO` (nivel `ALERTA`, con la mediana, n y la fuente); por encima de `sobreprecio_bloqueo` el texto pide revisión. **Nunca retiene el pago**: sin las condiciones de §13 una cohorte de mercado no decide el giro; el techo del catálogo sí.

**Ítem y fecha de la factura ([ADR 0007](adr/0007-ataques-a-la-compuerta.md)):**

| Caso | Efecto | Regla |
|---|---|---|
| Ítem que no está en el catálogo activo | se rechaza la factura | `CATALOGO` |
| Ítem del catálogo sin precio techo vigente | se acepta con alerta `BLOQUEA` que **retiene el pago** hasta revisión humana | `SIN_REFERENCIA` |
| Fecha de emisión anterior a la declaratoria, futura o inválida | se rechaza la factura | `FECHA` |

**Resolver una retención.** Un pago retenido por `SOBREPRECIO`, `SIN_REFERENCIA`, `D4` o cualquier alerta `BLOQUEA` de la factura se libera **solo** si la alerta está `RESUELTA`. La resolución (`RESOLVER_ALERTA`) es una versión nueva de la alerta (append-only) con estado `RESUELTA` (libera) o `DESCARTADA` (se cierra sin liberar: la factura no se paga), justificación escrita y `aprobaciones_resolver_alerta` firmas distintas; el aprobador tiene rol `APROBADOR` vigente (lo verifica la compuerta contra `roles_vigentes`) y es distinto de quien solicita. **Quien cargó la factura no la solicita ni la firma** (`R1`). Queda en el libro como evento `RESOLUCION`. Si al pagar la retención se calcula pero la alerta no existe (el techo cambió después de cargar la factura), el rechazo la crea para que se pueda resolver.

**Proveedor al pagar.** El `PAGO` relee el estado del proveedor: si hoy no está `VALIDADO` ni `VALIDADO_CON_ALERTA` (p. ej. pasó a `NO_VALIDADO` por S8 después de la asignación), el pago se retiene con regla `PROVEEDOR`.

| Parámetro | Valor |
|---|---|
| `aprobaciones_resolver_alerta` | 2 (firmas para resolver una alerta que retiene un pago) |

Toda alerta muestra **el número**: "Carpa 4 personas a $1.850.000; mediana $980.000 (+89 %)". El jurado tiene que entender la alerta sin explicación.

**Respaldo en datos ([HISTORICO.md](HISTORICO.md) §7).** En 1.019 compras pre-crisis de la Tienda Virtual del Estado con cohorte homogénea (mismo ítem y misma descripción, n ≥ 5), la razón precio / mediana tiene p90 = 1,17, p95 = 1,27 y p99 = 1,77: `sobreprecio_alerta` 1,20 alerta al 7,5 % y `sobreprecio_bloqueo` 1,50 al 2,6 %. Con la cohorte por ítem sin separar presentaciones la misma regla alertaría al 38,7 %: los umbrales valen solo con cohortes equivalentes (CONTROL_PRECIOS). La prima de 1,10 queda dentro de lo observado: 18 productos comprados antes y después del sismo subieron una mediana de +13,5 % (p25 +3,7 %, p75 +17,4 %), inflación incluida.

## 5. Proveedor atípico

Score de riesgo 0–100 = suma de señales. Se calcula al **validar** el proveedor (antes de asignar), no al pagar.

| Señal | Puntos | Fuente |
|---|---|---|
| S1 — Empresa creada < 90 días antes de la emergencia | 30 | RUES (fecha de matrícula) |
| S2 — Actividad económica (CIIU) no relacionada con el rubro | 20 | RUES / RUT |
| S3 — Sin contratos públicos previos | 15 | SECOP II |
| S4 — Monto pedido > 5× su mayor contrato histórico | 15 | SECOP II |
| S5 — Comparte dirección, teléfono, email o representante legal con otro proveedor de la emergencia | 25 | registro propio + `secop/profile` + `related_parties` de RUES |
| S6 — Concentración: tendría > 30 % del rubro | 10 | libro |
| S7 — Matrícula mercantil no renovada / cancelada | 40 | RUES |
| S8 — Sanciones SECOP, responsable fiscal o antecedentes disciplinarios | 100 | Croma: `secop/profile`, `contraloria/fiscal-records`, `procuraduria/disciplinary-records` |
| S9 — Capacidad: lo asignado al proveedor en la emergencia, con la asignación nueva, > 10× su patrimonio (ALERTA) o > 50× (ALTA) | 20 / 40 | RUES vía Croma (`croma_cache`, estados financieros) + libro |
| S10 — Historial: su peor contrato en SECOP tiene nivel de auditoría ≥ `gate_historial_nivel_min` (ALTO), o algún contrato tiene una regla de `gate_historial_reglas_firma` (A32) | 0 (solo segunda firma) | `v_score_contrato` (auditoría del histórico, §21) |

| Score | Decisión |
|---|---|
| 0 – 29 | ✅ `VALIDADO` |
| 30 – 59 | 🟡 `VALIDADO_CON_ALERTA` (asignaciones requieren segunda aprobación) |
| ≥ 60 | 🔴 `NO_VALIDADO` (no se le puede asignar) |

**Cómo se evalúa hoy al validar** (`web/lib/croma/senales.ts`, acción «validar proveedor» en `/proveedores`):

- S1: días entre la fecha de matrícula de RUES y la declaratoria; dispara si `< s1_dias` (también si la matrícula es posterior a la declaratoria).
- S7: dispara si la matrícula no está `ACTIVA`, tiene fecha de cancelación, o su `last_renewed_year` es menor que el año exigible. Año exigible: la renovación vence el **31 de marzo** (Código de Comercio art. 33; fecha legal, no un parámetro): hasta esa fecha basta la renovación del año anterior. Un NIT sin matrícula en RUES también dispara S7.
- S3 y S8: de `secop/profile` (contratos firmados; multas y sanciones SECOP). Contraloría y Procuraduría no se consultan todavía.
- S2, S4, S5, S6 quedan «no evaluada» al validar (0 puntos y el motivo en la señal): S4 y S6 dependen de la asignación; S2 necesita la tabla CIIU → rubro; S5 sale de `09_s5_vinculos`.

**S9 capacidad, al asignar** (`capacidad()` en `web/lib/compuerta.ts`; decisión en [ADR 0014](adr/0014-capacidad-en-la-compuerta.md); base legal en NORMATIVA §7.6 X4):

- Razón = (Σ asignado − liberado al mismo NIT en la emergencia + monto de la asignación nueva) / patrimonio (`equity`) del último estado financiero de RUES, el del mayor año. Ese año es el de **renovación** y reporta el año fiscal anterior: el detalle dice los dos.
- Umbrales y puntos: **los mismos de A17/A27** de §21, sin duplicar números. Razón > `aud_capacidad_multiplo` (10) → ALERTA con `aud_puntos_A17` (20); > `aud_capacidad_multiplo_grave` (50) → ALTA con `aud_puntos_A27` (40). Calibrados con los 15 mayores contratistas de la crisis (AUDITORIA_CRISIS.md); el caso de referencia es la Fundación Prosperidad y Futuro del Pacífico: $10.100 M con $89 M de patrimonio, 113×. Cambiarlos en una emergencia mueve la compuerta y no la auditoría, que lee `emergencia_id = 'auditoria'`; aflojan si suben y bajan los puntos (§16, ya listados).
- Efecto: si dispara, la asignación exige `aprobaciones_proveedor_alerta` (2) firmas distintas, como un proveedor `VALIDADO_CON_ALERTA`; sin ellas se rechaza con regla `S9` (RECHAZO en el libro y alerta `S9`). **Nunca rechaza por sí sola ni cambia el estado guardado del proveedor**: NORMATIVA §7.6 propone ALERTA y segunda firma, y §7.8 reserva el bloqueo a lo que la ley prohíbe. Los puntos se registran como severidad de la señal; no se suman al score de validación.
- Sin patrimonio en `croma_cache` (o patrimonio ≤ 0) no dispara: queda «sin dato» con 0 puntos. La compuerta no llama a Croma al asignar; validar el proveedor trae RUES.
- Toda evaluación de S9 (también las que no disparan y las rechazadas por falta de firma) queda en `proveedor_senales` con `evaluacion_id` = id del pedido. `13_integridad_libro` (I5) exige las firmas a toda `ASIGNACION` con S9 disparada y no cuenta S9 como evaluación del proveedor.

**S10 historial, al asignar** (`historialSecop()` en `web/lib/compuerta.ts`; decisión en [ADR 0026](adr/0026-historial-secop-en-la-compuerta.md)):

- Lee los contratos del proveedor en `v_score_contrato` (última corrida de la auditoría, §21) y toma el de mayor score. Cruce por NIT tal cual, sin dígito de verificación o con él, y por el hash `PN-` que la ingesta guarda para la persona natural (SHA-256 del documento, 16 hex, igual que `db/ingesta_secop.sh`). La cédula usada como NIT (persona natural efectiva, §18 y ADR 0024) cruza por el documento. Ningún texto de S10 lleva NIT, cédula ni nombre: solo el contrato, el nivel, el score y las reglas que suman.
- Dispara si algún contrato tiene nivel ≥ `gate_historial_nivel_min` **o** tiene una regla de `gate_historial_reglas_firma` (semilla `A32`), sin importar su nivel ([ADR 0033](adr/0033-a32-pide-segunda-firma-en-s10.md)). A32 suma 20 puntos (`MEDIO`) y con el umbral en `ALTO` una persona natural con un contrato de la crisis de $2.711 M pasaba con una firma; ahora el motivo dice «1 contrato(s) con A32 (CO1.PCCNTR.10065113, valor $2.711.270.601), regla que pide segunda firma sin importar el nivel (gate_historial_reglas_firma)»: contrato, regla y valor, nunca la cédula ni el nombre. Si dispara por nivel, cita el peor contrato; si solo por regla, el de mayor score con la regla. Los cortes de cada nivel en puntos son los de la auditoría (`aud_nivel_*_min`, §21), sin duplicar números; el texto dice el del umbral: «historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27); 1 de 1 contrato(s) del proveedor en SECOP con nivel ≥ ALTO (score ≥ 40)».
- Efecto: el mismo de S9. La asignación exige `aprobaciones_proveedor_alerta` (2) firmas distintas de un `APROBADOR` vigente; sin ellas se rechaza con regla `S10` (`RECHAZO` en el libro con el contrato, el nivel, el score y las reglas en el motivo, y alerta `S10` con el score y el corte). Es una razón para revisar, no una prueba: **nunca rechaza por sí sola ni cambia el estado del proveedor**, y sus 0 puntos no se suman al score de validación.
- Sin contratos en SECOP, o sin ninguno en MEDIO o más ni con una regla de la lista, no dispara (A22 ya mira el poco historial en la auditoría). Toda evaluación queda en `proveedor_senales` (`codigo = 'S10'`, `fuente = 'SECOP'`) con `evaluacion_id` = id del pedido. `13_integridad_libro` (I5) exige las firmas a toda `ASIGNACION` con S10 disparada. `db/queries/45_gate_historial.sql` cuenta cuántos contratistas de la crisis la dispararían hoy: en la corrida `ciclo-1797170960702-dd67-aud`, 19 de 897 (10 por nivel `ALTO` o más y 9 personas naturales solo por A32; antes de ADR 0033 eran 10).

| Parámetro | Valor |
|---|---|
| `gate_historial_nivel_min` | `ALTO` (nivel de auditoría desde el que S10 pide segunda firma: `MEDIO`, `ALTO` o `CRITICO`; otro valor hace fallar la compuerta, no se adivina) |
| `gate_historial_reglas_firma` | `A32` (reglas de auditoría de §21 que piden la segunda firma de S10 sin importar el nivel del contrato; códigos separados por coma; vacío = ninguna. Un código que no tenga la forma `A<n>` hace fallar la compuerta) |

Son claves de texto: no se editan desde `/parametros` (§16, «Claves de texto»). Bajar `gate_historial_nivel_min` a `MEDIO` o sumar una regla a `gate_historial_reglas_firma` endurece el control; subir el nivel a `CRITICO` o quitar una regla de la lista lo afloja y entra con una versión nueva revisada en el mismo PR que este documento.

**Al asignar** (la compuerta, `senalesAsignacion`), S2, S4 y S6 se suman al score con que se validó el proveedor:

- S2: la división CIIU del proveedor (2 dígitos) no está entre las afines al rubro en `ciiu_rubro`. Solo se evalúa en rubros que tienen esa tabla.
- S4: monto de la asignación > `s4_multiplo` × su mayor contrato previo (`proveedor_historial.mayor_previo`, SECOP I/II). Sin historial no se evalúa (eso ya lo cubre S3).
- S6: (lo asignado al NIT en el rubro + esta asignación) / tope del rubro > `s6_concentracion`.

Con señales, score de validación + puntos ≥ `score_alerta_min` → la asignación exige `aprobaciones_proveedor_alerta` firmas; ≥ `score_no_validado_min` → se rechaza con regla `PROVEEDOR`. Cada señal disparada queda como alerta `S2`, `S4` o `S6` sobre el proveedor.

### Inscripción tardía

La inscripción sigue abierta toda la emergencia; quien se inscribe tarde queda con un monto máximo menor por asignación.

| Parámetro | Valor |
|---|---|
| `s1_dias` / `s1_puntos` | 90 / 30 |
| `s2_puntos`, `s3_puntos`, `s4_puntos`, `s5_puntos`, `s6_puntos`, `s7_puntos`, `s8_puntos` | 20, 15, 15, 25, 10, 40, 100 |
| `s4_multiplo` | 5 (monto pedido > 5× su mayor contrato) |
| `s6_concentracion` | 0.30 |
| `score_alerta_min` / `score_no_validado_min` | 30 / 60 (el score se topa en 100) |
| `aprobaciones_proveedor_alerta` | 2 (firmas para asignar a un proveedor `VALIDADO_CON_ALERTA`) |
| `dias_inscripcion_temprana` | 30 (desde la declaratoria) |
| `monto_max_temprano` | 10 % del tope del rubro por asignación |
| `monto_max_tardio` | 3 % del tope del rubro por asignación |

## 6. Constancia de recibido

- Una factura sin constancia queda `PENDIENTE_SOPORTE`: **no cuenta como causado y no se puede pagar.**
- Constancia mínima: quién recibió, cuándo, dónde, cantidades recibidas, foto o firma.
- Si `cantidad_recibida < cantidad_facturada` → se causa solo lo recibido y se alerta la diferencia.
- En la compuerta: quién = el usuario de la sesión (`RECEPTOR`), cuándo = el instante del registro; dónde, cantidades por línea y foto o firma son obligatorios (si falta alguno, `RECHAZO` regla `CONSTANCIA`). Se causa `Σ min(recibida, facturada) × precio`; la diferencia sale como alerta `CANTIDAD`. Demo: **una constancia por factura** (un faltante no se completa con una segunda entrega).

| Parámetro | Valor |
|---|---|
| `tolerancia_cantidad` | 0 % (estricto en la demo) |
| `dias_max_sin_soporte` | 15 (luego alerta) |

## 7. Datos de la demo

| Parámetro | Valor |
|---|---|
| Emergencia | "Sismo del 10 de agosto — bolsa de demo" (datos sintéticos, municipios de la zona afectada) |
| Presupuesto inicial | $2.000.000.000 COP |
| Proveedores semilla | 12 (8 sanos, 4 con señales de riesgo distintas) |
| Facturas semilla | ~60, con 3 duplicados plantados, 4 sobreprecios, 1 fraccionamiento |
| Evento de recorte en vivo | `REDUCCION` de $400.000.000 → al menos un rubro queda `SOBREGIRADO` |
| Evento de adición en vivo | `ADICION` de $300.000.000 → un rubro `BLOQUEADO` se reabre |

## 8. Actores y total vigente

`total_vigente = Σ compromisos verificados`. Cada compromiso entra como `ADICION`; cada retiro, como `REDUCCION`.

**En la compuerta** ([ADR 0007](adr/0007-ataques-a-la-compuerta.md)): una `ADICION` trae `actor_id` y se rechaza con regla `ACTOR` si el actor no existe, no está `VERIFICADO`, o si lo ya aportado por él (Σ `ADICION` − Σ `REDUCCION` con su `actor_id` en el libro) más esta adición supera su `compromiso_monto`. Una adición mayor que `adicion_monto_segunda_firma` exige además `aprobaciones_adicion` firmas (segunda firma de un `APROBADOR`). Nadie reabre solo un rubro bloqueado inventando presupuesto.

| Parámetro | Valor |
|---|---|
| `adicion_monto_segunda_firma` | 200.000.000 (10 % del presupuesto inicial de la demo; por encima, segunda firma) |
| `aprobaciones_adicion` | 2 (firmas para una adición sobre `adicion_monto_segunda_firma`) |

| Tipo | Registro | Soporte exigido para sumar al total |
|---|---|---|
| `PUBLICO` | obligatorio | CDP, acto administrativo o convenio |
| `PRIVADO` | voluntario | carta de compromiso firmada + certificado bancario |
| `ONG` / `COOPERANTE` | voluntario | convenio o carta del donante |

Sin soporte el compromiso queda `ANUNCIADO`: se muestra, pero no suma al total vigente ni abre cupo.

## 9. Gasto duplicado entre actores (D6, deseable)

| Regla | Nivel | Criterio |
|---|---|---|
| D6 — Misma necesidad, dos actores | 🟡 alerta | mismo `municipio_dane` + `rubro` + `item_catalogo` asignado por actores distintos dentro de la ventana, y Σ cantidad > necesidad registrada × tolerancia |

| Parámetro | Valor |
|---|---|
| `d6_ventana_dias` | 15 |
| `d6_tolerancia_necesidad` | 1.10 |

## 10. Extracción con IA

| Parámetro | Valor |
|---|---|
| `ia_confianza_min_campo` | 0.90 (por debajo, el campo va a revisión humana) |
| `ia_campos_nunca_inferidos` | CUFE, NIT, total (se leen literales y se validan contra DIAN y RUES vía Croma) |

## 11. Croma (datos públicos)

| Parámetro | Valor |
|---|---|
| `croma_cache_ttl_horas` | 24 (la demo nunca gasta créditos dos veces por la misma consulta) |
| `croma_creditos_tope_demo` | 1.000 (alerta interna si se supera; la cuenta tiene 1.500 créditos/mes: plan gratuito, no el Hobby de 20.000) |
| `croma_per_page` | 100 |
| `croma_monto_controles_completos` | 5 % del tope del rubro (por encima se consultan Contraloría y Procuraduría: +20 créditos; **pendiente**, hoy no se consulta) |

Uso de `croma_cache_ttl_horas` y `croma_creditos_tope_demo` al validar un proveedor: primero `croma_cache` (respuesta 200 con `ts` dentro del TTL → 0 créditos); si no, se suman los créditos gastados por la cuenta en uso (`db/queries/15_croma_creditos.sql`; la cuenta es la huella SHA-256 de `CROMA_API_KEY`, así que cambiar de clave arranca el conteo de esa cuenta en cero y varias instancias con claves distintas no comparten tope) más el costo de la consulta y, si pasa el tope, **no se llama** y el motivo lo dice. Todo intento (caché, red, error, tope) queda en `croma_llamadas`.

## 12. Convenciones del esquema (`db/schema.sql`)

Las claves implementadas viven en la tabla `parametros` (append-only, versionada); las nuevas de §13 y §15 están pendientes de migración y no se asumen activas. Para las implementadas, `db/schema.sql` siembra los valores por defecto como versión 1 con `emergencia_id = '*'`. Cambiar un valor = insertar una fila con `version` mayor; una fila con `emergencia_id` propio gana sobre la global.

| Convención | Valor |
|---|---|
| `peso_inicial_<RUBRO>` | los porcentajes de §1 como razón (`peso_inicial_ALB = 0.25`) |
| `rubro_reserva` | `RES` (texto) |
| Escala de pesos en el libro | partes por millón: `1.000.000 = 100 %`; Σ pesos de toda `REPROGRAMACION` = 1.000.000 (lo exige un `CONSTRAINT`) |
| Rubro del evento de emergencia completa | `GLOBAL` (`ADICION`/`REDUCCION`) |
| Tope en COP | `floor(total_vigente × peso_ppm / 1.000.000)`; la suma de topes puede diferir del total en unos pocos pesos por redondeo |
| Rubro con tope 0 | uso = 100 % (`BLOQUEADO`); no es una división por cero |
| MAD = 0 | no hay z-robusto; se decide solo por razón contra la referencia |


## 13. Política objetivo de supervisión de precios e ingesta (pendiente de implementar)

Valores iniciales propuestos para ensayo, sin calibración con casos reales. La confianza del modelo es una señal auxiliar, no una probabilidad certificada ni habilitación de bloqueo. Las condiciones documentales y la calidad de la cohorte son obligatorias.

| Parámetro | Valor propuesto | Uso |
|---|---|---|
| `ingesta_intervalo_horas` | 24 | consulta programada; no implica frescura de la fuente |
| `ingesta_solape_dias` | 7 | releer para capturar cambios; además conciliación histórica periódica |
| `ingesta_conciliacion_dias` | 30 | barrido del alcance completo configurado, para cambios fuera del solape |
| `referencia_min_proveedores` | 3 | proveedores/grupos independientes conocidos por cohorte de mercado |
| `referencia_min_entidades` | 2 | diversidad de compradores en cohorte externa |
| `referencia_max_participacion_proveedor` | 0.40 | máximo de observaciones por proveedor/grupo; si se supera, degradar evidencia |
| `referencia_antiguedad_max_dias` | 90 | elegibilidad automática; ampliar requiere soporte y revisión |
| `referencia_min_observaciones_externas` | 5 | líneas comparables, no cabeceras ni duplicados |
| `precio_min_materialidad_cop` | 1000000 | prioridad alta por exposición estimada; nunca suprime la alerta por razón |
| `precio_aprobadores_excepcion` | 2 | responsables distintos; solicitante no aprueba su excepción |
| `precio_revision_objetivo_horas` | 4 | objetivo operativo demo; al vencer escala, nunca libera automáticamente |
| `precio_muestreo_aprobados` | 0.10 | muestra aleatoria auditada para medir falsos negativos |
| `precio_prima_base` | 1.00 | factor efectivo sin justificación adicional |
| `precio_mad_escala` | 1.4826 | escala del z robusto definido en §4 |

La ventana histórica de §4 sirve para buscar candidatos. La antigüedad máxima de esta sección limita su uso automático sin ajuste documentado. Una sola cohorte externa puede bastar si cumple todos los mínimos; si local y externa discrepan sobre el nivel de decisión, se requiere revisión. Un techo aprobado vigente puede retener por política aunque falte cohorte de mercado, identificándolo como tal.


## 14. Agentes de control sobre contratos observados

Corren sobre el índice de contratos de urgencia manifiesta de SECOP II (`contratos_observados`, observación externa de SPEC §1.2). **Solo alertan**: nunca bloquean ni crean eventos en el libro. Diseño en [AGENTES_CONTROL.md](AGENTES_CONTROL.md). `oc_concentracion` y `oc_monto_multiplo` están calibrados con el histórico pre-crisis ([ADR 0009](adr/0009-umbrales-de-observacion-calibrados-con-el-historico.md), [HISTORICO.md](HISTORICO.md) §7, `db/queries/20_calibracion_umbrales.sql`); los demás se contrastaron con el mismo histórico y se mantienen.

| Regla | Criterio |
|---|---|
| C1 — Fraccionamiento | misma entidad + proveedor, ≥ `oc_fracc_min_contratos` contratos firmados en `oc_fracc_ventana_dias` |
| C2 — Concentración | un proveedor > `oc_concentracion` del valor de urgencia de una entidad en un año, si esta firmó ≥ `oc_concentracion_min_contratos` |
| C3 — Posible duplicado | misma entidad + proveedor, valor dentro de ± `dup_tolerancia_total` (§3), ≤ `oc_dup_ventana_dias` entre firmas y `ngramDistance` del objeto ≤ `oc_dup_distancia_objeto` |
| C4 — Monto atípico | valor **total** > `oc_monto_multiplo` × mediana del mismo código UNSPSC, con ≥ `oc_monto_min_n` contratos. No es precio unitario |
| C5 — Ejecución sobre lo contratado | facturado o pagado > valor del contrato (invariantes 2–3 vistas desde fuera); sin umbral |

| Parámetro | Valor |
|---|---|
| `oc_fracc_ventana_dias` | 7 |
| `oc_fracc_min_contratos` | 3 (pre-crisis: 0,69 % de los contratos completan 3 en 7 días; se mantiene) |
| `oc_concentracion` | 0.70 (antes 0.30: el primer proveedor pasa del 30 % en el 76,6 % de las entidades-año pre-crisis; 0.70 ≈ p85, alerta al 15 %) |
| `oc_concentracion_min_contratos` | 5 |
| `oc_dup_ventana_dias` | 30 |
| `oc_dup_distancia_objeto` | 0.15 |
| `oc_monto_multiplo` | 15 (antes 5: alertaba al 12,9 % de los contratos pre-crisis; 15 ≈ p95 de valor / mediana UNSPSC (16,5), alerta al 5,4 %) |
| `oc_monto_min_n` | 10 |
| `oc_monto_severidad_alta` | 100 (= p99 del histórico pre-crisis, 100,2) |

**Severidad de C4.** Una alerta C4 es de severidad *alta* cuando su valor es ≥ `oc_monto_severidad_alta` veces la mediana de su categoría; las demás son *normal*. `/observacion` muestra por defecto solo las altas y el total de C4 aparte (con un clic se ven todas). No cambia qué se alerta, solo qué se muestra primero.

El rubro sugerido de cada contrato sale del segmento UNSPSC (tabla `unspsc_rubro`, p. ej. 50 → ALI, 42/51/85 → SAL, 78/15 → LOG); lo que no mapea queda `OTRO`.

## 15. Jev: piloto de evaluación semántica (arnés implementado; app pendiente)

Decisión y diseño en [JEV.md](JEV.md). Configuración inicial propuesta para pruebas; no son límites legales ni resultados de calibración. No reutilizar `ia_confianza_min_campo` como umbral de Jev. Los parámetros de activación sin valor impiden automatización; no se sustituyen por valores implícitos.

| Parámetro | Valor propuesto | Uso |
|---|---|---|
| `jev_habilitado` | `false` | activar explícitamente tras configurar modelo, persistencia y credencial |
| `jev_modo` | `OBSERVACION` | recomendaciones sin efectos en decisiones operativas |
| `jev_automatizacion_habilitada` | `false` | permanece desactivada durante el piloto |
| `jev_timeout_ms` | 10000 | plazo por intento, cancelable |
| `jev_intentos_max` | 2 | intentos totales por evaluación, incluida la primera llamada |
| `jev_backoff_base_ms` | 1000 | backoff exponencial con jitter; respetar Retry-After sin exceder plazo total |
| `jev_plazo_total_ms` | 30000 | límite total de intentos y esperas; después revisión |
| `jev_concurrencia_max` | 2 | llamadas simultáneas en el único proceso del MVP |
| `jev_estado_max_bytes` | 32000 | tamaño UTF-8 máximo del estado; exceso a revisión sin truncar silenciosamente |
| `jev_presupuesto_tokens_entrada_dia` | 100000 | límite local propuesto; reservar capacidad antes de despachar y conciliar usage |
| `jev_cache_ttl_horas` | 24 | vigencia máxima, siempre sujeta a versiones/hash y vigencia de los soportes |
| `jev_prob_suma_tolerancia` | 0.01 | tolerancia al validar suma de probabilidades cercana a uno |
| `jev_prob_coincide_min` | sin fijar | calibrar por atributo/categoría para proponer equivalencia automática |
| `jev_prob_difiere_min` | sin fijar | calibrar por atributo/categoría para descartar pares automáticamente |
| `jev_confianza_min` | sin fijar | si se utiliza, calibrar separadamente de probabilidad; no equivale a exactitud |
| `jev_meta_error_aceptar_no_comparable_max` | sin fijar | meta obligatoria antes de automatizar, medida en corpus independiente |
| `jev_meta_error_descartar_comparable_max` | sin fijar | medir pérdida de cobertura y comparables válidos |
| `jev_meta_cobertura_min` | sin fijar | cobertura objetivo con las restricciones de error anteriores |
| `jev_evaluacion_muestra_min` | sin fijar | acordar suficiencia de evaluación y distribución por categoría/región |

`TYPESAFE_MODEL` es configuración de despliegue fijada a un modelo disponible y registrada por evaluación. `TYPESAFE_API_KEY` (o su alias `JEV_KEY`) es un secreto del proceso; `SUBQ_API_KEY` (o `SUBQ_KEY`) y `SUBQ_MODEL` hacen lo mismo para SubQ Snap ([ADR 0020](adr/0020-system-one-dos-proveedores.md)). Los topes de esta tabla son de TypeSafe: SubQ no tiene costo hoy y tiene sus propios límites por minuto; nunca una fila de `parametros`. Sin modelo, key o umbrales de activación válidos no hay automatización. Si no puede estimarse el consumo antes de una llamada, no despachar en lugar de saltar el presupuesto; tokens en vuelo cuentan para el límite. El costo monetario se estima con tarifa y fecha verificadas al integrar, sin asumir precios permanentes.

## 16. Cambios de parámetros en vivo: reglas de validación

Decisión en [ADR 0001](adr/0001-parametrizacion.md). La pantalla `/parametros` solo crea **overrides de una emergencia**; el global `'*'` cambia únicamente por semilla o migración revisada (y este documento se actualiza en el mismo PR). Solo el rol `SUPERVISOR` (§17). Lectura siempre por `parametros_vigentes(emergencia_id, a_fecha)`.

**Qué se puede cambiar**: toda clave sembrada salvo `peso_inicial_*` y `rubro_reserva`. Los pesos de rubro se cambian con un evento `REPROGRAMACION` en el libro (§1), no aquí. Las claves pendientes de §13 y §15 no existen en `parametros` y no se pueden crear desde la pantalla.

**Cada cambio**:

1. Es una fila nueva en `parametros` con `emergencia_id` de la emergencia, `version` = mayor versión existente de esa clave (en esa emergencia o en el global `'*'`) + 1, para que la versión nunca retroceda respecto al global que reemplaza, `usuario` de la sesión y `motivo` obligatorio (no vacío). Nunca `UPDATE`/`DELETE`.
2. `vigente_desde` = instante del servidor al registrar. **No retroactivo**: no se acepta una fecha pasada. Varias claves enviadas juntas comparten `vigente_desde` y se validan juntas (todas o ninguna).
3. Se valida contra la unidad sembrada de la clave y contra el orden entre claves, usando los valores vigentes de la emergencia combinados con los nuevos.
4. Si falla, no se inserta nada y se registra una alerta regla `P1` (nivel `BLOQUEA`) con la clave, el valor pedido y la regla que no cumplió.

Efecto: las alertas ya emitidas conservan su `umbral`; el semáforo actual se recalcula al leer; el cuadre a una fecha usa los umbrales vigentes a esa fecha.

### Tipo y rango por unidad

| Unidad sembrada | Tipo y rango aceptado | Claves |
|---|---|---|
| `ratio` (fracción) | decimal en [0, 1] | umbrales del semáforo, tolerancias, similitudes, concentraciones, montos máximos como fracción del tope, confianza |
| `ratio` (factor ≥ 1) | decimal ≥ 1 | `sobreprecio_alerta`, `sobreprecio_bloqueo`, `prima_emergencia`, `d6_tolerancia_necesidad` (multiplicadores sobre una referencia; la semilla los rotula `ratio` y la validación los reconoce por clave, `web/lib/parametros.ts`; la pantalla los muestra como `factor`) |
| `COP` | entero ≥ 0 | `fracc_umbral_cop`, `adicion_monto_segunda_firma` |
| `bool` | 0 o 1 | `reserva_absorbe_reducciones_primero` |
| `puntos` | entero en [0, 100] | `s*_puntos`, `score_alerta_min`, `score_no_validado_min` |
| `firmas` | entero ≥ 2 (una segunda firma exige al menos dos personas) | `aprobaciones_*` |
| `dias`, `meses`, `horas` | entero ≥ 1 | ventanas y plazos |
| `facturas`, `contratos`, `obs`, `registros`, `creditos` | entero ≥ 1 | mínimos de conteo, paginación y tope de créditos |
| `compras`, `reportes`, `intentos`, `minutos` | entero ≥ 1 | conteos y plazos de §25 |
| `veces` | decimal > 1 | `s4_multiplo`, `oc_monto_multiplo` |
| `z` | decimal > 0 | `z_alerta`, `z_bloqueo` |

Unidades nuevas requieren su fila aquí antes de poder editarse.

### Orden entre claves

| Regla | Por qué |
|---|---|
| `umbral_alerta` < `umbral_critico` ≤ `umbral_bloqueo` | el semáforo pasa por los estados en orden (§2) |
| `sobreprecio_alerta` < `sobreprecio_bloqueo` | la alerta salta antes que la retención (§4) |
| `z_alerta` < `z_bloqueo` | idem, con z robusto (§4) |
| `score_alerta_min` < `score_no_validado_min` | `VALIDADO_CON_ALERTA` es un tramo no vacío (§5) |

### Qué afloja un control (exige segunda firma)

Un cambio válido que **afloja** un control no se registra con una sola persona: pide segunda firma de un usuario con rol `APROBADOR` en la emergencia, con su PIN, **distinto del solicitante** (misma regla de separación de funciones de §17). Sin firma, el cambio se rechaza con regla `P1` (alerta + `RECHAZO` en el libro); una firma inválida (propia, PIN incorrecto, sin rol `APROBADOR`) se rechaza con `R1`. El cambio firmado deja al aprobador en `parametros.fuente`. Endurecer un control (la dirección contraria) no pide firma.

Dirección en que cada clave afloja (`*` = cualquier texto; misma tabla en `web/lib/parametros.ts`, `AFLOJA`, y un test compara ambas y exige que **toda clave sembrada editable** esté aquí o en «Sin dirección»):

| Clave | Afloja si | Por qué |
|---|---|---|
| `umbral_alerta` | sube | más uso del rubro antes de avisar al coordinador |
| `umbral_critico` | sube | más uso del rubro antes de exigir segunda aprobación |
| `umbral_bloqueo` | sube | más uso del rubro antes de bloquear |
| `monto_max_*` | sube | asignaciones más grandes por proveedor |
| `dias_inscripcion_temprana` | sube | más días con el máximo por asignación temprano (el mayor) |
| `sobreprecio_*` | sube | más sobreprecio antes de alertar o retener |
| `prima_emergencia` | sube | referencia de precio más alta: más sobreprecio pasa |
| `z_*` | sube | más desviación antes de alertar o retener |
| `score_*` | sube | más riesgo de proveedor antes de alertar o rechazar |
| `s*_puntos` | baja | cada señal de riesgo suma menos al score del proveedor |
| `s1_dias` | baja | menos empresas cuentan como recién creadas (S1) |
| `s4_multiplo` | sube | monto pedido más grande antes de disparar S4 |
| `s6_concentracion` | sube | más concentración del rubro antes de disparar S6 |
| `aprobaciones_*` | baja | menos firmas para operar |
| `adicion_monto_segunda_firma` | sube | adiciones más grandes con una sola firma |
| `dup_similitud_items` | sube | menos facturas casi duplicadas retenidas |
| `dup_tolerancia_*` | baja | menos facturas casi duplicadas retenidas |
| `dup_ventana_dias` | baja | menos facturas casi duplicadas retenidas |
| `fracc_ventana_dias` | baja | menos asignaciones fraccionadas con segunda firma |
| `fracc_min_facturas` | sube | hacen falta más facturas para alertar fraccionamiento |
| `fracc_umbral_cop` | sube | más monto partido antes de alertar fraccionamiento |
| `fracc_banda_debajo` | baja | banda «justo por debajo» más angosta: menos facturas cuentan |
| `tolerancia_cantidad` | sube | faltantes más grandes en el recibido sin alerta |
| `dias_max_sin_soporte` | sube | más días sin constancia de recibido antes de alertar |
| `d6_ventana_dias` | baja | menos gasto duplicado entre actores detectado |
| `d6_tolerancia_necesidad` | sube | más cantidad sobre la necesidad antes de alertar |
| `ia_confianza_min_campo` | baja | menos campos extraídos van a revisión humana |
| `croma_cache_ttl_horas` | sube | datos de RUES y SECOP más viejos al validar (una sanción reciente tarda más en verse) |
| `croma_monto_controles_completos` | sube | menos proveedores con controles completos |
| `oc_fracc_ventana_dias` | baja | menos fraccionamiento detectado en contratos observados |
| `oc_fracc_min_contratos` | sube | hacen falta más contratos para alertar fraccionamiento |
| `oc_concentracion` | sube | más concentración antes de alertar |
| `oc_concentracion_min_contratos` | sube | menos entidades evaluadas por concentración |
| `oc_dup_ventana_dias` | baja | menos contratos duplicados detectados |
| `oc_dup_distancia_objeto` | baja | objetos tienen que ser más parecidos para alertar |
| `oc_monto_multiplo` | sube | más monto antes de alertar C4 |
| `oc_monto_min_n` | sube | menos categorías con mediana para comparar |
| `oc_monto_severidad_alta` | sube | menos alertas C4 se muestran primero |
| `sim_ventana_dias` | baja | menos compras anteriores entran en la comparación de compra similar |
| `sim_alerta_*` | sube | compras más parecidas antes de alertar |
| `sim_fracc_ventana_dias` | baja | menos compras similares cuentan como fraccionamiento |
| `sim_fracc_min_compras` | sube | hacen falta más compras similares para alertar fraccionamiento |
| `otp_ttl_minutos` | sube | el código del SMS sirve por más tiempo |
| `otp_intentos_max` | sube | más intentos para adivinar el código del SMS |
| `reporte_campana_ventana_horas` | baja | menos reportes coordinados detectados |
| `reporte_campana_min_reportes` | sube | hacen falta más reportes para sospechar una campaña |
| `reporte_campana_cuentas_nuevas_dias` | baja | menos cuentas cuentan como recién creadas |
| `reporte_campana_similitud_texto` | sube | los textos tienen que ser más parecidos para sospechar una campaña |
| `evidencia_exif_max_horas` | sube | fotos más viejas pasan como evidencia reciente |
| `ciudadano_registros_ip_dia` | sube | más cuentas (y más cruces de identidad fallidos) desde una misma red por día |
| `ciudadano_cuentas_dispositivo` | sube | más cuentas desde un mismo dispositivo |
| `evidencia_distancia_max_km` | sube | fotos tomadas más lejos del municipio del proyecto pasan sin marca |
| `reportes_falsos_suspension` | sube | hacen falta más reportes falsos para suspender una cuenta |
| `hallazgo_grave_confirmaciones` | baja | menos validadores distintos bastan para publicar un hallazgo grave |
| `hallazgo_grave_reportes_independientes` | baja | menos reportes independientes bastan para publicar un hallazgo grave |
| `pqrs_plazo_dias` | sube | la entidad tiene más días hábiles para responder una PQRS |
| `vigia_hallazgos_dia` | baja | menos hallazgos se contrastan con la prensa cada día |
| `vigia_ventana_dias` | baja | hallazgos más viejos dejan de buscarse en la prensa |
| `vigia_busquedas_max` | baja | menos búsquedas por hallazgo encuentran menos noticias |
| `vigia_noticias_dias` | baja | noticias más viejas del mismo proveedor quedan fuera |
| `sync_tolerancia_valor` | sube | más diferencia de valor con SECOP sin alertar |
| `aud_puntos_*` | baja | cada regla de auditoría suma menos al score del contrato |
| `aud_nivel_*_min` | sube | hace falta más score para llegar a cada nivel de auditoría |
| `aud_evidencia_vigencia_meses` | sube | más antigua puede ser la evidencia de RUES antes de pasar a `EVIDENCIA_VENCIDA` (A17, A27, A21) |
| `aud_score_tope` | baja | el score de un contrato se corta antes |
| `aud_*_desastre_meses` | sube | más contratos caben dentro de la vigencia del desastre (A4) |
| `aud_plazo_max_dias` | sube | plazos más largos antes de A3 |
| `aud_adicion_max` | sube | adiciones más grandes antes de A1 |
| `aud_monto_percentil` | sube | más monto antes de A10 |
| `aud_matricula_min_dias` | baja | menos empresas cuentan como de matrícula reciente (A12) |
| `aud_capacidad_multiplo` | sube | más adjudicado frente al patrimonio antes de A17 |
| `aud_capacidad_multiplo_grave` | sube | más adjudicado frente al patrimonio antes de A27 |
| `aud_experiencia_multiplo` | sube | contratos más grandes frente al historial antes de A15 |
| `aud_nomina_salto_min` | sube | hace falta un salto mayor de contratos de servicios por urgencia antes de A30 |
| `aud_proceso_sin_contrato_dias` | sube | un proceso tarda más en contar como sin contrato en A23 y A29 |
| `aud_publicidad_max_sin_contrato` | sube | una entidad tolera más procesos sin contrato antes de A29 |
| `aud_socio_participacion_min` | sube | menos socios cuentan como vínculo compartido en A16 |
| `aud_nomina_min_contratos_mes` | sube | hacen falta más contratos en el mes antes de A30 |
| `aud_smmlv_cop` | sube | más monto en contratación directa antes de A18 |
| `aud_pn_cuantia_min_cop` | sube | una persona natural puede firmar más monto antes de A32 |
| `amp_iva_max` | sube | referencia del Acuerdo Marco más alta: más sobreprecio pasa (A14) |
| `proyeccion_alerta_dias` | baja | menos días de anticipación para avisar que un rubro se agota |
| `sync_valor_atipico_factor` | sube | un contrato puede valer más veces la mediana de su clase sin alertar |
| `sync_factura_dias` | sube | más días con una factura sin validar antes de alertar |
| `sync_validaciones_max` | baja | menos proveedores sin antecedentes revisados con Croma en cada corrida |
| `sync_solape_horas` | baja | menos margen para cambios que SECOP publica tarde |

**Sin dirección.** Cambiarlas no afloja un control en ningún sentido y no pide firma (misma lista en `SIN_DIRECCION`):

| Clave sin dirección | Por qué |
|---|---|
| `reserva_absorbe_reducciones_primero` | decide cómo se reparte un recorte, no cuánto control hay; bajar el tope de la reserva exige aprobaciones_reserva con o sin la regla |
| `n_min_mediana_local` | más bajo da referencias locales menos estables, más alto deja más ítems sin referencia (SIN_REFERENCIA retiene) |
| `ventana_referencia_meses` | más ancha suma precios viejos, más angosta deja más ítems sin referencia |
| `croma_creditos_tope_demo` | límite de gasto en Croma, no un control |
| `croma_per_page` | paginación |
| `vigia_hora` | a qué hora corre el vigía de prensa, no cuánto control hay |
| `bog_ventana_dias` | cuántos días de contratos de Bogotá se muestran a la ciudadanía; no decide ningún bloqueo |
| `sim_peso_unspsc` | reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay |
| `sim_peso_objeto` | reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay |
| `sim_peso_items` | reparte el puntaje de compra similar entre criterios; el umbral decide cuánto control hay |
| `proyeccion_ventana_dias` | ventana del ritmo de gasto para proyectar el agotamiento; no decide ningún bloqueo |
| `hist_valor_absurdo_cop` | decide qué contrato sale de la línea base por error de digitación; no dispara ni retiene nada |
| `hist_ref_min_obs` | más bajo da líneas base menos estables, más alto deja más categorías sin referencia (`suficiente = 0`) |
| `hist_ref_min_proveedores` | idem, por diversidad de proveedores |
| `hist_croma_presupuesto` | límite de gasto en Croma del histórico, no un control |
| `hist_procesos_croma_presupuesto` | límite de gasto en Croma de la muestra de procesos, no un control |
| `ciclo_croma_presupuesto` | límite de gasto en Croma por ciclo de auditoría; lo que no entra queda NO_AUDITADO y a la vista, no limpio |
| `aud_reputacion_croma_presupuesto` | límite de gasto en Croma de la reputación de los contratistas, no un control (con menos, más contratistas quedan NO_AUDITADO, visibles) |
| `aud_reputacion_cache_ttl_horas` | cada cuánto se vuelve a pagar una consulta de la reputación, no un control |
| `aud_reputacion_corrida_presupuesto` | límite de gasto en Croma de una corrida nombrada de la reputación, no un control (lo que no entra queda NO_AUDITADO, visible) |
| `aud_reputacion_historico_top_empresas` | alcance de gasto en Croma de la reputación histórica, no un control (las que quedan fuera siguen NO_AUDITADO, visibles) |
| `aud_reputacion_historico_croma_presupuesto` | límite de gasto en Croma de la reputación de los contratistas históricos, no un control (con menos, más quedan NO_AUDITADO, visibles) |
| `aud_regla_ruidosa_pct` | solo marca en `v_tasa_regla` qué reglas no discriminan, no es un control |
| `aud_nomina_base_meses` | más larga suaviza la línea base de A30, más corta la vuelve sensible a meses atípicos |

**Claves de texto.** No se editan desde `/parametros`; cambian por semilla o migración revisada en el mismo PR que este documento, y quien revisa ese PR mira esta dirección (misma lista en `web/lib/parametros.ts`, `AFLOJA_TEXTO`, y `aflojamientoTexto()` la evalúa):

| Clave de texto | Afloja si | Por qué |
|---|---|---|
| `gate_historial_nivel_min` | sube de nivel (MEDIO → ALTO → CRITICO) | menos contratistas con historial en SECOP piden segunda firma al asignarles (S10) |
| `gate_historial_reglas_firma` | se quita una regla de la lista (o queda vacía) | un contrato con esa regla deja de pedir segunda firma por sí solo; con la lista vacía, una persona natural con un contrato de cuantía atípica (A32, nivel MEDIO) recibe la asignación con una sola firma |

Además, cualquier cambio de `umbral_critico` o `umbral_bloqueo` que los deje **iguales** afloja: desaparece el tramo `CRITICO` y el rubro pasa de `ALERTA` a `BLOQUEADO` sin segunda aprobación.

## 17. Roles y separación de funciones

Decisión en [ADR 0002](adr/0002-roles-y-login.md). **Leer es público**; el login solo protege acciones que escriben. Roles en `roles_asignados` (append-only, `OTORGA`/`REVOCA`), leídos con `roles_vigentes(a_fecha)`; alcance por emergencia o `'*'`. Cada acción verifica el rol en el servidor (`exigir(rol, emergencia)`); un intento sin rol se rechaza y queda como alerta regla `R1`.

### Acción → rol

| Acción | Rol que la registra | Segunda firma (`APROBADOR`) cuando |
|---|---|---|
| Asignar (`ASIGNACION`) | `COORDINADOR` | rubro `CRITICO` (`aprobaciones_critico`), rubro de reserva (`aprobaciones_reserva`), proveedor `VALIDADO_CON_ALERTA` (`aprobaciones_proveedor_alerta`), fraccionamiento D5 (`aprobaciones_fraccionamiento`, §3) |
| Registrar adición o reducción (`ADICION` / `REDUCCION`) | `COORDINADOR` | adición sobre `adicion_monto_segunda_firma` (`aprobaciones_adicion`, §8); reducción que baja el tope de la reserva (`aprobaciones_reserva`, §2); además la adición exige actor `VERIFICADO` con saldo de compromiso |
| Reprogramar pesos (`REPROGRAMACION`) | `COORDINADOR` | — |
| Resolver sobregiro: mover peso o liberar saldo (`LIBERACION`) | `COORDINADOR` | — |
| Resolver sobregiro: aceptarlo con justificación (`SOBREGIRO` regla `ACEPTADO`) | `COORDINADOR` | siempre (`aprobaciones_sobregiro`) |
| Validar proveedor | `REVISOR_COMPRAS` | — |
| Cargar factura (`FACTURA`) | `REVISOR_COMPRAS` | — |
| Resolver una alerta que retiene un pago (`RESOLVER_ALERTA` → `RESOLUCION`) | `REVISOR_COMPRAS` (no quien cargó la factura) | siempre (`aprobaciones_resolver_alerta`, §4); el aprobador no es quien cargó la factura |
| Excepción de precio | la solicita `REVISOR_COMPRAS` | siempre (`precio_aprobadores_excepcion`, §13) |
| Constancia de recibido (`RECIBIDO`) | `RECEPTOR` | — |
| Giro (`PAGO`) | `PAGADOR` | — |
| Cambiar parámetros (§16) | `SUPERVISOR` | cuando el cambio afloja un control (§16 «Qué afloja un control») |
| Aprobar excepciones de política | `SUPERVISOR` | — |
| Aprobar o rechazar una píldora para la ciudadanía (§19) | `COMUNICACIONES` | — (no puede ser quien la generó) |
| Crear una solicitud de gasto (§25) | `CONTRATISTA` | — |
| Aprobar o bloquear una solicitud de gasto, con justificación y evidencia (§25) | `COORDINADOR` (validador) | — ; quien decide no es quien la creó |
| Convertir una solicitud aprobada en `ASIGNACION` | `CONTRATISTA` | las de la compuerta (fila «Asignar») |
| Cargar factura (CUFE validado en la DIAN) y constancia de recibido de **su** asignación (`FACTURA`, `RECIBIDO`) | `CONTRATISTA` | — ; el pago lo registra un `PAGADOR`, nunca quien recibió |
| Postularse a una convocatoria con cotización (§25) | `PROVEEDOR` (atado a su NIT) | — |
| Abrir una convocatoria por rubro | `COORDINADOR` | — |
| Registrar, recibir o conciliar una donación (§25) | `COORDINADOR` | conciliar suma al total: `ADICION` por la compuerta (fila «Registrar adición») |
| Cambio de presupuesto desde `/tenant/presupuesto` (§25) | `COORDINADOR` | siempre (`aprobaciones_cambio_presupuesto`), de un `APROBADOR` de **otra entidad** |
| Revisar un reporte ciudadano o publicar su hallazgo (§25) | `REVISOR_COMPRAS` | — |
| Responder un reporte (derecho de respuesta) | `CONTRATISTA` o `PROVEEDOR` señalado | — |
| Correr la sincronización con SECOP ahora | `SUPERVISOR` | — |
| Leer el panel de validadores sin escribir | `CONTROL` (Contraloría) | — |
| Preparar el borrador de una PQR a la Contraloría desde una anomalía (§22) | cualquier rol en la emergencia | — |
| Firmar, registrar el radicado o descartar una PQR (§22) | `SUPERVISOR` | — (no puede ser un usuario cuya acción originó la anomalía) |
| Otorgar o revocar roles | demo: solo semilla/migración · producción: `SUPERVISOR` | producción: otorgar `SUPERVISOR` exige dos firmas |

### Separación de funciones

Se rechaza en el servidor y cada rechazo queda como alerta regla `R1` (nivel `BLOQUEA`) con los usuarios involucrados **y** como evento `RECHAZO` regla `R1` en el libro (monto 0 y `tipo_intentado` = la acción cuando no es un evento del libro, como cambiar un parámetro):

| Regla | Ejemplo rechazado |
|---|---|
| Nadie se firma a sí mismo: la segunda firma es de un usuario distinto del solicitante | `coord1` asigna en rubro crítico y pone su propio usuario como aprobador |
| Nadie aprueba su propia excepción | `aprob1` solicita una excepción de precio y luego la firma |
| Quien registró el recibido de una factura no registra su pago | el usuario del `RECIBIDO` de `fac-1` intenta el `PAGO` de `fac-1` |
| Quien cargó una factura no solicita ni firma la resolución de su alerta | `compras1` cargó `fac-1` y pide (o firma) la resolución de su `SOBREPRECIO` |
| Solo firma un `APROBADOR` vigente; la compuerta lo verifica en cada evento, no solo la pantalla | un pedido armado fuera de la app trae `aprobaciones: ["compras2"]` |
| Quien generó una píldora no la aprueba ni la rechaza (§19) | `comunica1` genera una píldora y luego intenta aprobarla |
| Quien originó una anomalía no firma, radica ni descarta la PQR que la reporta (§22) | `compras1` cargó la factura con `SOBREPRECIO` y, con rol `SUPERVISOR`, intenta firmar su PQR |
| Producción: nadie se otorga un rol a sí mismo | `super1` se otorga `PAGADOR` |

### Sesión de demo

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `sesion_ttl_horas` | 8 | vida de la cookie `httpOnly` firmada (HMAC-SHA256 con `SESION_SECRETO`); configuración de la app, no fila de `parametros` |
| PIN de demo | 1234 | todos los usuarios semilla; hash `scrypt` en `roles_asignados.pin_hash` (SCHEMA.md). Solo demo |
| `rechazos_anonimos_ip_por_minuto` | 10 | rechazos R1 **sin sesión** que se escriben (alerta + `RECHAZO`) por IP; pasado el límite el intento se rechaza igual pero no se escribe y el motivo lo dice. Memoria del proceso en demo (`web/lib/publico/limites.ts`); configuración de la app, no fila de `parametros` |

Antes de escribir un rechazo, `exigir()` verifica que la emergencia exista: si no existe, rechaza **sin escribir nada** (ni alerta ni `RECHAZO`) y devuelve el motivo «la emergencia X no existe». Un `RECHAZO` en una emergencia inexistente no tiene cuadre al que pertenecer.

Producción (propuesta, ADR 0002): OIDC con Microsoft Entra ID vía Better Auth; roles desde `roles_asignados`, no desde grupos del IdP; MFA obligatorio para `APROBADOR`, `PAGADOR` y `SUPERVISOR`; segunda firma desde la sesión propia del aprobador por cola de pendientes.

## 18. Lectura pública y API para agentes

Decisión en [ADR 0003](adr/0003-lectura-publica-y-api-para-agentes.md). API JSON de solo lectura `/api/v1/*`, `/api/v1/openapi.json` y `/llms.txt`; MCP de solo lectura después, sobre la misma API. Lo público solo lee ClickHouse y nunca llama a Croma. PII oculta (teléfono, email, dirección, documento, nombre de persona natural, representante legal; `pin_hash` nunca); NIT y razón social visibles; personas como rol + id.

Valores operativos de demo, implementados en `web/lib/publico/` (PR #12); recalibrar con medición antes de publicar en producción.

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `api_limite_por_defecto` | 100 | filas por página si no se pide `limite` |
| `api_limite_max` | 500 | máximo de `limite`; un pedido mayor se recorta al máximo |
| `api_rate_limit_ip_por_minuto` | 60 | pedidos por IP; excedido → `429` con `Retry-After` (memoria en demo, Vercel Firewall en producción) |
| `api_max_filas_consulta` | 5000 | `max_result_rows` de ClickHouse en consultas públicas |
| `api_max_segundos_consulta` | 10 | `max_execution_time` de ClickHouse; excedido → `503` |

**Persona natural efectiva** (Ley 1581, [ADR 0024](adr/0024-persona-natural-efectiva-ley-1581.md); `v_contratos_std.persona_natural_efectiva`). SECOP marca como jurídica a quien firma con su cédula como NIT. Es persona natural efectiva el proveedor con `persona_natural = 1`, o con un documento que coincide con `pub_pn_documento_patron`, no coincide con `pub_pn_nit_empresa_patron` y cuyo nombre (sin tildes, en minúscula, signos como espacio) no coincide con `pub_pn_razon_social_patron`. Para ella las salidas públicas (`v_score_contrato`, `v_auditoria_delta`, `/api/v1/contratos/auditoria`, `/auditoria`, `/observacion`, el texto de C2) dejan el NIT vacío, el nombre como `Persona natural` y cambian su documento por «el contratista» en el texto del hallazgo. La compuerta en vivo usa la misma función (`pn_efectiva`): `v_proveedores_publico` (`/proveedores`, `/api/v1/emergencias/{id}/proveedores`; buscar por la cédula da 404) y `v_pn_efectiva_documentos`, con la que el motivo del libro, el detalle y el id de las alertas, la línea de auditoría y las PQR públicas cambian documento y nombre por «el contratista». **Entidad que SECOP llama persona natural** ([ADR 0029](adr/0029-entidad-clasificada-como-persona-natural.md)). SECOP marca persona natural a todo proveedor cuyo tipo de documento no es NIT: también a consorcios, uniones temporales, sociedades que firman con otro tipo de documento y a la contraparte de un convenio del Decreto 092. Antes de guardar el proveedor como `PN-<hash>`, la ingesta (`db/ingesta_secop.sh`) llama a `pn_entidad_motivo` (`db/schema.sql`): una sola señal, en este orden, lo saca de la ruta de persona natural y conserva su NIT y su razón social. (1) `GRUPO`: SECOP dice `es_grupo = Si`. (2) `RAZON_SOCIAL`: el nombre trae una forma de sociedad o ESAL (`pub_pn_razon_social_patron`, la misma de arriba). (3) `NIT_SOCIEDAD`: el documento coincide con `pub_pn_nit_sociedad_patron`. (4) `DECRETO_092`: el contrato es de «Decreto 092» (`hist_regimen_esal_justificacion`, §20: la contraparte debe ser una ESAL) y el documento no es una cédula. Con cédula y nombre de persona, un convenio del Decreto 092 sigue siendo persona natural (se oculta; es una rareza que se ve aparte). Quedan en `contratos_observados.tipo_doc_proveedor`, `es_grupo` y `proveedor_entidad_motivo` (sin PII).

Las tablas internas guardan el dato crudo. Se leen con `parametros_vigentes(emergencia_id = 'historico', …)`; cambian por migración.

| Parámetro | Valor |
|---|---|
| `pub_pn_documento_patron` | `^[0-9]{6,10}$` (documento solo numérico de 6 a 10 dígitos: cédula, o NIT) |
| `pub_pn_nit_empresa_patron` | `^[89][0-9]{8,9}$` (NIT de persona jurídica: 9 dígitos que empiezan por 8 o 9, o 10 con el dígito de verificación) |
| `pub_pn_nit_sociedad_patron` | `^([89][0-9]{9}\|90[0-2][0-9]{6})$` (NIT de sociedad en un documento que SECOP no tipifica como NIT: 10 dígitos que empiezan por 8 o 9, o 9 dígitos 900 a 902; ADR 0029. Un NIT de 9 dígitos 800 a 899 o 903 a 999 puede ser la cédula más el DV de una persona: no basta) |
| `pub_pn_razon_social_patron` | `(^\| )(s a s\|sas\|s a\|sa\|ltda\|limitada\|sociedad\|cia\|compania\|fundacion\|corporacion\|corp\|asociacion\|consorcio\|union temporal\|ut\|e s p\|esp\|e s e\|ese\|e u\|eu\|cooperativa\|coop\|s en c\|s c a\|sca\|inc\|llc)( \|$)` (sufijo o forma de sociedad en el nombre: con él, un documento con forma de cédula es de una empresa) |

## 19. Píldoras para la ciudadanía

Decisión en [ADR 0004](adr/0004-pildoras-de-video-para-la-ciudadania.md). Videos verticales cortos, solo texto en pantalla, sobre hechos del libro (rechazo por regla, sobregiro, desbloqueo, adición, reducción) y un resumen diario. Claude redacta titular, frase y regla en claro; **las cifras salen del evento o de la API y van directo a la plantilla**. Una verificación rechaza el texto si trae un número que no está en los datos, un monto en palabras o el nombre o NIT de un proveedor. Aprueba `COMUNICACIONES` (§17), distinto de quien generó.

Son configuración de la app (no filas de `parametros`: no cambian ninguna regla de gasto, solo cómo se cuenta lo que ya pasó). Copia en `web/lib/pildoras/config.ts`.

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `pildora_duracion_s` | 8 | duración del MP4 |
| `pildora_formato` | 1080 × 1920, 30 fps | vertical 9:16; texto dentro de la franja 168–1330 px que no tapan las apps |
| `pildora_modelo` | `claude-sonnet-5-5` | redacta con salida estructurada (JSON: titular, frase, regla_en_claro); respaldo del servidor ante rechazo de seguridad |
| `pildora_esfuerzo` | low | `output_config.effort`: textos cortos, no razonamiento |
| `pildora_max_tokens` | 1024 | tope de la respuesta de Claude |
| `pildora_max_caracteres` | titular 60 · frase 140 · regla 90 · hook 70 | más largo = la verificación lo rechaza (el hook, contando la cifra ya puesta; un hook largo solo se descarta) |
| `pildora_sello` | «Datos del libro · /api/v1» | pie de cada video |
| `pildora_zona_horaria` | America/Bogota | qué es «el día» del resumen diario |

**Voz en off (ADR 0036, opcional).** Solo si hay `ELEVENLABS_API_KEY`; sin ella la píldora sale muda. La voz lee el texto ya verificado y la cifra **en palabras escritas por el código** (`web/lib/pildoras/numeros.ts`), nunca dígitos. Si falla, la píldora sale muda con aviso. Copia en `VOZ` de `web/lib/pildoras/config.ts`.

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `voz_modelo` | `eleven_multilingual_v2` | modelo de ElevenLabs (español; el más estable para narración) |
| `voz_id` | `ELEVENLABS_VOICE_ID` (respaldo `JBFqnCBsd6RMkjVDRZzb`) | voz de la Voice Library; elegir una en español latinoamericano |
| `voz_formato` | `mp3_44100_128` | audio que se mezcla en el MP4 |
| `voz_ajustes` | estabilidad 0,45 · similitud 0,8 · estilo 0,2 · refuerzo del locutor sí · velocidad 1,2 | `voice_settings` de ElevenLabs: entonación viva y ritmo de red social (1,2 es el máximo), sin sonar inestable |
| `voz_max_caracteres_guion` | 400 | ≈ 18–20 s de voz a velocidad 1,2; más largo = sin voz y con aviso |
| `voz_margen_final_s` | 0,5 | el video dura lo que la voz más este margen… |
| `voz_duracion_max_s` | 30 | …sin pasar de este tope ni bajar de `pildora_duracion_s` |
| `voz_tope_ms` | 60000 | espera máxima de la llamada a ElevenLabs |

**Plantilla «periódico de papel» (ADR 0036).** Cuatro escenas que siguen el guion de la voz (hook, cifra, regla, cierre), cabezote fijo y subtítulos palabra por palabra cuando hay voz. Copia en `PAPEL` de `web/lib/pildoras/config.ts`.

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `papel_duracion_muda_s` | 11 | sin voz: duración total |
| `papel_inicios_mudos_s` | 0 · 2,2 · 5,2 · 8,2 | sin voz: cuándo entra cada escena |
| `papel_duracion_min_con_voz_s` | 8 | con voz: mínimo (el tope es `voz_duracion_max_s`) |
| `papel_adelanto_escena_s` | 0,1 | la escena entra un poco antes de que la voz empiece su parte |
| `papel_palabras_por_subtitulo` | 3 | palabras por bloque de subtítulo (también corta en puntuación) |
| `papel_marca_demo` | sí | las píldoras del libro llevan «Demo · datos simulados» mientras la emergencia sea de demostración |
| `papel_cabezote` | «Boletín del gasto» · «Edición ciudadana» | nombre del periódico en el cabezote |
| `papel_presentador` | sí · «Tigre Vigía» | un tigre dibujado presenta la noticia y mueve la boca con la voz; su lugar cambia con el estilo |
| `papel_presentador_zoom_escena` | 0,72 | con presentador, la tarjeta de cada escena se reduce a este tamaño |

**Píldoras desde SECOP (ADR 0036).** Señales C1–C5 sobre contratos reales de urgencia manifiesta y el panorama de lo contratado. Copia en `PILDORA_SECOP` de `web/lib/pildoras/config.ts`.

| Parámetro | Valor | Efecto |
|---|---|---|
| `pildora_secop_mostrar_entidad` | sí | la entidad pública aparece en el tiquete; el proveedor nunca |
| `pildora_secop_max_caracteres_objeto` | 160 | largo del objeto del contrato que ve Claude, ya sin cifras |
| `pildora_secop_max_caracteres_objeto_pantalla` | 120 | «Qué se compró» en el video: el objeto del contrato tal cual, cortado en palabra |
| `pildora_secop_ventana_panorama_dias` | 30 | días que resume la píldora de panorama |
| `pildora_secop_orden_reglas` | C5 · C4 · C3 · C1 · C2 | qué señales se proponen primero como píldora |

**Música y efectos (ADR 0036).** Base musical y efectos sintetizados por `web/scripts/sonidos.ts` (sin muestras de terceros, sin licencias), mezclados en el MP4: papel al entrar cada escena, rotulador en el resaltado, golpe del sello, campanita al aparecer la cifra. Si faltan los archivos, la píldora sale sin sonido. Copia en `SONIDO` de `web/lib/pildoras/config.ts`.

| Parámetro | Valor | Efecto |
|---|---|---|
| `sonido_musica_con_voz` | 0,12 | volumen de la música cuando hay voz en off |
| `sonido_musica_sin_voz` | 0,35 | volumen de la música en una píldora muda |
| `sonido_efectos` | 0,6 | volumen de los efectos |

**Vigía (ADR 0036).** Rondas que generan como BORRADOR las píldoras de los hechos nuevos. Copia en `VIGIA` de `web/lib/pildoras/config.ts`.

| Parámetro | Valor | Efecto |
|---|---|---|
| `vigia_cada_min` | 15 | minutos entre rondas con `--cada` |
| `vigia_max_por_ronda` | 5 | píldoras por ronda (cada una gasta una llamada a Claude y a ElevenLabs) |
| `vigia_max_secop_por_ronda` | 2 | de esas, cuántas pueden venir de SECOP |
| `vigia_ventana_eventos_h` | 48 | solo hechos del libro de las últimas horas |
| `vigia_reintentos_verificador` | 2 | rechazos del verificador tras los que el hecho se deja |
| `vigia_hora_resumen` | 20 | desde esta hora (Colombia) se generan el resumen del día y el panorama |

## 20. Histórico de contratación y precios de referencia

Decisiones y cifras en [HISTORICO.md](HISTORICO.md) y [ADR 0009](adr/0009-umbrales-de-observacion-calibrados-con-el-historico.md). Se leen con `parametros_vigentes(emergencia_id = 'historico', …)` (sin override, valen los globales). Las claves de texto (fecha, ámbito y patrones) no se editan desde `/parametros`: cambian por migración.

**Marca de crisis** (`v_contratos_std.crisis_estado`, `es_crisis` = `CONFIRMADO` o `CANDIDATO`):

| Estado | Regla |
|---|---|
| `CONFIRMADO` | fecha de firma (o de inicio) ≥ `hist_crisis_desde` y el objeto coincide con `hist_crisis_patron` |
| `CANDIDATO` | desde esa fecha, objeto sin mención del sismo ni de otra emergencia, departamento del ámbito `hist_crisis_ambito` (tabla `emergencia_ambito`: Decreto Legislativo 1261 de 2026, art. 1, con el 1348) |
| `DESCARTADO` | desde esa fecha, pero el objeto nombra otra emergencia (`hist_otra_emergencia_patron`) o el departamento está fuera del ámbito |
| `PRE_CRISIS` / `SIN_FECHA` | firmado antes de `hist_crisis_desde` / sin fecha de firma ni de inicio |

| Parámetro | Valor |
|---|---|
| `hist_crisis_desde` | `2026-08-10` (día del sismo, 7,4 Mw, epicentro San José del Palmar, Chocó) |
| `hist_crisis_ambito` | `sismo-2026-08-10` (16 departamentos del Decreto Legislativo 1261 + 1348; Putumayo excluido) |
| `hist_crisis_patron` | `(?i)sismo\|terremoto\|tel[uú]ric\|s[ií]smic\|10 de agosto de 2026` |
| `hist_otra_emergencia_patron` | `(?i)lluvi\|invern\|inundaci\|torrencial\|desliza\|remoci[oó]n en masa\|hidrometeorol\|creciente\|incendio forestal\|frente fr[ií]o\|climatol[oó]gic` (ADR 0016 sumó «frente frío» y «climatológico»: el Decreto 464 de 2026 es otra emergencia) |
| `hist_valor_absurdo_cop` | 500.000.000.000 (por encima, marca `VALOR_ABSURDO` y sale de la línea base: 2 contratos, uno de $1,74 billones de un municipio) |
| `hist_estados_sin_experiencia` | `(?i)^(borrador\|cancelado\|anulado\|en aprobaci[oó]n\|enviado proveedor)$` (estados de SECOP Integrado que no cuentan como experiencia previa en `proveedor_historial`, ADR 0015) |
| `amp_iva_max` | 0.19 (IVA máximo que se suma al techo del Acuerdo Marco de Ayudas Humanitarias 2026, publicado sin IVA, antes de compararlo con una línea que lo incluye; A14, ADR 0015) |
| `hist_ref_min_obs` | 5 (observaciones para que una línea base o una referencia de precio sea `suficiente`; mismo valor que `referencia_min_observaciones_externas` de §13) |
| `hist_ref_min_proveedores` | 3 (proveedores distintos; mismo valor que `referencia_min_proveedores` de §13) |
| `hist_croma_presupuesto` | 20 (créditos de Croma para la muestra del histórico; se gastaron 3) |
| `hist_linea_base_desde` | `2023-01-01` (desde cuándo se ingestan los contratos del SNGRD que no son de urgencia: línea base) |
| `hist_dl1420_desde` | `2026-09-17` (expedición del Decreto Legislativo 1420: desde ese día la urgencia se entiende comprobada en el ámbito, NORMATIVA §7.2) |
| `hist_sngrd_nits` | `^(900978341\|860525148\|900478966)$` (FNGRD, Fiduprevisora como vocera del FNGRD y UNGRD; NIT verificados en `jbjy-vk9h`) |
| `hist_sngrd_entidad_patron` | `gestion del riesgo\|gestion de riesgos` (sobre el nombre de la entidad sin tildes: fondos, unidades, secretarías e institutos territoriales de gestión del riesgo) |
| `hist_regimen_especial_modalidad` | `(?i)r[eé]gimen especial` (modalidad SECOP con la que el SNGRD publica lo contratado por derecho privado) |
| `hist_fondo_sismo_patron` | `fondo milagro` (fondo creado para el sismo con derecho privado propio, Decreto Legislativo 1379 de 2026, ADR 0018; por nombre sin tildes porque el NIT 830054060 es de Fiducoldex y lo comparten otros patrimonios. Su régimen es `ESPECIAL_PROPIO`, no el art. 66) |
| `hist_entidad_territorial_patron` | `^(alcaldia\|municipio\|gobernacion\|departamento\|distrito) \|distrito especial` (entidad territorial, sobre el nombre sin tildes) |
| `hist_regimen_esal_justificacion` | `(?i)decreto 092` (justificación de los convenios con entidades sin ánimo de lucro, CP art. 355: régimen propio, no el art. 66) |
| `hist_proceso_unidad_ajena` | `(?i)^(fomag\|ppl\|contrataci[oó]n foneca\|contrataci[oó]n derivada oxi\|gerencia de adquisiciones y contratos\|fiduciaria la previsora s\.a\.)$` (unidades de contratación de Fiduprevisora que administran otros patrimonios o su propio funcionamiento: sus procesos no son del FNGRD) |
| `hist_proceso_transferencia_patron` | `(?i)transferencia de recursos\|transferir (a t[ií]tulo gratuito\|recursos\|los recursos)\|fngrd transferir\|traslado de recursos` (proceso que gira recursos o bienes a otra entidad pública: no es una compra) |
| `hist_proceso_convenio_patron` | `(?i)aunar esfuerzos\|convenio interadministrativo` |
| `hist_proceso_no_contractual` | `(?i)solicitud de informaci\|subasta de prueba` (modalidades que no terminan en contrato) |
| `hist_proceso_estado_excluido` | `(?i)^(cancelado\|borrador)$` (estados del proceso que no esperan contrato) |
| `hist_procesos_croma_presupuesto` | 300 (créditos de Croma para muestrear los procesos sin contrato de mayor valor; se gastaron 153, HISTORICO §12) |

**Régimen del contrato** (`v_contratos_std.regimen` y `regimen_motivo`, NORMATIVA §7.2), en este orden:

| Régimen | Regla |
|---|---|
| `ESPECIAL_DESASTRE` | no es urgencia, la modalidad coincide con `hist_regimen_especial_modalidad`, la justificación no es un convenio con ESAL (`hist_regimen_esal_justificacion`) y la entidad es del SNGRD (`hist_sngrd_nits` o `hist_sngrd_entidad_patron`) o una entidad territorial (`hist_entidad_territorial_patron`) de un departamento del ámbito que firma desde `hist_crisis_desde` un objeto del sismo (`hist_crisis_patron`; presunto: el art. 66 solo cubre recursos de su fondo, A24): Ley 1523 art. 66, derecho privado con el art. 13 de la Ley 1150 |
| `URGENCIA_MANIFIESTA_DL1420` | urgencia manifiesta firmada desde `hist_dl1420_desde` en un departamento del ámbito `hist_crisis_ambito` |
| `URGENCIA_MANIFIESTA_ORDINARIA` | cualquier otra urgencia manifiesta (Ley 80 art. 42, con acto propio) |
| `ESPECIAL_PROPIO` | cualquier otro contrato de régimen especial que no es urgencia: el régimen exceptuado de la propia entidad (ESE, empresas de servicios públicos o de desarrollo, loterías) o un convenio con ESAL del Decreto 092 de 2017 (Ley 1150 arts. 13 y 14; CP art. 355), y el fondo del sismo (`hist_fondo_sismo_patron`, derecho privado del DL 1379, ADR 0018). No es el art. 66 (ADR 0016) |
| `ORDINARIO` | lo demás: Estatuto General de Contratación |

Un contrato `ORDINARIO` o `ESPECIAL_PROPIO` sin mención del sismo no es `CANDIDATO` a la crisis aunque esté en el ámbito.

**Procesos** (`v_procesos_std`, HISTORICO §12): `ambito_proceso` (`SNGRD`, `FONDO_SISMO` por `hist_fondo_sismo_patron`, `AJENO` por `hist_proceso_unidad_ajena`), `clase_gasto` (`NO_CONTRACTUAL`, `TRANSFERENCIA`, `CONVENIO`, `COMPRA`, por los patrones de arriba, en ese orden) y `relacion_sismo` (`SISMO` por `hist_crisis_patron`, `FONDO_SISMO`, `OTRA_EMERGENCIA` por `hist_otra_emergencia_patron`, `SIN_MENCION`). Un proceso espera contrato si es compra o convenio y su estado no está en `hist_proceso_estado_excluido`; tiene contrato si alguno de `contratos_observados` trae `proceso_de_compra` = su `id_portafolio`.


## 21. Criterios de auditoría de contratos

Puntaje de auditoría de **cada** contrato de `contratos_observados` (no solo la crisis). Decisión en [ADR 0010](adr/0010-score-de-auditoria.md); método, resultados y límites en [AUDITORIA_CRISIS.md](AUDITORIA_CRISIS.md). Observación externa: **solo informa**, nunca bloquea ni toca el libro. Se leen con `parametros_vigentes(emergencia_id = 'auditoria', …)`. **Calibración preliminar**: puntos, severidades y cortes son de diseño y se recalibran con la investigación legal y de datos en curso.

**Score** = Σ puntos de las reglas incumplidas, con tope `aud_score_tope`; el desglose suma exactamente los puntos brutos. **Nivel**: `CRITICO` ≥ `aud_nivel_critico_min`, `ALTO` ≥ `aud_nivel_alto_min`, `MEDIO` ≥ `aud_nivel_medio_min`, `BAJO` > 0, `SIN_HALLAZGOS` = 0.

**Régimen del contrato**: el de `v_contratos_std.regimen` (§20, NORMATIVA §7.2): `ESPECIAL_DESASTRE` (SNGRD, Ley 1523 art. 66, derecho privado), `URGENCIA_MANIFIESTA_DL1420` (urgencia del ámbito del sismo que el Decreto Legislativo 1420 da por comprobada), `URGENCIA_MANIFIESTA_ORDINARIA` (Ley 80 arts. 42-43: acto propio de urgencia y control fiscal) y `ORDINARIO`. En todos rigen los principios (CP arts. 209 y 267; Ley 80 art. 23), las inhabilidades, la publicación en SECOP II y el control fiscal. Las reglas que miden contra la línea base o los umbrales de C1-C4 (A3, A5-A10) solo miran contratos de urgencia (`es_urgencia`), la población con que se calibraron (ADR 0036).

**Tipo de regla**: `PROCEDIMIENTO_LEY80` (no suma en `ESPECIAL_DESASTRE` ni en `URGENCIA_MANIFIESTA_DL1420`; se registra con 0 puntos y el texto «se habría marcado en régimen ordinario»; A18 tampoco suma en `URGENCIA_MANIFIESTA_ORDINARIA`, que es causal legal de contratación directa), `PRINCIPIO`, `CONTRATISTA`, `CALIDAD_DATO`. **Aplicación**: `APLICA` (incumplimiento), `CONDICIONADA` (solo indicador, puntos bajos, nunca se presenta como incumplimiento), `PENDIENTE` (reservada, 0 puntos, sin fuente todavía). Los umbrales de las reglas de contratista (A15-A17, A22, A27, A28) se calibraron con los 15 mayores contratistas de la crisis (AUDITORIA_CRISIS.md). `puntos_ordinario` guarda lo que sumaría un análisis ingenuo que aplica la Ley 80 a todo.

| Regla | Nombre | Tipo | Aplicación | Condición | Umbral | Severidad | Puntos | Fuente legal |
|---|---|---|---|---|---|---|---|---|
| `A1` | Adición mayor al 50 % | `PROCEDIMIENTO_LEY80` | `APLICA` | adiciones acumuladas (Croma `secop_modifications_search`) / valor inicial > umbral | `aud_adicion_max` | `ALTA` | 20 | Ley 80 art. 40 par.; el DL 1420 de 2026 lo exceptúa con conexidad |
| `A2` | Facturado o pagado sobre el valor | `PRINCIPIO` | `CONDICIONADA` | facturado o pagado > valor publicado, sin una modificación leída que lo cubra | 0 | `MEDIA` | 10 | Ley 80 art. 23 (economía); invariantes de §2 vistas desde fuera |
| `A3` | Plazo de urgencia mayor a seis meses | `PROCEDIMIENTO_LEY80` | `CONDICIONADA` | plazo de un contrato de urgencia de la crisis > umbral (`aud_alcance_A3`, ADR 0025: antes marcaba al 10,3 % del universo) | `aud_plazo_max_dias` | `BAJA` | 5 | Ley 80 art. 42 (solo lo necesario para conjurar la crisis) [DISEÑO] |
| `A4` | Termina después de la vigencia del desastre | `PRINCIPIO` | `CONDICIONADA` | contrato de la crisis que termina después de la vigencia del desastre. Indicador: el decreto de retorno a la normalidad puede mantener las normas especiales durante la reconstrucción | `aud_vigencia_desastre_meses` | `MEDIA` | 15 | Ley 1523 art. 64 par. |
| `A5` | Objeto fuera de los rubros de respuesta | `PRINCIPIO` | `CONDICIONADA` | obra, suministro o compraventa con UNSPSC fuera de los rubros de respuesta (rubro sugerido `OTRO`). Informativa, 0 puntos: `OTRO` pesa 52,8 % del valor en la crisis y 51,8 % antes, no discrimina; 523 de sus 685 contratos eran prestación de servicios, que ya no cuenta (ADR 0013) | `unspsc_rubro` | `BAJA` | 0 | Ley 80 art. 42 [DISEÑO] |
| `A6` | Objeto sin mención de la emergencia | `PRINCIPIO` | `CONDICIONADA` | el objeto de un contrato de urgencia de la crisis no menciona ninguna emergencia (`aud_alcance_A6`, ADR 0025: antes marcaba al 23,2 % del universo, casi todo anterior al sismo). No suma si el contrato ya tiene A19 (es el mismo hecho) | `aud_objeto_palabras_emergencia` | `BAJA` | 5 | Ley 80 art. 42 [DISEÑO] |
| `A7` | Fraccionamiento | `PROCEDIMIENTO_LEY80` | `CONDICIONADA` | ≥ N contratos de la misma entidad al mismo proveedor en la ventana (C1) | `oc_fracc_min_contratos` | `BAJA` | 5 | Ley 1150 art. 2 [DISEÑO] |
| `A8` | Concentración en un proveedor | `CONTRATISTA` | `CONDICIONADA` | proveedor con más del umbral de la urgencia de una entidad en un año (C2) | `oc_concentracion` | `BAJA` | 5 | [DISEÑO], banderas rojas OCP |
| `A9` | Monto muy atípico para su UNSPSC | `PRINCIPIO` | `CONDICIONADA` | valor > el mayor entre `oc_monto_multiplo` × mediana y el p99 pre-crisis del mismo UNSPSC (o clase) | `oc_monto_multiplo` | `MEDIA` | 10 | Ley 80 art. 23 (economía) |
| `A10` | Monto alto para su UNSPSC | `PRINCIPIO` | `CONDICIONADA` | valor > percentil pre-crisis del mismo UNSPSC (o clase), sin llegar a A9 | `aud_monto_percentil` | `BAJA` | 5 | Ley 80 art. 23 (economía) |
| `A11` | Sanción o inhabilidad en firme | `CONTRATISTA` | `APLICA` | proveedor con inhabilidad o sanción **en firme**: multas e incumplimientos declarados en SECOP al NIT o a la cédula del representante legal (`secop_sanctions_search`), responsable fiscal en la Contraloría y antecedente disciplinario en la Procuraduría sobre la cédula del representante legal que trae RUES (o Supersociedades), que no se guarda en claro (ADR 0023). Una investigación abierta va por A20 | 0 | `CRITICA` | 60 | Ley 80 art. 8; Ley 1474 de 2011 |
| `A12` | Matrícula mercantil reciente | `CONTRATISTA` | `CONDICIONADA` | matrícula mercantil más nueva que el umbral a la fecha de firma | `aud_matricula_min_dias` | `MEDIA` | 10 | el DL 1420 admite proveedores nuevos |
| `A13` | Fecha o valor faltante | `CALIDAD_DATO` | `CONDICIONADA` | contrato de la crisis (`aud_alcance_A13`, ADR 0025: antes marcaba al 10,9 % del universo; la calidad del histórico la mide la consulta 17) sin fecha de firma o con valor $0 en SECOP | 0 | `BAJA` | 5 | Ley 1712 de 2014; Decreto 1082 (publicación) |
| `A14` | Precio unitario sobre la referencia | `PRINCIPIO` | `APLICA` | **por línea de compra, no por contrato** (`db/queries/41_a14_precio_unitario.sql`, tabla `hallazgos_precio`, no suma al score de un contrato: los contratos SECOP no traen ítems): precio de una orden de la TVEC de la crisis o de una línea de factura, llevado a la presentación del catálogo, > mínimo regional del Acuerdo Marco de Ayudas Humanitarias 2026 (CCE) × (1 + distribución máxima) × (1 + `amp_iva_max`) × `prima_emergencia`, con `sobreprecio_alerta` / `sobreprecio_bloqueo` (ampliación al final de §21, ADR 0015) | §4 | `MEDIA` | 0 | Ley 80 art. 23 (economía) |
| `A15` | Contrato desproporcionado a su experiencia | `CONTRATISTA` | `APLICA` | contrato de la crisis > umbral × su mayor contrato previo en SECOP (falta de experiencia) | `aud_experiencia_multiplo` | `MEDIA` | 15 | Ley 80 art. 23 (responsabilidad); Ley 1150 art. 5 (experiencia) |
| `A16` | Representante legal compartido | `CONTRATISTA` | `CONDICIONADA` | comparte representante legal (RUES, Supersociedades y SECOP) con otro proveedor o consorcio, o con otro contratista de la crisis un socio con participación ≥ `aud_socio_participacion_min` (Supersociedades; también si uno es socio del otro), el teléfono o el domicilio (SECOP y RUES). Uniones temporales y consorcios no entran en la comparación entre contratistas de la crisis: comparten por definición con sus integrantes (ADR 0023). Compartir representante no es inhabilidad: solo con coincidencia de proceso entre los vinculados (NORMATIVA §7.6 X3) sería un incumplimiento, y eso todavía no se mide. El RUB de beneficiario final no es consultable (Ley 2195 art. 13) | 0 | `MEDIA` | 10 | Ley 80 art. 8; Ley 1340 de 2009 (colusión) |
| `A17` | Contrato desproporcionado a su patrimonio | `CONTRATISTA` | `APLICA` | adjudicado en la crisis > umbral × patrimonio del último balance en RUES (el año de RUES es el de renovación: reporta el año fiscal anterior). **Evidencia vencida** (ADR 0025): si el balance cerró hace más de `aud_evidencia_vigencia_meses` respecto de la firma, la aplicación pasa a `EVIDENCIA_VENCIDA`, suma `aud_puntos_evidencia_vencida` y el texto lo dice con la fecha del balance | `aud_capacidad_multiplo` | `MEDIA` | 20 | Ley 1150 art. 5 (capacidad financiera) |
| `A18` | Contratación directa sobre la menor cuantía | `PROCEDIMIENTO_LEY80` | `APLICA` | contratación directa por encima de la mayor menor cuantía | `aud_menor_cuantia_max_smmlv` | `MEDIA` | 10 | Ley 1150 art. 2 (solo suma en régimen ordinario) |
| `A19` | Conexidad con el sismo no documentada en el objeto | `PRINCIPIO` | `CONDICIONADA` | contrato `URGENCIA_MANIFIESTA_DL1420` cuyo objeto no nombra el sismo (`crisis_estado = CANDIDATO`). La conexidad puede estar en los estudios previos, no solo en el objeto: es un indicador para revisarlos | `hist_crisis_patron` | `BAJA` | 5 | DL 1420 de 2026 (conexidad directa con el sismo) |
| `A20` | Investigación abierta | `CONTRATISTA` | `PENDIENTE` | antecedente o investigación abierta, no en firme | 0 | `PENDIENTE` | 0 | CP art. 29 (presunción de inocencia): solo informa |
| `A21` | Matrícula no renovada | `CONTRATISTA` | `APLICA` | matrícula mercantil cancelada o no renovada al año exigible **a la fecha de la firma** (ADR 0025; «ACTIVA, CONSTITUCIÓN POR TRASLADO» es activa). El año de la última renovación es un hecho que no vence; el estado de RUES sí: si la consulta está a más de `aud_evidencia_vigencia_meses` de la firma y la matrícula no estaba vencida por año, queda `EVIDENCIA_VENCIDA` | año exigible (31 de marzo) | `ALTA` | 30 | Código de Comercio arts. 19 y 33 |
| `A22` | Poco historial en SECOP | `CONTRATISTA` | `CONDICIONADA` | sin contratos en SECOP antes de la crisis o con menos del umbral de años entre su primer contrato y el decreto | `aud_experiencia_min_anios` | `BAJA` | 5 | el DL 1420 admite proveedores nuevos |
| `A23` | Proceso sin contrato publicado | `PRINCIPIO` | `CONDICIONADA` | **por proceso, no por contrato** (`db/queries/43_procesos_sin_contrato.sql`, no suma al score: el proceso no tiene contrato). Proceso de la crisis de una entidad del SNGRD o del fondo del sismo que espera contrato (compra o convenio), publicado hace al menos `aud_proceso_sin_contrato_dias`, sin contrato en SECOP II. Ampliación al final de §21 | `aud_proceso_sin_contrato_dias` | `MEDIA` | 0 | Ley 1150 art. 13 inc. 2; Decreto 1082, art. 2.2.1.1.1.7.1 (publicidad) |
| `A24` | Artículo 66 sin recursos del FNGRD | `PROCEDIMIENTO_LEY80` | `PENDIENTE` | régimen del art. 66 invocado sin recursos del FNGRD | 0 | `PENDIENTE` | 0 | Ley 1523 art. 66 |
| `A25` | Adición sin justificación publicada | `PRINCIPIO` | `PENDIENTE` | adición sin justificación publicada o sin conexidad | 0 | `PENDIENTE` | 0 | DL 1420 de 2026 |
| `A26` | Sin envío a la Contraloría | `PRINCIPIO` | `PENDIENTE` | contrato `URGENCIA_MANIFIESTA_ORDINARIA` sin constancia de envío a la Contraloría (el DL 1420 no exceptúa el control fiscal; aplica a los de urgencia ordinaria de la crisis) | 0 | `PENDIENTE` | 0 | Ley 80 art. 43 |
| `A27` | Contrato muy desproporcionado a su patrimonio | `CONTRATISTA` | `APLICA` | adjudicado en la crisis > umbral × patrimonio en RUES (reemplaza a A17 en el mismo contrato). Misma `EVIDENCIA_VENCIDA` que A17 (ADR 0025) | `aud_capacidad_multiplo_grave` | `ALTA` | 40 | Ley 1150 art. 5 (capacidad financiera) |
| `A28` | Proceso de insolvencia activo | `CONTRATISTA` | `CONDICIONADA` | proceso de insolvencia activo (reorganización o liquidación) según Supersociedades. Informativa: la reorganización no inhabilita para contratar | 0 | `BAJA` | 5 | Ley 1116 de 2006 |
| `A29` | Entidad con procesos sin contrato publicado | `PRINCIPIO` | `APLICA` | **por entidad, no por contrato** (`db/queries/36_publicidad_entidades.sql`, no suma al score de un contrato): de sus procesos de la crisis que esperan contrato y llevan al menos `aud_proceso_sin_contrato_dias` publicados, la fracción sin contrato en SECOP II supera el umbral; muestra la misma tasa antes de la crisis. Ampliación al final de §21 | `aud_publicidad_max_sin_contrato` | `ALTA` | 0 | Ley 1150 art. 13 inc. 2, mod. Ley 2195 art. 53 (publicidad) |
| `A30` | Urgencia usada para nómina de servicios | `PRINCIPIO` | `CONDICIONADA` | **por entidad, no por contrato** (`db/queries/37_urgencia_nomina_entidades.sql`, no suma al score de un contrato): el mes de la crisis con más contratos de prestación de servicios por urgencia supera el umbral × su promedio mensual previo y tiene al menos `aud_nomina_min_contratos_mes` | `aud_nomina_salto_min` | `MEDIA` | 0 | Ley 80 art. 42 (la urgencia es para conjurar la crisis) |
| `A31` | Contratista sin identificación | `CONTRATISTA` | `CONDICIONADA` | el `proveedor_id` del contrato de la crisis (`aud_alcance_A31`, ADR 0028) no es un identificador usable: ni un seudónimo `PN-` de persona natural (ADR 0024) ni un NIT o cédula de 5 o más dígitos (con o sin puntos, guion o DV), o son solo ceros: «No Definido», vacío, `000000000`. Sin identificador no se puede cruzar con RUES, sanciones ni historial: nadie puede verificar quién recibió el pago. Indicador, no prueba: el NIT puede estar en el contrato firmado y faltar solo en el dato abierto | 0 | `ALTA` | 30 | Ley 1712 de 2014 (transparencia activa de la contratación); Ley 80 art. 22 y Ley 1150 art. 6 (el contratista debe estar identificado y registrado) |
| `A32` | Persona natural con contrato de cuantía atípica | `CONTRATISTA` | `CONDICIONADA` | contrato de la crisis (`aud_alcance_A32`, ADR 0029) cuyo contratista es persona natural efectiva (ADR 0024) y cuyo valor es al menos `aud_pn_cuantia_min_cop`. Sus antecedentes en firme (sanciones SECOP, Contraloría, Procuraduría) se consultan por su documento y van a A11 sin publicarlo (ADR 0034); el texto de A32 dice si se consultaron. El texto dice el valor, los SMMLV, las veces la mediana de las personas naturales de la crisis y «razón para revisar: pedir la capacidad técnica y financiera»; nunca el documento ni el nombre. Indicador, no prueba: una persona puede ganar un contrato grande de forma legítima | `aud_pn_cuantia_min_cop` | `ALTA` | 20 | Ley 80 art. 5 y Ley 1150 art. 5 (capacidad del contratista y selección objetiva); CP art. 209 (principios de la función administrativa) |

| Parámetro | Valor |
|---|---|
| `aud_inicio_crisis` | `2026-08-10` (igual a `hist_crisis_desde`; lo usa `web/scripts/auditoria.ts`) |
| `aud_fecha_decreto_desastre` | `2026-08-11` (Decreto 1171 de 2026, declaratoria de desastre nacional) |
| `aud_vigencia_desastre_meses` | 12 (Ley 1523 art. 64 par.: desde el día siguiente al decreto) |
| `aud_prorroga_desastre_meses` | 12 (una sola prórroga por el mismo término) |
| `aud_plazo_max_dias` | 180 (seis meses, término de la calamidad pública) |
| `aud_adicion_max` | 0.50 (Ley 80 art. 40 par.) |
| `aud_monto_percentil` | 0.95 |
| `aud_matricula_min_dias` | 90 (mismo valor que `s1_dias` de §5, medido a la fecha de firma) |
| `aud_capacidad_multiplo` | 10 (adjudicado en la crisis frente al patrimonio; calibración preliminar con los 15 mayores contratistas). También es el umbral de ALERTA de S9 en la compuerta (§5), con `aud_puntos_A17` |
| `aud_capacidad_multiplo_grave` | 50 (también el umbral ALTA de S9 en la compuerta, §5, con `aud_puntos_A27`) |
| `aud_experiencia_multiplo` | 10 (con 5, el valor de `s4_multiplo` de la compuerta, disparaba en el 69 % de los 15 mayores; entre 8,5 y 41,6 hay un salto natural) |
| `aud_experiencia_min_anios` | 1 (años en SECOP desde el primer contrato hasta el decreto) |
| `aud_nomina_salto_min` | 10 (veces el promedio mensual previo de contratos de servicios por urgencia de la entidad; A30) |
| `aud_nomina_min_contratos_mes` | 20 (contratos en el mes, para no marcar saltos de 1 a 12) |
| `aud_nomina_base_meses` | 12 (meses antes de `aud_inicio_crisis` que forman la línea base de A30) |
| `aud_smmlv_cop` | 1.750.905 (SMMLV 2026, Decreto 1469 de 2025) |
| `aud_menor_cuantia_max_smmlv` | 1.000 (mayor menor cuantía, Ley 1150 art. 2) |
| `aud_objeto_palabras_emergencia` | `sism,sísm,terremot,emergencia,calamidad,desastre,urgencia,damnificad,afectad,albergue,humanitari,mitiga,riesgo` (raíces, sin distinguir mayúsculas) |
| `aud_objeto_palabras_sismo` | `sism,sísm,terremot,10 de agosto` (conexidad con el sismo en el texto de A1) |
| `aud_score_tope` | 100 |
| `aud_nivel_critico_min` / `aud_nivel_alto_min` / `aud_nivel_medio_min` | 60 / 40 / 20 |

### Ampliación (ADR 0015): experiencia con datos abiertos y A14 con el Acuerdo Marco

**A15 y A22 sin Croma.** Para el contratista de la crisis sin perfil de Croma, las dos reglas leen `proveedor_historial` (`db/ingesta_historial_proveedor.sh`): sus contratos en SECOP I y II antes de `hist_crisis_desde` en el SECOP Integrado de datos abiertos (`rpmr-utcd`), buscado por el NIT sin DV, con DV pegado, con guion y con puntos. Mismos umbrales (`aud_experiencia_multiplo`, `aud_experiencia_min_anios`). No cuentan los contratos en `hist_estados_sin_experiencia` ni los de valor ≥ `hist_valor_absurdo_cop` (ICSSA tiene uno previo de $957 mil M). El hallazgo lleva `fuente = SECOP_INTEGRADO_DATOS_ABIERTOS`. Si hay perfil de Croma, gana Croma. Validación contra los 20 perfiles de Croma: 19 dan la misma decisión en A15 y A22 (`db/queries/42_historial_vs_croma.sql`).

**A14 sale de reservada** (fila de la tabla de arriba). Grano: línea de una orden de la TVEC de la crisis o de una factura del libro, no contrato SECOP. Referencia: mínimo de la región del AMP en el departamento de la línea (108 techos, `db/precios/cce_amp_ayudas_2026_techos.json`, `precios_referencia.fuente = CCE_AMP_2026`). El precio se lleva a la presentación del catálogo (kg, g, ml, L, libra, paquetes) y se compara con la referencia × (1 + distribución máxima del departamento) × (1 + `amp_iva_max`) × `prima_emergencia`, con `sobreprecio_alerta` y `sobreprecio_bloqueo` de §4. No se evalúa una línea sin departamento o de un departamento sin región del AMP (región 2). Va a `hallazgos_precio`, no suma al score de un contrato.

**Topes del catálogo bajo el mercado (propuesta, no aplicada).** Tres `precio_techo` de `catalogo_items` están por debajo de la mediana de la TVEC antes de la crisis (`v_precio_referencia_item`, periodo `PRE_CRISIS`, región `NAL`). Con el tope actual, la compuerta retiene compras a precio de mercado. Propuesta: subirlos a la mediana con una versión nueva del catálogo. Subir un techo afloja un control, así que pide segunda firma (§16):

| Ítem | Techo actual | Mediana TVEC pre-crisis | Observaciones (proveedores) | Mediana / techo | Valor propuesto |
|---|---|---|---|---|---|
| `COLCHONETA` | 120.000 | 240.680 | 422 (15) | 2,01 | 240.000 |
| `KIT_PAUX` | 95.000 | 258.800 | 618 (27) | 2,72 | 258.000, o partir en tipo A y tipo B: p90/p50 = 3,66, mezcla kits distintos |
| `KIT_COCINA` | 210.000 | 587.990 | 28 (8) | 2,80 | 588.000 (muestra chica: revisar antes de firmar) |

### Ampliación (ADR 0023): reputación de los contratistas de la crisis

`db/reputacion.sh <presupuesto>` (llama a `web/scripts/auditoria.ts reputacion`) revisa a **todos** los contratistas de la crisis con NIT, de mayor a menor valor contratado en la crisis, y deja lo que leen A11, A12, A15-A17, A21, A22, A27 y A28. No hay reglas nuevas: las de la tabla de arriba ahora cubren a más contratistas.

1. **Base** (14 créditos por contratista, 4 si es unión temporal o consorcio): `secop/profile` (experiencia, ADR 0015), `secop/sanctions-search` del NIT, `supersociedades/insolvency-processes-search`, `supersociedades/filing-ownership` (socios y representante) y `rues/entity-by-nit` (matrícula, patrimonio, representantes).
2. **Antecedentes del representante legal** (21 créditos), con lo que sobre, en el mismo orden: `secop/sanctions-search`, `contraloria/fiscal-records` y `procuraduria/disciplinary-records` sobre su cédula.
3. **Evaluación** desde la caché (0 créditos). El que no completó la base queda `NO_AUDITADO`, visible; el detalle de S8 dice qué se consultó y qué no.

**Persona natural de A32 y corridas nombradas (ADR 0034).** `reputacion --pn` consulta antes que nada las sanciones SECOP, la Contraloría y la Procuraduría (21 créditos) de cada persona natural con contrato de A32, por su documento leído en el momento de SECOP datos abiertos. El resultado va a la tabla interna `pn_antecedentes` (seudónimo `PN-<hash>`, sin documento ni nombre) y alimenta A11. `--motivo reputacion-<nombre>` cuenta el gasto de la corrida sobre su motivo contra `aud_reputacion_corrida_presupuesto`. `--antecedentes procuraduria` limita la fase 2 a la Procuraduría. `--estimar` dice el costo sin llamar a Croma.

Cada llamada va a `croma_llamadas` con motivo `reputacion: …` (o el de la corrida nombrada). Ley 1581: cédulas, teléfonos y direcciones solo se comparan por hash; el hallazgo nombra el NIT del otro contratista y el tipo de vínculo, nunca a la persona ni el dato.

| Parámetro | Valor |
|---|---|
| `aud_reputacion_croma_presupuesto` | 5.000 (créditos de Croma para la reputación, sumando todas las corridas con motivo `reputacion`; aparte de `croma_creditos_tope_demo`, que es el tope de la demo en vivo, §11. Autorizado por el usuario el 13-dic-2026 con un saldo de unos 19.400) |
| `aud_reputacion_cache_ttl_horas` | 168 (siete días: una corrida del ciclo periódico no vuelve a pagar lo consultado esa semana; el TTL de datasets de la skill de Croma) |
| `aud_reputacion_corrida_presupuesto` | 15.000 (créditos de Croma de una corrida nombrada de la reputación, `reputacion --motivo reputacion-<nombre>`, contados en el ledger sobre ese motivo; ADR 0034. La corrida por defecto, motivo `reputacion: …`, sigue contra `aud_reputacion_croma_presupuesto`. El 13-dic-2026 el usuario autorizó 600 para `reputacion-pn-2026-12` y luego levantó el tope: cubrir todos los contratistas de la crisis aunque se acaben los créditos. 15.000 está por encima del saldo de la cuenta: el freno real es el 402 de Croma, terminal para el proceso) |
| `aud_socio_participacion_min` | 0.05 (participación desde la que un socio cuenta en A16; el mismo 5 % que define al beneficiario final en la Resolución DIAN 164 de 2021, Ley 2195 de 2022) |

### Ampliación (ADR 0035): reputación de los contratistas históricos

`web/scripts/auditoria.ts historico --presupuesto N [--hilos K] [--evaluar]` revisa a las empresas que solo firmaron antes del sismo o sin fecha (`crisis_estado` `PRE_CRISIS` y `SIN_FECHA`, ningún contrato de la crisis): las `aud_reputacion_historico_top_empresas` mayores por valor histórico, de mayor a menor, con el NIT sin guion ni puntos. Las que ya estaban auditadas o en `croma_cache` cuentan como cubiertas. Personas naturales no (Ley 1581). Ledger con motivo `reputacion-historico-2026-12`. Tope duro `aud_reputacion_historico_croma_presupuesto`, contado sobre el ledger con ese motivo en todas las corridas; cada proceso gasta lo menor entre `--presupuesto` y lo que queda. Antes de cada empresa se reserva su embudo completo (lo que aún pueden gastar las que están en curso cuenta); si no cabe, para ahí y el resto queda `NO_AUDITADO`, visible. También para en el primer 402.

1. **Embudo** por empresa: el de arriba completo, base y antecedentes del representante legal, antes de pasar a la siguiente.
2. **Evaluación** (`--evaluar`, 0 créditos): las empresas con base pasan por la misma evaluación, con S4, S5 y S6 en «no aplica» (miden la crisis).

| Parámetro | Valor |
|---|---|
| `aud_reputacion_historico_top_empresas` | 100 (las 100 empresas históricas de mayor valor; decisión del usuario del 13-dic-2026) |
| `aud_reputacion_historico_croma_presupuesto` | 10.000 (techo de seguridad en créditos de Croma para los contratistas históricos; decisión del usuario del 13-dic-2026, con un saldo de unos 13.400) |

### Calibración (ADR 0025): evidencia vencida y reglas ruidosas

**Evidencia vencida.** El patrimonio de RUES de A17/A27 es el del cierre del año fiscal anterior a la renovación (31 de diciembre). Un contrato firmado más de `aud_evidencia_vigencia_meses` después de ese cierre se compara con un balance que ya no lo describe. El hallazgo no se esconde: queda con `aplicacion = EVIDENCIA_VENCIDA`, la fecha del balance y «razón para revisar con un dato actual» en el texto, y suma `aud_puntos_evidencia_vencida`. El mismo trato recibe el estado de la matrícula de A21 cuando la consulta a RUES está a más de ese plazo de la firma.

**Alcance de las reglas ruidosas.** `aud_alcance_Axx = CRISIS` limita la regla a los contratos de la crisis. Una regla que marca a más de `aud_regla_ruidosa_pct` % de todo el universo puntuado no discrimina: `v_tasa_regla` la marca `ruidosa` y `/auditoria` muestra la tasa de cada regla. Se midió así antes de ADR 0025: A6 23,2 %, A13 10,9 %, A3 10,3 %.

| Parámetro | Valor |
|---|---|
| `aud_evidencia_vigencia_meses` | 24 (meses entre la fecha de la evidencia y la firma; con el balance 2024 de una renovación 2025, un contrato de octubre de 2026 está a 21 meses y vale; uno con balance 2013 está a más de 160) |
| `aud_puntos_evidencia_vencida` | 0 (puntos de un hallazgo de contratista con evidencia vencida; visible, no suma) |
| `aud_alcance_A3` | `CRISIS` (cualquier otro valor evalúa todo el universo) |
| `aud_alcance_A6` | `CRISIS` (idem) |
| `aud_alcance_A13` | `CRISIS` (idem) |
| `aud_alcance_A31` | `CRISIS` (idem, ADR 0028: de 17.290 contratos, 34 no traen identificador usable, 1 de ellos de la crisis (con ADR 0029, 4: tres uniones temporales y consorcios que SECOP llamaba persona natural); los 33 históricos suman $152.327 M y con 30 puntos 33 pasarían a MEDIO o más, uno a ALTO, frente a 5 en MEDIO antes del sismo) |
| `aud_alcance_A32` | `CRISIS` (ADR 0029: 9 de los 985 contratos de la crisis, 0,9 %, y 9 de los 621 contratos con valor de personas naturales, 1,4 % (ADR 0030); la mediana de ellas es $11.326.000. Fuera de la crisis no se mide) |
| `aud_pn_cuantia_min_cop` | 1.000.000.000 (piso de A32: $1.000 M, 571 SMMLV; sobre él quedan 9 contratos de persona natural, entre $1.001 M y $2.711 M, 7 de ellos en SIN_HALLAZGOS antes de A32; por debajo, el siguiente es de $823 M y los cinco que siguen son arriendos de inmuebles en Pereira, que una persona firma como arrendador) |
| `aud_regla_ruidosa_pct` | 10 (tasa de acierto, % de todo el universo puntuado, desde la que `v_tasa_regla` marca una regla como ruidosa) |

### Ampliación (ADR 0016): procesos contra contratos

A23 y A29 se miden sobre `v_procesos_std` (procesos de SECOP II `p6dx-8zbt` del SNGRD y del Fondo Milagro desde `hist_linea_base_desde`, §20), cruzados con `contratos_observados` por `id_portafolio`. Las transferencias (`hist_proceso_transferencia_patron`) se cuentan aparte: no terminan en un contrato con un particular. Ninguna de las dos suma al score de un contrato. El texto dice «razón para revisar» y «no encontramos el contrato electrónico»: puede estar como documento del proceso (NORMATIVA §7.8).

| Parámetro | Valor |
|---|---|
| `aud_proceso_sin_contrato_dias` | 30 (días desde la publicación del proceso; el rezago proceso → firma de 7.440 pares del histórico tiene p50 0, p90 4, p95 23 y p99 69 días) |
| `aud_publicidad_max_sin_contrato` | 0.50 (fracción de procesos vencidos sin contrato; antes de la crisis las entidades territoriales del SNGRD están entre 0,9 % y 10,8 %, la UNGRD en 25,9 %, la cuenta FNGRD de Fiduprevisora en 71,7 % y el FNGRD en 100 %) |

### Ciclo de auditoría (ADR 0022)

El ciclo (cron de Vercel `/api/cron/ciclo`, ADR 0032; `db/ciclo.sh` a mano) corre solo, cada cierto tiempo, las ingestas de datos abiertos, los agentes C1–C5, Croma para los contratistas nuevos y la corrida de auditoría con los parámetros vigentes; cada paso queda en `ciclo_corridas` y lo que cambió, en `v_auditoria_delta`. Croma: solo los contratistas con NIT de la crisis que nunca se auditaron ni tienen perfil en `croma_cache`, de mayor a menor valor, con el embudo `secop/profile` + `rues/entity-by-nit` (sin Procuraduría). No se empieza un contratista cuyo embudo no cabe en lo que queda del presupuesto. Lo que no entra queda `NO_AUDITADO` y se cuenta en el resumen. El tope de cuenta `croma_creditos_tope_demo` (§11) sigue rigiendo encima.

| Parámetro | Valor |
|---|---|
| `ciclo_croma_presupuesto` | 22 (créditos de Croma por ciclo: dos contratistas nuevos con perfil SECOP, 1, y RUES, 10. Con 0 el paso no llama a Croma) |

| Dato operativo | Valor |
|---|---|
| Frecuencia del ciclo | diaria, en dos entradas de `web/vercel.json`: `fase=ingesta` a las 11:17 UTC (06:17 en Bogotá, `17 11 * * *`) y `fase=auditoria` a las 12:17 UTC (`17 12 * * *`). En el plan Hobby cada una corre en cualquier minuto de su hora: la hora de diferencia mantiene el orden. También se lanza a mano: `GET /api/cron/ciclo?fase=todo` con el Bearer. Los datos abiertos de SECOP se actualizan una vez al día: correr más seguido no trae nada nuevo |
| Tope de la función (`maxDuration`) | 300 s (máximo del plan Hobby; en Pro se puede subir hasta 800 s) |
| Margen antes del tope | 45 s: un paso que no empieza antes de 300 − 45 s queda `OMITIDO` y corre en el ciclo siguiente |
| Ventana del turno | tope + 60 s: un ciclo sin cierre más viejo que eso ya no bloquea (la función murió a mitad) |
| Horas entre ciclos de la misma fase | 12: una fase que terminó OK hace menos no se repite (`YA_CORRIO`) salvo `forzar=1` |
| Lote del historial de proveedores | 40 NIT por consulta a rpmr-utcd, que no puede devolver 50.000 filas o más (se truncaría) |
| Duración medida (13-dic-2026, `next dev`) | `fase=ingesta` 67 s (carril más lento: procesos SECOP, 66–92 s); `fase=auditoria` 22 s; `fase=todo` 123 s. Detalle en ADR 0032 |

## 22. PQR a la Contraloría desde una anomalía

Decisión en [ADR 0012](adr/0012-pqr-a-la-contraloria.md). Desde una alerta o un `RECHAZO` del libro, el sistema arma el **borrador** de una petición, queja o denuncia (PQR) a la Contraloría: determinístico, con los datos del libro (emergencia, rubro, asignación, factura, proveedor por NIT y razón social, regla con su número y umbral de `parametros_vigentes` a la fecha del hecho, ids de los eventos como evidencia, enlace a la API pública y fundamento de [NORMATIVA.md](NORMATIVA.md) §7). **El sistema nunca radica nada**: un `SUPERVISOR` lo revisa y firma, una persona lo radica en el canal oficial ([FUENTES.md](FUENTES.md) §7) y registra el número de radicado. Estados `BORRADOR` → `FIRMADA` → `RADICADA`, o `DESCARTADA` con justificación (tabla `pqr` append-only, vista `pqr_vigentes`).

**Elegible**: una alerta con nivel ≥ `pqr_nivel_minimo` o un `RECHAZO` del libro (cuenta como `BLOQUEA`: la compuerta lo detuvo), cuya regla no esté en `pqr_reglas_excluidas`. Una sola PQR viva (no `DESCARTADA`) por anomalía.

| Parámetro | Valor |
|---|---|
| `pqr_nivel_minimo` | `BLOQUEA` (solo lo que retuvo o detuvo un movimiento; `ALERTA` e `INFO` no se reportan) |
| `pqr_reglas_excluidas` | `R1,P1` (control interno de roles y de parámetros: lo atiende la entidad, no es uso de recursos públicos) |
| `pqr_destinatario` | `Contraloría General de la República` (override por emergencia si los recursos son territoriales y van a una contraloría territorial) |
| `pqr_canal_url` | `https://denuncie.contraloria.gov.co:8443/sipar/` (SIPAR, canal oficial de denuncias de la CGR, verificado el 12-dic-2026, FUENTES §7) |

Son claves de texto: se cambian por emergencia con semilla o migración revisada, no desde `/parametros` (§16).

## 23. Publicación e indexación web

Configuración de presentación y despliegue, sin efecto sobre reglas de gasto ni filas de `parametros`. Decisión en [ADR 0019](adr/0019-indexacion-publica.md).

| Parámetro | Valor | Uso |
|---|---|---|
| `SITE_URL` | sin establecer | origen HTTP(S) definitivo, sin ruta, query, fragmento ni credenciales; usado para canónicas y sitemap |
| `seo_imagen_formato` | 1200 × 630 px, PNG | tarjeta Open Graph y Twitter, generada sin consultar datos del libro |

Indexación habilitada solo con `SITE_URL` no local y entorno de producción (`VERCEL_ENV=production` en Vercel; fuera de Vercel, `NODE_ENV=production`). Desarrollo, previews y despliegues sin dominio indican `noindex` y no publican URLs en el sitemap. Login, cola de borradores y respuestas de la API indican `noindex` también en producción. La API conserva su acceso público de solo lectura.

## 24. Mantenimiento open source

Configuración de desarrollo y automatización; no son filas de `parametros` ni reglas del gasto. Decisión en [ADR 0021](adr/0021-comunidad-open-source.md).

| Parámetro | Valor | Uso |
|---|---|---|
| `desarrollo_node_major` | 26 | versión de Node.js usada en CI y en las pruebas TypeScript ejecutadas directamente con Node |
| `desarrollo_pnpm` | 12.29.0 | versión fijada en `packageManager` de `web/` y `video/`, según ADR 0017 |
| `ci_timeout_minutos` | 15 | máximo por trabajo de CI |
| `lucide_react_version_verificada` | 1.91.0 | versión fijada, con excepción de antigüedad limitada a esa versión en web/pnpm-workspace.yaml |
| `dependabot_intervalo` | semanal | revisión de dependencias de web, video y GitHub Actions |
| `dependabot_prs_abiertos_por_ecosistema` | 5 | límite de propuestas de actualización simultáneas por entrada de configuración |

Las acciones de CI están fijadas por SHA en `.github/workflows/ci.yml`; Dependabot propone sus actualizaciones. CI usa permisos de lectura y no recibe secretos ni llama a servicios pagos. `test:unit` excluye los casos `en vivo:`; las pruebas de cola y SQL se conservan como integración separada. El mantenimiento no promete tiempos de respuesta ni fusión automática de actualizaciones.

Actualización revisada en [ADR 0022](adr/0022-actualizaciones-dependencias.md):

| Dependencia o ajuste | Valor verificado | Criterio |
|---|---|---|
| UI SDK core y react | 0.1.0-beta.25, ambos exactos | se actualizan juntos; no se edita Liquid Glass |
| Tailwind y su loader Turbopack | 4.3.5, ambos exactos | mantener compilador y loader alineados |
| Tipos Node | 26.6.12 | alineados con Node de CI |
| TypeScript | 6.0.3 | última versión dentro del rango admitido por el parser de lint |
| ESLint | 9.39.5 | última versión admitida por todos los plugins actuales; rama de mantenimiento marcada obsoleta por upstream |
| Playwright Core | 1.66.0 | última estable revisada; prueba de captura con Chrome |
| Hyperframes | 0.10.40 | ya era la última; excepción de antigüedad limitada a esa versión en video/pnpm-workspace.yaml |
| Viewport y escala de captura de prueba | 1280 × 720, escala 1.5 | mismo formato de capturar.ts; salida PNG 1920 × 1080 |

Las excepciones de antigüedad son especificaciones de paquete y versión exactas; no se desactiva el control para el resto del árbol ni se usa `trustLockfile`. Se pueden retirar una vez cumplida la ventana de maduración. Las versiones más nuevas de TypeScript y ESLint requieren ampliar primero el soporte de los plugins; no se ignoran peers para aparentar una actualización completa.

## 25. Paneles por actor (spec PNUD v2)

Decisión en [ADR 0037](adr/0037-plataforma-por-actor.md). Todo gasto sigue pasando por la compuerta: estos números deciden alertas, pruebas de identidad y sincronización, nunca abren cupo.

### Plantilla de rubros R01–R08

Pesos de cada escena `r08-*` que crea `db/escena_r08.sh` (copia en `web/scripts/escena_r08.ts`), no los globales de §1, y plantilla que carga `/tenant/rubros` (copia en `web/lib/rubros.ts`). Sin reserva: `rubro_reserva` vacío como override de esa emergencia.

| Código | Rubro | Subrubros | Peso de la emergencia |
|---|---|---|---|
| `R01` | Protección | Violencia basada en género, niñez, acción contra minas | 31 % |
| `R02` | Alimentación | Asistencia alimentaria en especie y bonos/efectivo, medios de vida, nutrición | 18 % |
| `R03` | Salud | Restablecimiento de servicios esenciales de salud | 17 % |
| `R04` | Agua y saneamiento (WASH) | Agua segura, saneamiento, residuos, insumos de higiene | 13 % |
| `R05` | Educación | Acceso a la escuela, adecuación de aulas, mobiliario y recursos pedagógicos | 9 % |
| `R06` | Albergues | Albergues temporales, apoyo a la renta, kits no alimentarios o de construcción | 6 % |
| `R07` | Coordinación | Acceso y movimiento seguro, calidad de la respuesta, actores locales | 4 % |
| `R08` | Asistencia monetaria | Efectivo multipropósito, transferencias sectoriales y cupones | 2 % |

La entidad validadora (COORDINADOR) puede crear rubros nuevos o cambiar los % desde `/tenant/rubros`: es una `REPROGRAMACION` con `rubros_nuevos` (códigos `A–Z 0–9 _`, 2 a 12), con motivo y la firma con PIN de un APROBADOR de otra entidad. Los % se convierten a ppm por mayor resto para que sumen exactamente 100 %. Un rubro existente no se borra (libro append-only): se deja en 0 %.

### Compra similar (Caso 2, alerta sin bloqueo)

Compara una solicitud de gasto con las compras de la misma entidad y la misma zona (municipio DANE) dentro de `sim_ventana_dias`. Puntaje 0–100 = 100 × (`sim_peso_unspsc` × UNSPSC + `sim_peso_objeto` × similitud del objeto + `sim_peso_items` × ítems iguales). UNSPSC: 1 si coincide la clase (6 dígitos), 0,5 si solo la familia (4), 0 si no. Objeto: coseno del embedding del catálogo si ambos lo tienen; si no, coseno de trigramas de caracteres. Ítems: Jaccard de los códigos de catálogo. Desde `sim_alerta_media`, alerta `SIMILAR` nivel `ALERTA`; desde `sim_alerta_alta`, nivel `ALERTA` con prioridad alta. El validador ve las dos compras lado a lado.

Un criterio que alguna de las dos compras no trae (un proyecto no tiene UNSPSC ni ítems) no cuenta como 0: su peso se reparte entre los criterios presentes, y la explicación lo dice. La comparación incluye los contratos SECOP de la misma entidad firmados en `sim_ventana_dias` (UNGRD, NIT 900478966; el PNUD no publica en SECOP). Esos contratos no se filtran por zona porque SECOP registra la sede de la entidad, no el lugar de ejecución.

El validador marca cada compra similar antes de aprobar: **complementaria** (justificada; la alerta pasa a `RESUELTA`) o **posible duplicidad** (la alerta queda abierta para revisión). En los dos casos la compra sigue: la marca no bloquea.

Los proyectos del kanban pasan por las mismas reglas. Al radicar se calcula el score del proveedor (se valida con Croma si todavía no está validado en la emergencia) y la compra similar contra los demás proyectos de la emergencia y el municipio. Al **aprobar**, el proyecto compromete el cupo en la compuerta (evento `ASIGNACION` en el libro): cupo, proveedor validado, máximo por asignación, S2/S4/S6, fraccionamiento y firmas. Si la compuerta rechaza, el proyecto no avanza.

Fraccionamiento: ≥ `sim_fracc_min_compras` compras similares (puntaje ≥ `sim_alerta_media`) del mismo proveedor en `sim_fracc_ventana_dias`, cada una en la banda `fracc_banda_debajo` bajo `fracc_umbral_cop` y con suma mayor que `fracc_umbral_cop` (§3) → alerta `SIMILAR_FRACC`.

| Parámetro | Valor |
|---|---|
| `sim_ventana_dias` | 90 |
| `sim_alerta_media` | 70 |
| `sim_alerta_alta` | 90 |
| `sim_peso_unspsc` | 0.30 |
| `sim_peso_objeto` | 0.40 |
| `sim_peso_items` | 0.30 |
| `sim_fracc_ventana_dias` | 30 |
| `sim_fracc_min_compras` | 3 |

### Factura: DIAN y posible duplicado con otro CUFE

| Regla | Nivel | Criterio |
|---|---|---|
| `DIAN` | 🔴 bloquea | el CUFE no existe en la DIAN (`dian/electronic-document` vía Croma; mock rotulado si `CROMA_MOCK=1`) |
| `D7` | 🟡 alerta | mismo NIT + mismo total + misma fecha que una factura aceptada, con otro CUFE |

### Antecedentes del proveedor y del donante

| Resultado (Croma) | Efecto |
|---|---|
| RUT suspendido o cancelado, sanción disciplinaria (Procuraduría), responsable fiscal (Contraloría), inhabilidad o sanción SECOP, coincidencia OFAC | 🔴 `NO_VALIDADO`: no se le asigna ni se concilia su donación |
| Antecedentes judiciales del representante legal (Policía) | 🟡 alerta; el validador decide con justificación |

### Registro de proveedores y contratistas

RUT y certificado de Cámara de Comercio son obligatorios. De los dos se extraen NIT, razón social, fecha de constitución (o de matrícula, o de inicio de actividad del RUT, la más antigua que aparezca), CIIU, domicilio y los terceros relacionados (representantes legales, suplentes, socios, junta directiva, revisor fiscal). NIT y fechas se leen literales del documento, nunca se infieren (§10).

| Regla | Efecto |
|---|---|
| Antigüedad ≤ `empresa_antiguedad_min_dias` | 🔴 `INVALIDA`: empresa demasiado joven para contratar en la emergencia |
| NIT del RUT distinto al de la Cámara | 🔴 `INVALIDA` |
| Bloqueo de antecedentes de la empresa o de cualquier tercero (tabla anterior) | 🔴 `INVALIDA` |
| Alerta de antecedentes o campo no encontrado en los anexos | 🟡 `CON_ALERTA`: decide un validador con justificación |
| Sin hallazgos | `EN_REVISION` hasta que un validador la habilita |

| Parámetro | Valor |
|---|---|
| `empresa_antiguedad_min_dias` | 365 |

### Ciudadanos y reportes

Una cuenta por cédula y una por celular (HMAC con sal del servidor). OTP de `otp_digitos` dígitos, vence en `otp_ttl_minutos` y acepta `otp_intentos_max` intentos. Una evidencia con fecha EXIF más vieja que `evidencia_exif_max_horas` antes del reporte, sin EXIF o con un SHA-256 ya usado queda marcada para revisión. Campaña coordinada: ≥ `reporte_campana_min_reportes` reportes sobre el mismo contrato en `reporte_campana_ventana_horas`, de cuentas con menos de `reporte_campana_cuentas_nuevas_dias` días **o** con textos de similitud ≥ `reporte_campana_similitud_texto` → alerta `CAMPANA` y los reportes quedan en revisión.

| Parámetro | Valor |
|---|---|
| `otp_ttl_minutos` | 10 |
| `otp_intentos_max` | 3 |
| `evidencia_exif_max_horas` | 72 |
| `reporte_campana_ventana_horas` | 24 |
| `reporte_campana_min_reportes` | 5 |
| `reporte_campana_cuentas_nuevas_dias` | 7 |
| `reporte_campana_similitud_texto` | 0.80 |

### Protección contra reportes malintencionados

Ver los proyectos y radicar una PQRS no exige cuenta. Aportar evidencia sí, y la cuenta es estricta:

1. **Identidad.** La cédula debe aparecer vigente en la Registraduría (sin estado de fallecida, cancelada o anulada) y el nombre escrito debe coincidir con el oficial que devuelve la Procuraduría: el primer nombre y el primer apellido presentes, y ninguna palabra que el oficial no tenga. Si alguna fuente no responde, no se crea la cuenta. Las dos consultas son de Croma; los cruces fallidos cuentan para el tope por red.
2. **Origen.** Como máximo `ciudadano_registros_ip_dia` cuentas (y otros tantos cruces fallidos) por red /24 en 24 h, y `ciudadano_cuentas_dispositivo` cuenta por dispositivo (cookie firmada de larga duración). Red y dispositivo se guardan como HMAC, nunca la IP.
3. **Evidencia.** Se guarda una sola vez, nombrada por su SHA-256 (write-once), y solo la ven las entidades revisoras. Marcas para el validador, que no bloquean: SHA-256 repetido, sin EXIF, EXIF viejo (`evidencia_exif_max_horas`), huellas de editores (Photoshop, Lightroom, GIMP, Snapseed, Canva…) o de IA generativa (C2PA `trainedAlgorithmicMedia`, Midjourney, DALL·E, Stable Diffusion, Firefly…), foto tomada antes del inicio del proyecto, o a más de `evidencia_distancia_max_km` km del centro del municipio (DIVIPOLA) según el EXIF o la geolocalización del navegador.
4. **Conflicto de interés.** Quien reporta figura como tercero (representante, socio, junta) del contratista señalado o de otra empresa inscrita, o presentó ofertas en procesos de SECOP donde también ofertó el señalado (Croma `secop/bidders-search`).
5. **Campañas.** A la regla de arriba se suma el origen: varios reportes desde el mismo dispositivo o la misma red cuentan como un solo evento.
6. **Hallazgo grave.** No se publica con una firma: hacen falta `hallazgo_grave_confirmaciones` validadores distintos o `hallazgo_grave_reportes_independientes` reportes del mismo proyecto de otros ciudadanos, otros dispositivos y otras redes.
7. **Reporte falso.** El validador puede descartarlo como falso; con `reportes_falsos_suspension` falsos la cuenta queda suspendida. El descarte se puede apelar ante segunda instancia (§26).
8. **Reputación.** El validador ve, sin la identidad, cuántos reportes de esa cuenta se confirmaron, se descartaron o fueron falsos.
9. **Inmutable.** Hora del servidor, radicado y hash encadenado; el señalado tiene derecho de respuesta sin saber quién reportó.

| Parámetro | Valor |
|---|---|
| `ciudadano_registros_ip_dia` | 3 |
| `ciudadano_cuentas_dispositivo` | 1 |
| `evidencia_distancia_max_km` | 25 |
| `reportes_falsos_suspension` | 1 |
| `hallazgo_grave_confirmaciones` | 2 |
| `hallazgo_grave_reportes_independientes` | 3 |

### PQRS ciudadanas

Sin cuenta, con CAPTCHA y tope por conexión; puede ser anónima. Va a una entidad con COORDINADOR (hoy PNUD y UNGRD), que la pasa a trámite, la responde de fondo o la traslada por competencia (Ley 1755 de 2015) dentro de `pqrs_plazo_dias` días hábiles contados desde el día siguiente a la radicación (lunes a viernes; no descuenta festivos). El contacto va solo a `personas_pii`. La respuesta se consulta con el radicado y un código que se muestra una sola vez al radicar.

| Parámetro | Valor |
|---|---|
| `pqrs_plazo_dias` | 15 |

### Presupuesto, sincronización y proyección

| Parámetro | Valor |
|---|---|
| `aprobaciones_cambio_presupuesto` | 2 |
| `sync_tolerancia_valor` | 1 % |
| `proyeccion_ventana_dias` | 7 |
| `proyeccion_alerta_dias` | 15 |
| `sync_valor_atipico_factor` | 3 |
| `sync_factura_dias` | 5 |
| `sync_validaciones_max` | 2 |
| `sync_solape_horas` | 24 |

Proyección de agotamiento: ritmo = Σ asignaciones del rubro en los últimos `proyeccion_ventana_dias` / días; días para agotar = disponible / ritmo. Es un aviso, no un bloqueo. Después de cada asignación (solicitud o proyecto aprobado), si los días para agotar son ≤ `proyeccion_alerta_dias`, alerta `AGOTAMIENTO` sobre el rubro (una por rubro y día).

Sincronización con las fuentes (`/tenant/sincronizacion`, `web/lib/sync.ts`). El servidor la corre sola cada `sync_intervalo_horas` (`web/instrumentation.ts`; en un despliegue sin proceso persistente, un cron externo llama `POST /api/sync`) y un SUPERVISOR puede correrla en el momento. Nunca escribe en el libro.

1. **Lectura**: datos abiertos de datos.gov.co, sin credenciales ni créditos: SECOP II contratos (`jbjy-vk9h`), SECOP I procesos (`f789-7hwg`) y órdenes de la Tienda Virtual del Estado (`rgxm-mmea`). Entra un contrato si es de una entidad de la emergencia (NIT de sus actores públicos, de las entidades de los validadores y de la UNGRD, o entidad con sede en un municipio afectado: los DANE de sus proyectos, solicitudes y necesidades, con nombre DIVIPOLA `gdxc-w37w`) **y** es de la emergencia (urgencia manifiesta, o el objeto nombra un municipio afectado o una palabra clave: emergencia, damnificado, inundación, albergue, humanitaria, calamidad, desastre, afectado, más las palabras del nombre de la emergencia). SECOP: firmados desde la declaratoria y actualizados desde la última corrida menos `sync_solape_horas`; Tienda Virtual: órdenes desde ese corte. Se guardan en `contratos_observados`. Si una fuente no responde, la corrida lo dice y cruza lo ya guardado de las mismas entidades.
2. **Solo lo nuevo**: cada contrato se evalúa una vez por huella (valor, facturado, pagado, estado); si SECOP lo actualiza, se vuelve a evaluar.
3. **Rubro**: el que la emergencia ya usa para esa clase UNSPSC; si no, el clasificador de `web/lib/secop/clasificar.ts` (prefijo UNSPSC y, si no alcanza, palabras del objeto), que lo traduce al rubro de la emergencia por su código o nombre. El hallazgo dice por qué.
4. **Cruce con el libro** por número de contrato (`id_secop`) y NIT: `OK` (verificado contra SECOP con fecha), `NO_REGISTRADO` (sin control previo: el proveedor queda `PENDIENTE` y no recibe asignaciones hasta aclarar), `FUERA_DE_RUBRO`, `RUBRO_MAL_ASIGNADO`, `SOBRECUPO` y `DIFERENCIA_VALOR` (|SECOP − libro| / libro > `sync_tolerancia_valor`).
5. **Otros hallazgos**: `VALOR_ATIPICO` (valor > `sync_valor_atipico_factor` × mediana de los contratos observados de la misma clase UNSPSC en `ventana_referencia_meses`, con al menos `n_min_mediana_local`), `ANTECEDENTES` (proveedor `NO_VALIDADO`, validado con alerta y señales S abiertas, o registro de empresa inválido o rechazado; si la plataforma no sabe nada de un proveedor con hallazgo, lo valida con Croma, hasta `sync_validaciones_max` por corrida), `FACTURADO_SIN_SOPORTE` (SECOP reporta más facturado que las facturas que la compuerta validó para esa asignación, por encima de `sync_tolerancia_valor` del valor) y `FACTURA_PENDIENTE` (factura cargada sin decisión de la compuerta o sin constancia de recibido después de `sync_factura_dias`).

Cada hallazgo es una fila en `sincronizaciones` y una alerta `SYNC_<resultado>` nivel `ALERTA` (nunca bloquea; id estable, una corrida no la duplica) con la fuente y el enlace al contrato. El validador (COORDINADOR) decide con justificación: registrar en la plataforma, escalar a la Contraloría o descartar (no es de la emergencia). El tablero público lista los contratos sin control previo.

### Configuración de la app (no son filas de `parametros`)

| Parámetro | Valor de demo | Uso |
|---|---|---|
| `otp_digitos` | 6 | longitud del código del SMS |
| `sync_intervalo_horas` | 6 | cada cuánto corre la sincronización (`SYNC_INTERVALO_HORAS` en `web/lib/sync.ts`); el programador del servidor revisa cada 15 min |
| `derecho_respuesta_plazo_horas` | 48 | después de este plazo la píldora y el reporte dicen «no respondió» |
| `pildora45_duracion_s` | 45 | duración del guion vertical de la spec v2 |
| `pildora45_cortes_s` | 3 · 15 · 30 · 38 | gancho → contexto → qué detectó → respuesta → estado y llamado |
| `tablero_refresco_s` | 15 | cada cuánto `/transparencia` vuelve a leer el libro |
| `escrituras_publicas_ip_por_minuto` | 10 | registros de proveedores y ciudadanos, pedidos de OTP y reportes sin sesión de rol, por IP (`web/lib/publico/limites.ts`) |
| `captcha_ttl_minutos` | 10 | vida del desafío CAPTCHA firmado |

## 26. Controles sobre validadores

Nadie se controla a sí mismo. Copia en `web/lib/proyectos/reglas.ts` (`CONTROLES`); son configuración de la app, no filas de `parametros`.

| Parámetro | Valor | Uso |
|---|---|---|
| `justificacion_min_caracteres` | 15 | toda decisión, excepción, apelación o auditoría exige justificación y evidencia |
| `firmas_excepcion` | 2 | pago rápido de un proyecto urgente: lo pide el validador y lo aprueba un APROBADOR de otra entidad |
| `firmas_desbloqueo` | 2 | un proyecto con bloqueo automático (cupo, rubro bloqueado, CUFE duplicado, sanciones) solo avanza con dos firmas de entidades distintas |
| `auditoria_muestra` | 10 % | casos cerrados que audita la Contraloría (solo lectura): los de menor SHA-256 del identificador |
| `patron_descarte_min_casos` | 3 | un validador que descarta todos los casos de un contratista (con al menos este número) genera alerta |
| `patron_limite_cupo` | 95 % | aprobar por al menos este % del disponible del rubro genera alerta |
| `horario_desde` · `horario_hasta` | 6 · 20 h | decidir fuera de esta franja (hora de Colombia, UTC−5) genera alerta |

- Asignación: al azar entre los validadores sin conflicto (REVISOR_COMPRAS o COORDINADOR) con menor carga abierta en el mismo rubro y municipio.
- Conflicto de interés: cédula del validador contra los vinculados de la empresa (Cámara de Comercio / RUES), SECOP y SIGEP (bloquean la asignación) y PEP (alerta).
- Registro de decisiones: append-only (`proyecto_eventos`), encadenado con SHA-256; la huella de cada día cerrado se publica en `huellas_diarias` con `emergencia_id = '_decisiones'`.
- Segunda instancia: el contratista (sobre su proyecto rechazado, bloqueado u observado) o el ciudadano (sobre su reporte descartado) apela ante Contraloría, Procuraduría o veeduría; resuelve el rol CONTROL. Si revoca, el caso vuelve a revisión con otro validador.
- Estadísticas públicas por validador con ID anónimo `V-XXXXX` (HMAC con el secreto de sesión).
- Separación de funciones: el paso a PAGO_AUTORIZADO lo hace solo el rol PAGADOR, y nunca el validador asignado, quien registró una decisión sobre el proyecto ni quien firmó su excepción de pago rápido. Cada intento queda como alerta R1.

## 27. Vigía de prensa

Una vez al día por emergencia (salvo las escenas de prueba generadas, de nombre «Escena de demo …»), después de `vigia_hora` (hora de Colombia), el programador del servidor (o `pnpm vigia:prensa <emergencia>`) contrasta los hallazgos objetivos del control previo con la prensa:

1. **Qué se busca.** Hasta `vigia_hallazgos_dia` hallazgos de los últimos `vigia_ventana_dias` días que nunca se buscaron: rechazos de la compuerta (salvo `pqr_reglas_excluidas`, §22), alertas abiertas de nivel `BLOQUEA` y reportes ciudadanos confirmados. Orden público, igual para todos: primero los graves (rechazo, alerta que bloquea, reporte `GRAVE`), después el monto más alto, después el más reciente.
2. **Cómo.** Claude (`pildora_modelo`, §19) con la herramienta de búsqueda web, hasta `vigia_busquedas_max` búsquedas por hallazgo, noticias de los últimos `vigia_noticias_dias` días. Recibe solo hechos del libro: emergencia, municipio, rubro, regla, monto y la razón social del proveedor si no es persona natural (Ley 1581). Nunca el texto libre de un ciudadano.
3. **Verificación.** Solo se guarda una noticia cuya URL apareció en los resultados de la búsqueda; las demás se descartan y se cuentan. Cada noticia queda clasificada como `MISMO_HECHO`, `MISMO_CONTRATISTA` o `CONTEXTO`. Cada búsqueda es una fila de `noticias_hallazgo` (append-only), haya o no noticias.
4. **Qué hace si la prensa respalda el hallazgo** (al menos una noticia `MISMO_HECHO` o `MISMO_CONTRATISTA`): abre una alerta `PRENSA` de nivel `ALERTA` a la entidad, con medio, fecha y título en el detalle y los enlaces en la evidencia. Si el hallazgo es reportable (§22), además prepara el borrador de PQR a la Contraloría con las noticias como anexo, citadas como contexto y no como prueba.
5. **Píldoras.** Deja en `BORRADOR` el resumen del día anterior (si hubo movimientos en el libro) y la píldora del rechazo más grave elegido. Las cifras siguen saliendo del libro (§19): las noticias no entran al guion.
6. **Nada sale solo.** La píldora la aprueba `COMUNICACIONES` y la PQR la firma un `SUPERVISOR` y la radica una persona en el canal oficial. La corrida del día queda en `vigia_corridas`; si falla se registra y no se reintenta hasta el día siguiente.

| Parámetro | Valor |
|---|---|
| `vigia_hallazgos_dia` | 3 |
| `vigia_ventana_dias` | 30 |
| `vigia_busquedas_max` | 5 |
| `vigia_noticias_dias` | 365 |
| `vigia_hora` | 6 |

## 28. Contratos de Bogotá para la ciudadanía

`/bogota` muestra en lenguaje sencillo **todos** los contratos que publican en SECOP II las entidades del Distrito, no solo los de emergencia ([ADR 0038](adr/0038-contratos-de-bogota-en-lenguaje-sencillo.md)). La ingesta (`db/ingesta/bogota_contratos.sql`, paso 13 del ciclo) usa datos abiertos y no gasta créditos de Croma.

| Parámetro | Valor |
|---|---|
| `bog_ventana_dias` | 180 |
| `bog_entidad_patron` | `distrit\|bogota\|alcaldia local\|desarrollo local\|subred integrada\|transmilenio\|idrd\|idep$\|uaecd\|idiger\|idipron\|caja de la vivienda popular\|canal capital\|jardin botanico jose celestino\|instituto de desarrollo urbano\|especial de servicios publicos\|rehabilitacion y mantenimiento vial\|gilberto alzate\|terminal de transporte\|cesantias y pensiones\|gestion administrativa y tecnica\|colegio\| ied$` |
| `bog_entidad_excluye_patron` | `cundinamarca\|inpec` |

- **Qué es una entidad del Distrito.** SECOP pone `departamento = Distrito Capital` también a la Nación y a la Gobernación de Cundinamarca, que solo tienen su sede en Bogotá. Entran las de `orden = Territorial` cuyo nombre (en minúsculas, sin tildes) cumple `bog_entidad_patron` y no `bog_entidad_excluye_patron`. Una entidad nueva con otro nombre no aparece hasta ampliar el patrón.
- **Localidad.** Es la alcaldía o el fondo de desarrollo local que firma. SECOP no dice en qué barrio se ejecuta lo que contratan las demás entidades.
- **Períodos de la página:** 30, 90 y 180 días; el último no puede pasar de `bog_ventana_dias`. 20 contratos por página.
- **Persona natural:** sin documento, nombre ni hash (§18). La cifra de contratos con personas cuenta los que SECOP registra así.
- **Valor:** lo firmado, no lo pagado. Incluye convenios entre entidades públicas, que pueden contar dos veces la misma plata.
