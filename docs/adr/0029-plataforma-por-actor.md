# ADR-0029: Paneles por actor sobre la misma compuerta (spec PNUD v2)

**Estado**: Aceptada (demo)
**Fecha**: 2026-12-12
**Relacionadas**: [0002](0002-roles-y-login.md) (roles; esta la amplía) · [0003](0003-lectura-publica-y-api-para-agentes.md) (lectura pública) · [0004](0004-pildoras-de-video-para-la-ciudadania.md) (píldoras de 8 s; esta agrega el guion de 45 s) · [0007](0007-ataques-a-la-compuerta.md) · [PARAMETROS.md](../PARAMETROS.md) §17, §25

## Contexto

La spec v2 del equipo (rutas `/tenant/*`, `/contractors`, `/providers`, `/transparencia`, `/ciudadano/*`) pide un panel por actor: validador (PNUD, UNGRD; Contraloría en solo lectura), contratista, proveedor, ciudadano (veeduría) y público sin login. Pide además rubros R01–R08 con otros pesos, donaciones con estados, cambios de presupuesto con doble aprobación **de otra entidad**, compra similar (Caso 2), sincronización con SECOP cada 6 h, huella diaria del libro y un guion de píldora de 45 s.

El repo ya resuelve el núcleo con una sola compuerta (`evaluar()`), un libro append-only y seis roles. Construir otro motor para los paneles nuevos dejaría dos verdades sobre el cupo.

## Decisión

**1. Los paneles nuevos son vistas y formularios sobre la misma compuerta.** Toda decisión sobre plata sigue pasando por `registrar()` → `evaluar()`. Ningún panel escribe en `eventos_libro` por su cuenta.

| Ruta de la spec | Qué hace | Escribe con |
|---|---|---|
| `/` | Portada: emergencias activas, accesos por rol, PQRS, píldoras | nada |
| `/tenant` | Ingreso de validadores (mismo login de PIN de ADR 0002) | sesión |
| `/tenant/panel` | Validar proveedores, rubros y topes, decidir solicitudes de gasto, alertas con justificación obligatoria, libro con huella | acciones existentes + `decidirSolicitud` |
| `/tenant/donaciones` | Donación = **actor** (CONTEXT.md). Anunciada → recibida → conciliada | `actores` (versión nueva) + `ADICION` por la compuerta al conciliar |
| `/tenant/presupuesto` | Adición, reducción, traslado y cambio de % con vista previa (`simular()`) | `ADICION`, `REDUCCION`, `REPROGRAMACION` |
| `/contractors` | Solicitud de gasto por rubro, comparar cotizaciones, asignar, factura + recibido, estado | `solicitudes_gasto` + `ASIGNACION`, `FACTURA`, `RECIBIDO` |
| `/providers` | Convocatorias abiertas por rubro, postularse con objeto y cotización | `postulaciones` |
| `/transparencia` | Cuadre, alertas, bloqueos, excepciones, línea de tiempo, CSV sin PII, huella diaria | nada |
| `/ciudadano/*` | Registro con OTP, reportes con evidencia, radicado + hash, seguimiento | `ciudadanos`, `reportes_ciudadanos` |

**2. Tres roles nuevos al final del `Enum8`** (solo metadatos, como en ADR 0004): `CONTRATISTA` (crea solicitudes de gasto y convierte una solicitud aprobada en `ASIGNACION`), `PROVEEDOR` (se postula; su `usuario_id` va atado a un NIT) y `CONTROL` (Contraloría: entra a `/tenant/panel` y no escribe). Validador = el conjunto de roles que ya existían, ahora con su **entidad**. Las acciones nuevas en `ACCION_ROL` (§17).

**3. La entidad de cada usuario es un dato append-only (`usuarios_entidad`).** La doble aprobación de un cambio de presupuesto exige un `APROBADOR` de **otra** entidad (regla `R1`, `aprobaciones_cambio_presupuesto`). La compuerta sigue exigiendo sus propias firmas; esto se suma, no las reemplaza.

**4. El ciudadano no es un usuario de `roles_asignados`.** Tiene su propia tabla, su propia cookie firmada y nunca escribe en el libro. Una cuenta por cédula y una por celular, comparadas por HMAC con sal del servidor (`SESION_SECRETO`): el documento y el celular no se guardan en claro fuera de `personas_pii`. OTP y CAPTCHA simulados en la demo, con la misma forma que tendrían reales.

**5. Reportes ciudadanos: entran `SIN_VERIFICAR` y el público solo ve los `CONFIRMADO`.** El contratista responde sin saber quién reportó. Cada reporte encadena su hash con el anterior de la emergencia.

**6. Croma con respaldo simulado, siempre rotulado.** Las consultas nuevas (DIAN CUFE, antecedentes, OFAC, `secop/bidders-search`) usan la misma caché y tope de créditos (`consultar()`). Si no hay credencial o la fuente no responde y `CROMA_MOCK=1`, responde `lib/croma/mock.ts` con `fuente_simulada = 1`, y la UI lo dice. Sin `CROMA_MOCK` falla cerrado, como la validación de proveedores existente.

**7. Compra similar (Caso 2) alerta y no bloquea.** Puntaje 0–100 = UNSPSC + similitud del objeto + ítems, con pesos de §25. Sin modelo de embeddings en la demo, el objeto se compara con coseno de trigramas de caracteres, y con el embedding de `catalogo_items` cuando hay uno. Las dos son deterministas y explicables.

**8. Huella diaria.** El hash encadenado se calcula sobre el libro ordenado `(ts, id)`. La huella del día es el último hash del día y se publica en `/transparencia`. Con ella se detecta cualquier reescritura posterior.

**9. Rubros R01–R08 por emergencia.** Son pesos de cada escena `r08-*` que crea `db/escena_r08.sh`, no los globales. Esa emergencia no tiene reserva (`rubro_reserva` vacío como override).

## Alternativas descartadas

| Alternativa | Por qué no |
|---|---|
| Un motor nuevo en Postgres/SQLite para los paneles | Dos fuentes del cupo. La compuerta y sus 67 chequeos ya cubren F1. |
| Que el contratista llame directo a `ASIGNACION` | Pierde la decisión del validador. Primero va la solicitud, el validador la aprueba y después la compuerta decide el cupo. |
| Guardar cédula y celular en claro para unicidad | Ley 1581. El HMAC alcanza para «ya existe una cuenta» sin poder recuperar el dato. |
| Mostrar reportes sin verificar al público | Expone a contratistas a campañas. El público ve hallazgos confirmados. |
| Mock silencioso de Croma | Un dato simulado que parece real contamina la auditoría. Todo mock lleva `fuente_simulada`. |

## Consecuencias

- La demo de la spec v2 corre sobre una escena `r08-*` con los mismos invariantes. El guion de PLAN §4 sigue igual sobre `escena-*`.
- Tablas nuevas, todas append-only o `ReplacingMergeTree(version)`: `usuarios_entidad`, `solicitudes_gasto`, `convocatorias`, `postulaciones`, `ciudadanos`, `reportes_ciudadanos`, `respuestas_reporte`, `sincronizaciones`, `huellas_diarias`.
- **Riesgo**: OTP, CAPTCHA y verificación de identidad son simulados. Producción: proveedor de SMS, CAPTCHA real y verificación con Registraduría.
- **Riesgo**: la sincronización con SECOP lee `contratos_observados` (ingesta existente). Las corridas cada 6 h necesitan un cron externo que llame `POST /api/sync`.
- **Pendiente**: el render MP4 del guion de 45 s (la plantilla de 8 s de ADR 0004 sigue siendo la única que se renderiza).
