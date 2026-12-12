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
3. **Reducción:** primero se descuenta del `disponible` de la `RES` (reserva absorbe primero), luego se reparte proporcional a los pesos. Un tope **nunca** baja automáticamente por debajo de lo ya comprometido en una forma que libere compromisos: si `tope_nuevo < comprometido`, el rubro queda `SOBREGIRADO` y aparece en la lista de reprogramación (no se cancela nada solo).
4. **Adición:** se reparte por pesos; un rubro `BLOQUEADO` que recupera disponible se reabre solo y se registra el desbloqueo.
5. Todo recálculo es un movimiento en el libro con quién, cuándo y por qué → la línea de tiempo del cuadre se puede reproducir a cualquier fecha.

| Parámetro | Valor |
|---|---|
| `reserva_absorbe_reducciones_primero` | `true` |
| `umbral_alerta` | 0.80 |
| `umbral_critico` | 0.95 |
| `umbral_bloqueo` | 1.00 (uso ≥ este valor = `BLOQUEADO`) |
| `aprobaciones_critico` | 2 |
| `aprobaciones_reserva` | 2 |

## 3. Factura repetida

| Regla | Nivel | Criterio |
|---|---|---|
| D1 — CUFE repetido | 🔴 bloquea | mismo CUFE (código único de la factura electrónica DIAN) ya cargado |
| D2 — Número + NIT | 🔴 bloquea | mismo `nit_proveedor` + `numero_factura` |
| D3 — Archivo idéntico | 🔴 bloquea | mismo SHA-256 del PDF/XML |
| D4 — Casi duplicado | 🟡 alerta | mismo NIT, total dentro de ±1 %, fecha dentro de ±3 días, ≥ 80 % de ítems iguales |
| D5 — Fraccionamiento | 🟡 alerta | ≥ 3 facturas del mismo NIT en 7 días cuya suma supera el umbral de un proceso más exigente y cada una queda justo por debajo |

| Parámetro | Valor |
|---|---|
| `dup_tolerancia_total` | 1 % |
| `dup_ventana_dias` | 3 |
| `dup_similitud_items` | 0.80 |
| `fracc_ventana_dias` | 7 |
| `fracc_min_facturas` | 3 |

## 4. Sobreprecio

Se compara el **precio unitario** de cada ítem (normalizado a unidad y catálogo) contra una referencia.

**Referencia, en orden de preferencia:**
1. Mediana del mismo ítem en esta emergencia (si hay `n ≥ 5` observaciones).
2. Precio de referencia de SECOP I/II (vía Croma `secop/contracts-search`) para el ítem (últimos 12 meses, ajustado a la región si hay datos).
3. Precio techo cargado manualmente en el catálogo.

**Reglas:**

| Nivel | Criterio |
|---|---|
| 🟡 alerta | precio > referencia × 1.20 **o** z-robusto > 2 |
| 🔴 bloquea pago | precio > referencia × 1.50 **o** z-robusto > 3.5 |

`z_robusto = (precio − mediana) / (1.4826 × MAD)`

| Parámetro | Valor |
|---|---|
| `sobreprecio_alerta` | 1.20 |
| `sobreprecio_bloqueo` | 1.50 |
| `z_alerta` | 2.0 |
| `z_bloqueo` | 3.5 |
| `n_min_mediana_local` | 5 |
| `ventana_referencia_meses` | 12 |
| `prima_emergencia` | 1.10 (tolerancia extra aceptada por urgencia; se aplica a la referencia antes de comparar) |

Toda alerta muestra **el número**: "Carpa 4 personas a $1.850.000; mediana $980.000 (+89 %)". El jurado tiene que entender la alerta sin explicación.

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

| Score | Decisión |
|---|---|
| 0 – 29 | ✅ `VALIDADO` |
| 30 – 59 | 🟡 `VALIDADO_CON_ALERTA` (asignaciones requieren segunda aprobación) |
| ≥ 60 | 🔴 `NO_VALIDADO` (no se le puede asignar) |

### Inscripción tardía

La inscripción sigue abierta toda la emergencia; quien se inscribe tarde queda con un monto máximo menor por asignación.

| Parámetro | Valor |
|---|---|
| `s1_dias` / `s1_puntos` | 90 / 30 |
| `s2_puntos`, `s3_puntos`, `s4_puntos`, `s5_puntos`, `s6_puntos`, `s7_puntos`, `s8_puntos` | 20, 15, 15, 25, 10, 40, 100 |
| `s4_multiplo` | 5 (monto pedido > 5× su mayor contrato) |
| `s6_concentracion` | 0.30 |
| `score_alerta_min` / `score_no_validado_min` | 30 / 60 (el score se topa en 100) |
| `dias_inscripcion_temprana` | 30 (desde la declaratoria) |
| `monto_max_temprano` | 10 % del tope del rubro por asignación |
| `monto_max_tardio` | 3 % del tope del rubro por asignación |

## 6. Constancia de recibido

- Una factura sin constancia queda `PENDIENTE_SOPORTE`: **no cuenta como causado y no se puede pagar.**
- Constancia mínima: quién recibió, cuándo, dónde, cantidades recibidas, foto o firma.
- Si `cantidad_recibida < cantidad_facturada` → se causa solo lo recibido y se alerta la diferencia.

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
| `croma_monto_controles_completos` | 5 % del tope del rubro (por encima se consultan Contraloría y Procuraduría: +20 créditos) |

## 12. Convenciones del esquema (`db/schema.sql`)

Cada clave de este documento vive en la tabla `parametros` (append-only, versionada); `db/schema.sql` siembra los valores por defecto como versión 1 con `emergencia_id = '*'`. Cambiar un valor = insertar una fila con `version` mayor; una fila con `emergencia_id` propio gana sobre la global.

| Convención | Valor |
|---|---|
| `peso_inicial_<RUBRO>` | los porcentajes de §1 como razón (`peso_inicial_ALB = 0.25`) |
| `rubro_reserva` | `RES` (texto) |
| Escala de pesos en el libro | partes por millón: `1.000.000 = 100 %`; Σ pesos de toda `REPROGRAMACION` = 1.000.000 (lo exige un `CONSTRAINT`) |
| Rubro del evento de emergencia completa | `GLOBAL` (`ADICION`/`REDUCCION`) |
| Tope en COP | `floor(total_vigente × peso_ppm / 1.000.000)`; la suma de topes puede diferir del total en unos pocos pesos por redondeo |
| Rubro con tope 0 | uso = 100 % (`BLOQUEADO`); no es una división por cero |
| MAD = 0 | no hay z-robusto; se decide solo por razón contra la referencia |
