# SPEC — Gasto de la emergencia con control previo

Reto PNUD · SIGOB, track Reconstrucción, GovTech Hackathon 2026 (12–13 dic, U. del Rosario).
Fuente: https://hack.usecroma.com/retos/gasto-de-la-emergencia

> **Pregunta:** ¿cómo poner en una misma plataforma el gasto de la emergencia de todos los actores, con reglas que se verifican **antes** de asignar recursos y no solo después?

Este documento manda sobre `PLAN.md` donde se contradigan. Los números viven en `PARAMETROS.md`.

---

## 0. Rúbrica real → dónde se gana cada punto

| Criterio | Peso | Qué tenemos que mostrar | Sección |
|---|---|---|---|
| Impacto público | 30 % | sobrecosto, proveedor atípico y factura duplicada **detenidos antes del giro**; cuadre por rubro al instante | §3 F3, §3 F5 |
| Solución técnica | 25 % | **cupo dinámico**: % de un total que cambia con cada compromiso; qué pasa con el rubro que queda por encima | §2 |
| Innovación | 20 % | la regla **impide** gastar; no es un tablero de lo ejecutado | §2, §4 |
| Viabilidad | 15 % | complementa SECOP; DIAN y RUES verificados vía Croma (el reto pedía al menos simularlos); todo cambio de topes auditable; Ley 1581 | §5 |
| Pitch | 10 % | video 1–1,5 min con el ciclo: proveedor → rubro → asignación → factura → recibido → alerta | §6 |

---

## 1. Stack (decisión)

| Pieza | Herramienta | Por qué |
|---|---|---|
| Base de datos | **ClickHouse Cloud** (patrocinador) | libro append-only, cuadre por rubro en una vista materializada, alertas en SQL (mediana, MAD, ventanas) sobre SECOP |
| App + API | **Next.js** (App Router, server actions), TypeScript, `@clickhouse/client` | interfaz y API de dominio; en Vercel, compuerta incluida ([ADR 0031](adr/0031-compuerta-en-varias-instancias.md)) |
| Agentes | **Eve de Vercel**, integrado con Next.js | raíz de auditoría, especialistas de extracción/comparabilidad y workflows; contratos y fases en [AGENTES.md](AGENTES.md). Implementación pendiente |
| Compuerta de cupo | cola en memoria por emergencia, **un solo proceso Node** | ClickHouse no tiene transacciones; serializar evita doble asignación. Ver §5 riesgo |
| IA | **Claude API** (`claude-sonnet-5-5`) con salida estructurada | extraer datos de RUT/cámara de comercio y facturas PDF/XML → JSON; normalizar ítem a catálogo |
| Evaluación semántica | **Jev de TypeSafe AI**, SDK server-only y modelo fijado al integrar | comparar atributos de líneas con evidencia; piloto en observación y revisión humana. Diseño aceptado, implementación pendiente: [JEV.md](JEV.md) |
| Similaridad de ítems | ClickHouse (`ngramDistance` / `cosineDistance` sobre embeddings) | no hace falta una vector DB aparte |
| UI | Tailwind v4 + shadcn con `--base ui-sdk` (UI SDK) + Liquid Glass UI | una sola base de primitivas; controles de vidrio en WebGL2 con fallback CSS; datos en componentes planos, que se leen bien proyectados |
| Deploy | **Vercel** (funciones en `iad1`, junto a ClickHouse us-east-1), o `next start` local + video de respaldo | la compuerta excluye entre instancias con un turno por emergencia en ClickHouse y revierte con eventos nuevos lo que pase el tope ([ADR 0031](adr/0031-compuerta-en-varias-instancias.md)); la durabilidad de Eve no sustituye esa exclusión ni la idempotencia contable |
| Datos públicos | **Croma API** (`https://api.croma.run`; la cuenta hoy tiene el plan gratuito, 1.500 créditos/mes) | SECOP I+II, proveedores, sanciones y RUES con una sola llave; ver §1.1 |
| DIAN (CUFE) | **Croma** `dian/electronic-document` (live, 10 cr.) | el reto asumía que había que simularla; Croma ya la expone. Mock solo de respaldo |
| Respaldo | datos.gov.co (Socrata, `jbjy-vk9h`) para precios; para proveedores, la caché `croma_cache` (sin mocks: §1.1 regla 5) | si se acaban los créditos o cae la red |
| Entrega | hack.usecroma.com: video, post LinkedIn/X, repo | plataforma del evento |

