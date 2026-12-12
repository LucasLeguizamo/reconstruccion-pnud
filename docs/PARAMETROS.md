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
| `fracc_umbral_cop` | 20.000.000 (≈ USD 5.000, tope de micro-compra del PNUD; valor de demo, pendiente de calibrar) |
| `fracc_banda_debajo` | 0.30 («justo por debajo» = cada factura en [umbral × 0,70, umbral)) |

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
| `aprobaciones_proveedor_alerta` | 2 (firmas para asignar a un proveedor `VALIDADO_CON_ALERTA`) |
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

Corren sobre el índice de contratos de urgencia manifiesta de SECOP II (`contratos_observados`, observación externa de SPEC §1.2). **Solo alertan**: nunca bloquean ni crean eventos en el libro. Valores de demo, sin calibrar. Diseño en [AGENTES_CONTROL.md](AGENTES_CONTROL.md).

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
| `oc_fracc_min_contratos` | 3 |
| `oc_concentracion` | 0.30 |
| `oc_concentracion_min_contratos` | 5 |
| `oc_dup_ventana_dias` | 30 |
| `oc_dup_distancia_objeto` | 0.15 |
| `oc_monto_multiplo` | 5 |
| `oc_monto_min_n` | 10 |

El rubro sugerido de cada contrato sale del segmento UNSPSC (tabla `unspsc_rubro`, p. ej. 50 → ALI, 42/51/85 → SAL, 78/15 → LOG); lo que no mapea queda `OTRO`.

## 15. Jev: piloto de evaluación semántica (pendiente de implementar)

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

`TYPESAFE_MODEL` es configuración de despliegue fijada a un modelo disponible y registrada por evaluación. `TYPESAFE_API_KEY` es un secreto del proceso; nunca una fila de `parametros`. Sin modelo, key o umbrales de activación válidos no hay automatización. Si no puede estimarse el consumo antes de una llamada, no despachar en lugar de saltar el presupuesto; tokens en vuelo cuentan para el límite. El costo monetario se estima con tarifa y fecha verificadas al integrar, sin asumir precios permanentes.