Descartado: vector DB aparte (ClickHouse ya hace similaridad), Postgres (solo si escalamos la compuerta), modelos opacos como sustituto de las reglas de alerta. Jev aporta recomendaciones semánticas por atributo; cálculos, umbrales y efectos operativos siguen políticas deterministas.

### 1.1 Croma: qué se usa y para qué

Todo `POST https://api.croma.run/co/{fuente}/{endpoint}/v1`, header `Authorization: Bearer $CROMA_API_KEY` (llave de **organización**, creada en platform.usecroma.com con el correo del registro al hackathon; nunca en el cliente).

Embudo y costos según la skill `croma` (repo `LucasLeguizamo/croma-skill`, `references/colombia-contratacion.md`). Costos leídos del OpenAPI: dataset = 1, live = 10.

| Orden | Endpoint | Cr. | Alimenta |
|---|---|---|---|
| 1 | `secop/profile` (`document`) | 1 | S3 sin contratos previos, S4 monto > 5× su mayor contrato, S5 dirección/teléfono/email/rep. legal compartidos, S8 sanciones SECOP. Sanción grave → se corta aquí |
| 2 | `funcion-publica-pep/person` (rep. legal) | 1 | contexto PEP (no suma puntos; se muestra) |
| 3 | `rues/entity-by-nit` (`document_number`) | 10 | S1 `registration_date`, S2 `ciiu_*`, S7 `registration_status` + `last_renewed_year` |
| 4 | `contraloria/fiscal-records` + `procuraduria/disciplinary-records` (rep. legal) | 10 + 10 | S8 antecedentes, solo si 1–3 no rechazaron y la asignación supera `croma_monto_controles_completos` |
| factura | `dian/electronic-document` (`cufe`, `document_number`) | 10 | CUFE válido, emisor, receptor, totales: **la DIAN deja de ser simulada** |
| ingesta | `secop/contracts-search` (`unspsc_code`, `year`, `department`, `per_page` 100) | 1 por página | `precios_referencia` para sobreprecio |

**Qué está implementado (12 dic):** la acción «validar proveedor» (`/proveedores`, rol `REVISOR_COMPRAS`) llama a los pasos **1 y 3** del embudo: `secop/profile` (1) y `rues/entity-by-nit` (10) = **11 créditos** por NIT nuevo, 0 si está en caché. Calcula S1, S3, S7 y S8 (PARAMETROS §5 «Cómo se evalúa hoy»); S2, S4, S5 y S6 quedan «no evaluada» con el motivo. Los pasos 2 (PEP) y 4 (Contraloría, Procuraduría) y la DIAN por CUFE **no están implementados**. Prueba real: Almacenes Éxito (NIT 890900608), 11 créditos, score 0 → `VALIDADO`; la segunda validación del mismo NIT salió de caché con 0 créditos.

**Reglas de integración:**
1. Un solo módulo `web/lib/croma/`: `cliente.ts` + `costs.json` copiados de la skill (fusión de llamadas, 402 terminal, reintentos de 429/5xx), `senales.ts` (puro, probado) y `proveedor.ts` (caché, tope, escritura). El resto de la app no conoce la API.
2. **Caché primero, en ClickHouse**: `croma_cache` (endpoint, request_hash, respuesta cruda, `as_of`, créditos, ts) con vigencia `croma_cache_ttl_horas`. Toda consulta, también las de caché y las fallidas, queda en `croma_llamadas`.
3. **Tope antes de llamar**: créditos gastados (`15_croma_creditos.sql`) + costo ≤ `croma_creditos_tope_demo`; si no, no llama y lo dice.
4. Cada señal guarda la fuente y el `as_of`: «Matrícula 1992-09-17: 12.380 días antes de la declaratoria (RUES vía Croma, al 2026-12-12)». Las disparadas se registran además como alertas S1–S8.
5. **Fallback explícito, sin mocks**: si Croma no responde, no hay llave, no hay créditos (402) o se pasaría el tope, la validación **no decide**: no escribe proveedor ni señales, el proveedor queda como estaba y la acción devuelve el motivo («rues/entity-by-nit: Croma sin créditos (402)…»). Una validación a medias o con datos simulados no da estado.
6. PII de las respuestas (rep. legal, teléfono, email, dirección) solo en `personas_pii` y `proveedores.direccion`; `croma_cache.response_json` es copia cruda marcada PII. Nada de eso sale por `/api/v1`.

**Presupuesto de créditos (1.500/mes, plan gratuito; tope de demo 1.000):** validar un proveedor real cuesta 11 (`secop/profile` 1 + RUES 10). 12 proveedores ≈ 132; precios 20 ítems × 6 regiones = 120. La DIAN solo con un CUFE real (consultar uno inventado gasta 10 y devuelve `found: false`). Ensayos sobre caché ≈ 0.

**Viabilidad (lo decimos en el pitch):** SECOP y RUES se verifican en vivo vía Croma al validar el proveedor; si Croma no responde, el sistema lo dice y no valida. DIAN por CUFE, PEP, Contraloría y Procuraduría son el siguiente paso (endpoints y costos ya identificados arriba).

---

## 1.2 Enfoque híbrido: observación automática y control previo

**Decisión de producto:** descubrir procesos y contratos sin exigir adopción de nuestra app; aplicar controles preventivos cuando la entidad use la compuerta desde la app o desde su sistema conectado a nuestra API.

| Modalidad | Entrada | Resultado | Límite |
|---|---|---|---|
| Observación externa | procesos y contratos públicos SECOP I/II, vía datos abiertos y Croma según cobertura verificada | descubrimiento, candidatos vinculados a la emergencia, comparación y alertas | no bloquea operaciones externas ni garantiza observarlas antes de la firma |
| Control integrado | solicitud de compra con líneas, proveedor, cantidades, destino y condiciones | evaluación previa de precio, proveedor y cupo; reserva o revisión/rechazo | requiere que el flujo de aprobación consulte nuestra API y respete su resultado |

**Fuentes iniciales:** SECOP II procesos (`p6dx-8zbt`) y contratos (`jbjy-vk9h`). El conector de procesos usa datos abiertos; no se asume que el endpoint de contratos de Croma cubra procesos precontractuales. SECOP I queda como extensión de cobertura. Los documentos y líneas se obtienen solo cuando están disponibles; el total de un contrato no se convierte artificialmente en precio unitario.

**Ingesta:** consultas periódicas por entidad, fechas, territorio y categoría; lectura paginada con orden estable, ventana solapada y deduplicación por fuente + identificador + versión/hash. Guardar publicación, fecha del dato, fecha de ingesta y última consulta exitosa. Los datos abiertos tienen actualización diaria según CCE; consultar más frecuentemente no elimina ese desfase. Mostrar cobertura y retraso, y permitir reintentos sin duplicar observaciones.

**Vinculación a una emergencia:** identificador explícito cuando exista; en su ausencia, reglas y un modelo de lenguaje proponen candidatos usando objeto, entidad, lugar de ejecución y fechas. Guardar evidencias y estado `CANDIDATO` / `CONFIRMADO` / `DESCARTADO`. El domicilio de la entidad no demuestra el lugar de ejecución. El revisor confirma los casos ambiguos.

**Separación contable:** importar un contrato no crea una `ADICION`, `ASIGNACION`, `FACTURA` ni `PAGO`. La observación externa vive fuera del libro; un responsable concilia y vincula IDs cuando corresponde, sin duplicar recursos ni interpretar el valor contratado como aporte a la bolsa. Privados y cooperantes necesitan registro voluntario o un conector autorizado: SECOP no representa todo su gasto.

**Contrato de integración a diseñar:** evaluar una solicitud identificada por clave de idempotencia y hash del contenido devuelve decisión, motivos, evidencia, versión de política y vigencia. Una evaluación favorable no reserva recursos por sí sola: la aprobación vuelve a validar precio y cupo y registra la reserva dentro de la cola por emergencia. Cambiar líneas, precio o condiciones invalida la evaluación anterior. La respuesta identifica claramente `OBSERVACION` o `CONTROL_INTEGRADO` y si existe capacidad efectiva de bloqueo.

El marco de precios y el papel del modelo están definidos en [CONTROL_PRECIOS.md](CONTROL_PRECIOS.md); los números configurables están en PARAMETROS §4 y §13.

### 1.3 Jev: evaluaciones semánticas en la auditoría

Decisión aceptada: incorporar Jev de TypeSafe AI para preguntas acotadas sobre evidencia, comenzando por equivalencia de líneas candidatas a comparables. [JEV.md](JEV.md) define arquitectura, módulos, contratos, eventos auditables, errores, evaluación y entrega incremental. Los parámetros propuestos viven en PARAMETROS §15; aún no están migrados ni calibrados.

El piloto es en modo observación: Jev recomienda y el auditor confirma; ninguna probabilidad activa bloqueos, reserva recursos o acredita cumplimiento. La ausencia de soporte exige revisión incluso con respuesta favorable. El motor de política de CONTROL_PRECIOS.md compone atributos y calidad de evidencia; la compuerta revalida cupo y condiciones al aprobar. La integración no está implementada y no se ha probado una key.

---

## 2. El punto difícil: cupo dinámico

### Definiciones

```
total_vigente   = Σ compromisos VERIFICADOS de todos los actores (públicos + privados + cooperantes)
tope_rubro      = total_vigente × peso_rubro
comprometido    = Σ asignaciones aprobadas del rubro
disponible      = tope_rubro − comprometido
```

"Un total que cambia con cada compromiso": cada vez que un actor compromete o retira recursos, entra un evento `ADICION` / `REDUCCION`; el total se mueve y **todos los topes se recalculan en el mismo instante**, porque el tope no se guarda: se deriva del libro.

### Algoritmo (función pura, testeable)

```
evaluar(estado, evento) -> {aceptado, eventos_a_registrar[], motivo}
```

| Evento | Regla |
|---|---|
| `ASIGNACION(rubro, monto, proveedor)` | rechaza si proveedor ≠ validado; si `monto > disponible`; si rubro ∈ {BLOQUEADO, SOBREGIRADO}; si `monto > monto_max_proveedor` (inscripción tardía); si rubro = RES sin 2 firmas |
| `ADICION(monto, actor)` | `total += monto`; cada rubro recibe `monto × peso base` (la reserva consumida por un recorte se recupera, ADR 0005); rubro que pasa de BLOQUEADO a disponible → evento `DESBLOQUEO` |
| `REDUCCION(monto, actor)` | primero se descuenta del disponible de `RES`; el resto se reparte por pesos; se emite `REPROGRAMACION` con los pesos nuevos. Si `tope_nuevo < comprometido` → rubro `SOBREGIRADO` |
| `REPROGRAMACION(pesos)` | Σ pesos = 100 %; ningún peso puede dejar un rubro con `tope < comprometido` salvo que se marque explícitamente; queda quién, cuándo, por qué |
| `LIBERACION(asignación, monto)` | solo saldo no facturado de la asignación; puede desbloquear el rubro |
| `ACEPTAR_SOBREGIRO(rubro)` | justificación + `aprobaciones_sobregiro` firmas; evento `SOBREGIRO` regla `ACEPTADO`; el rubro sigue bloqueado y sale de la cola |
| `FACTURA` | cuelga de una asignación existente del mismo NIT (inv. 4); Σ facturas ≤ asignado (inv. 2); D1 CUFE, D2 NIT + número y D3 SHA-256 contra las facturas aceptadas, decididos dentro de la cola; sobreprecio no rechaza: alerta y retiene el pago |
| `RECIBIDO` | constancia mínima de PARAMETROS §6; causa solo lo recibido, hasta lo facturado; una constancia por factura |
| `PAGO` | exige recibido y pagado ≤ causado (inv. 3); quien registró el recibido no paga (R1); precio > techo × `sobreprecio_bloqueo` retiene; alerta `BLOQUEA` abierta retiene |

### Qué pasa con el rubro por encima de su tope (`SOBREGIRADO`)

1. **No se cancela nada solo**: los compromisos ya firmados siguen (no se frena una compra urgente en curso).
2. Rubro bloqueado para asignaciones nuevas.
3. Aparece en la **cola de reprogramación** con la cifra exacta: "Salud: comprometido $420 M, tope $384 M → sobregiro $36 M".
4. El coordinador lo resuelve en un clic con una de tres salidas, todas registradas en el libro:
   - mover peso desde un rubro con disponible (reprogramación ágil),
   - liberar saldo de asignaciones no ejecutadas,
   - aceptar el sobregiro con justificación y doble firma.

### Pruebas obligatorias (invariantes)

Test de propiedades: secuencias aleatorias de eventos → después de cada uno, `comprometido ≤ tope` salvo rubros marcados SOBREGIRADO, `causado ≤ comprometido`, `pagado ≤ causado`, toda factura con una asignación. Más un test de concurrencia: 50 asignaciones simultáneas al mismo rubro nunca superan el tope.

---

## 3. Funcionalidades paso a paso (orden de construcción)

### F0 — Cimientos (~10 %)
1. ClickHouse Cloud arriba; esquema de `PLAN.md` §2 + tablas `actores` y `necesidades` (abajo).
2. App Next.js vacía conectada; `.env` con credenciales de ClickHouse, Anthropic y `CROMA_API_KEY`. Smoke test: una llamada a `secop/profile` (1 crédito).
3. Seed mínimo: 1 emergencia, 6 rubros, 3 actores.

### F1 — Libro y cupo dinámico (~30 %) · **no se recorta**
1. `eventos_libro` (MergeTree, append-only, `insert_deduplication_token = id`).
2. Función `evaluar()` de §2 + cola por emergencia. En el flujo integrado, exigir evaluación de precio vigente y resuelta según CONTROL_PRECIOS antes de reservar; repetir controles si cambia la solicitud. La cola cubre la revalidación de cupo y la reserva.
3. Vista materializada `mv_cuadre_rubro` (comprometido, causado, pagado por rubro) — el tope se calcula al leer: `total_vigente × peso`.
4. Rechazos también se insertan como `RECHAZO` con motivo.
5. Tests de invariantes y concurrencia.

### F2 — Actores, proveedores, factura y recibido (~20 %)
1. **Actores** (pieza 1): perfil, tipo (público/privado/ONG/cooperante), rol, compromiso con soporte. Público: soporte obligatorio (CDP o acto). Privado: voluntario; sin soporte = "anunciado", no suma al total vigente.
2. **Proveedor**: subir RUT/certificado → Claude extrae NIT, razón social, CIIU, fecha de matrícula, rep. legal, beneficiarios finales → RUES y SECOP vía Croma confirman (si fallan, no se valida y se dice por qué) → score (PARAMETROS §5) → `VALIDADO` / `CON_ALERTA` / `NO_VALIDADO`. Inscripción siempre abierta; la tardía tiene monto máximo menor.
3. **Factura**: subir XML/PDF → Claude extrae encabezado e ítems → DIAN vía Croma valida CUFE (caché por CUFE: la factura repetida no vuelve a cobrar) → reglas D1–D5 y sobreprecio **antes** de aceptar.
4. **Recibido**: quién, cuándo, dónde, cantidades, foto/firma. Sin recibido no hay causado ni pago.

### F3 — Alertas (~15 %)
1. Duplicados D1–D5 (PARAMETROS §3).
2. Control de precios por línea antes de reservar y al aceptar factura: comparables verificados, calidad de evidencia y revisión según CONTROL_PRECIOS; parámetros en PARAMETROS §4 y §13. En observación externa solo genera alertas.
3. Proveedor atípico S1–S8 (PARAMETROS §5).
4. **D6 — gasto duplicado entre actores** (deseable): mismo municipio + rubro + ítem por dos actores en la ventana → alerta (PARAMETROS §9). Base del "quién hace qué dónde" (3W).

### F4 — Datos y UI (~15 %)
1. Ingesta automática de procesos y contratos SECOP II según §1.2 → observaciones externas y candidatos a la emergencia. Extraer líneas documentadas para `precios_referencia`; conservar trazabilidad y caché. Una cabecera sin desglose no alimenta precios unitarios.
2. Semilla sintética con fraudes plantados conocidos (PARAMETROS §7).
3. Pantallas: Cuadre (home), Proveedor, Asignar, Factura+Recibido, Alertas, Auditoría (línea de tiempo del libro).

### F5 — Pitch y entrega (~10 %)
1. Guion de 90 s (§6), grabado.
2. Post LinkedIn/X con 1 GIF del bloqueo.
3. Subir a Croma: video, link del post, repo.
4. `jury-simulator` ≥ 4/5 en los 5 criterios.

### Esquema adicional

| Tabla | Columnas |
|---|---|
| `actores` | `id, nombre, tipo, nit, rol, compromiso_monto, soporte_url, verificado, ts` |
| `necesidades` | `id, emergencia_id, municipio_dane, rubro, item_catalogo, cantidad, fuente, ts` |
| `asignaciones` (vista sobre el libro) | `id, actor_id, rubro, proveedor_nit, municipio_dane, item_catalogo, cantidad, monto` |

---

## 4. Innovación: qué decimos que es nuevo

- **El tope no es un número guardado, es una consecuencia del libro**: cambia el total, cambian todos los topes, en el mismo evento.
- **Compuerta, no tablero**: el tablero de la Contraloría y el del Fondo Milagro muestran lo ejecutado; aquí la asignación que rompe una regla no existe.
- **Todos los actores en un libro**: los compromisos privados (> $1 billón por fuera del Estado) entran como actores voluntarios y suman al total sobre el que se calculan los topes.
- **Modelo de lenguaje para extraer, proponer equivalencias y explicar evidencias**; cálculos y decisiones en reglas versionadas. El modelo puede abstenerse y el revisor resuelve ambigüedades.
- **Observación sin adopción obligatoria**: SECOP alimenta vigilancia automática; la API permite insertar el control previo en los sistemas existentes.

---

## 5. Viabilidad

| Requisito | Cómo |
|---|---|
| Complementa SECOP | cada asignación pública guarda `id_secop` cuando exista; exportable con un identificador común del sismo (lo que hoy falta) |
| DIAN/RUES sin integración libre | RUES y SECOP vía Croma al validar el proveedor (implementado, §1.1); DIAN por CUFE vía Croma pendiente. Sin mocks: si Croma falla, la validación no decide y lo dice |
| Cambios auditables | libro append-only; cambio de topes = `REPROGRAMACION` con actor, motivo, ts; reconstrucción del cuadre a cualquier fecha |
| No frena compras urgentes | reprogramación en un clic; SOBREGIRADO no cancela lo firmado |
| Inscripción abierta | siempre; la tardía con monto máximo menor |
| Ley 1581 | datos personales (rep. legal, quien recibe) en tabla separada, visibles solo con rol; el tablero público agrega y no muestra personas |

**Concurrencia entre instancias** ([ADR 0031](adr/0031-compuerta-en-varias-instancias.md), que reemplaza la instancia única de [ADR 0027](adr/0027-instancia-unica-de-la-compuerta.md)): cola en memoria por emergencia dentro de cada instancia y turno con plazo en ClickHouse (`compuerta_turnos`) entre instancias; tras escribir una asignación se relee el rubro con consistencia fuerte y, si pasó el tope, se revierte con `LIBERACION` + `RECHAZO` `CONCURRENCIA` (append-only). Límite: 3 o 4 viajes a ClickHouse por operación; con mucho volumen por emergencia, el dueño del cupo pasa a Postgres o Redis.

---

## 6. Pitch (video 60–90 s)

Se graba sobre la escena de `db/escena.sh` (ver PLAN §4 para el estado inicial y los montos; todos ≤ el máximo por asignación). Una sola toma, cuadre en pantalla durante todo el video.

| Seg | Imagen | Voz | Regla que actúa |
|---|---|---|---|
| 0–10 | cifras: $58,29 billones, 84 % contratación directa | "En la pandemia, Providencia y La Guajira, el sobrecosto se vio cuando la plata ya se había girado." | |
| 10–20 | `/cuadre` de la escena: 6 rubros, `AGUA` en rojo, `SAL` en naranja | "Una plataforma, todos los actores. Ningún peso sale sin pasar la compuerta." | semáforo 80/95/100 % |
| 20–30 | asignación de 10 M a Albergue con `Albergues Andinos` (sin asignaciones previas: no pide firma por D5): aprobada, la barra sube | "Cupo disponible, proveedor validado: pasa." | invariante 1 |
| 30–45 | asignación de 30 M a Agua: **BLOQUEADO** en grande; el panel «Lo que el sistema detuvo» marca 1 | "Agua está al 100 %. La compuerta lo detiene y lo deja en el libro." | `CUPO` |
| 45–55 | asignación de 10 M a Albergue con `ARQHOSP SAS` (NIT 901655627): pide segunda firma, «historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27)»; firma `aprob1`; corte a `/auditoria`, tarjeta «Del histórico a la compuerta (S10)»: «19 de 897» (10 por nivel ALTO o más, 9 personas naturales solo por A32, ADR 0033) | "El historial también cuenta: un contrato crítico en SECOP exige segunda firma. Una razón para revisar, no una prueba." | S10 (ADR 0026) |
| 45–60 | recorte de 400 M: topes se recalculan, Reserva absorbe primero, **Salud SOBREGIRADO** con su monto | "Un actor retira 400 millones. Los topes se recalculan al instante; nada se cancela, pero Salud no puede asignar más." | reducción + `SOBREGIRO` |
| 60–72 | `/factura`: pagar FE-1100 sin recibido → 🔴 I3; cargar otra vez el CUFE de FE-1001 → 🔴 D1; pagar FE-1090, carpas a $1.850.000 con techo $980.000 → 🔴 «+89 %, pago retenido» | "Sin recibido no hay pago. Factura duplicada y sobreprecio, detenidos antes del giro." | I3, D1, sobreprecio |
| 72–85 | panel de detenidos por regla y monto; consulta ClickHouse en vivo (cuadre a fecha) | "Libro completo en ClickHouse: quién bloqueó qué, y el cuadre a cualquier fecha. Las alertas son SQL sobre datos públicos." | libro append-only |
| 85–90 | "Siguiente paso: lock distribuido e integración real con DIAN y RUES." / "Ningún peso sale sin pasar la compuerta." | cierre | |

Para que el video siga en 90 s con la escena S10 (45–55), la versión grabada (89,9 s) deja fuera la adición de 500 M con segunda firma y la escena del recibido; siguen en el guion en vivo (PLAN §4). Los segundos de la tabla son orientativos: la duración real la fija la narración de `video/componer.ts`.

Si falta el ciclo factura/pago al grabar, los segundos 60–72 se cubren con el panel de detenidos y `/observacion` (alertas externas, solo severidad alta) y el video queda en ~75 s.

---

---

## 7. Definición de terminado

- [ ] Invariantes y concurrencia con test en verde.
- [ ] Adición y reducción en vivo mueven todos los topes sin recargar.
- [ ] Cada alerta muestra su regla y su número.
- [ ] Extracción IA de una factura real de ejemplo con evidencia por campo y revisión de incertidumbre.
- [ ] Ingesta externa idempotente, con fecha de actualización y separación del libro.
- [ ] Demostrar observación externa que alerta y solicitud integrada que queda retenida por precio; nunca afirmar bloqueo externo.
- [ ] Comparación de precios reproducible y casos de aceptación de CONTROL_PRECIOS cubiertos antes de activar decisiones automáticas.
- [ ] Video ≤ 90 s, post publicado, entrega en Croma.
- [ ] `jury-simulator` ≥ 4/5 en los 5 criterios reales.
