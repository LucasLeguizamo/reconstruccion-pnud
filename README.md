# Reconstrucción: control previo del gasto de emergencias con ClickHouse

Proyecto open source bajo [licencia MIT](LICENSE) del hackathon PNUD × ClickHouse para el control previo del gasto de emergencias en Colombia. Incluye cupos por rubro, un libro auditable de movimientos y observación de contratos de urgencia manifiesta publicados en SECOP II. La app usa Next.js y TypeScript; las reglas y consultas se ejecutan sobre ClickHouse.

**Estado:** prototipo de hackathon con datos de demo identificados como sintéticos. La observación externa genera indicadores para revisión; no declara fraude ni bloquea contratos de SECOP. La integración operativa con entidades está propuesta.

**Explorar:** [instalación y demo](#cómo-correr-la-demo) · [arquitectura](docs/PLAN.md) · [reglas y parámetros](docs/PARAMETROS.md) · [API pública](web/public/llms.txt) · [SEO y publicación](docs/SEO.md) · [video de la demo](#video-de-la-demo).

**Participar:** [contribuir y probar sin credenciales](CONTRIBUTING.md) · [pedir ayuda](SUPPORT.md) · [código de conducta](CODE_OF_CONDUCT.md) · [seguridad y reportes privados](SECURITY.md) · [mantenimiento y decisiones](GOVERNANCE.md) · [avisos de terceros](THIRD_PARTY_NOTICES.md).

Versiones y compatibilidad: [inventario de dependencias](docs/DEPENDENCIAS.md), con la revisión del registro y los límites de actualización del toolchain.

Se aceptan contribuciones de documentación, accesibilidad, pruebas y código. Los errores y propuestas se reciben en [GitHub Issues](https://github.com/LucasLeguizamo/reconstruccion-pnud/issues/new/choose). El soporte es de mejor esfuerzo, sin plazo garantizado. El nombre del hackathon no implica aval institucional ni que esta demo esté lista para producción.

> **¿Cómo validar el gasto de una emergencia _antes_ de asignar los recursos, y no cuando el dinero ya se giró?**

Repo del hackathon: plan, parámetros, esquema ClickHouse con su verificación (`db/`), agentes de control sobre contratos de urgencia manifiesta y la app (`web/`).

`web/` y `video/` usan **pnpm 12** (fijado en `packageManager`; Corepack o pnpm ≥ 10 lo toman solo), como proyectos independientes y sin `.npmrc`: ver [ADR 0017](docs/adr/0017-pnpm.md).

```bash
db/apply.sh && db/ingesta_secop.sh && db/agentes/correr.sh   # esquema, índice SECOP, alertas
db/apply.sh pnud db/semilla_demo.sql                         # emergencia sismo-demo para /cuadre
bash db/test/verificar.sh                                    # 180 chequeos SQL en una base temporal
cd web && pnpm install && pnpm test && pnpm test:cola        # compuerta pura + 50 asignaciones simultáneas
pnpm dev                                                     # http://localhost:3000/cuadre (portada) y /observacion
```

## Cómo correr la demo

```bash
db/apply.sh                      # esquema y parámetros (idempotente)
db/escena.sh                     # crea escena-<fecha-hora>: emergencia nueva, no toca sismo-demo; imprime la URL
cd web && pnpm dev                # http://localhost:3000/cuadre?e=escena-<fecha-hora>
```

La escena deja `AGUA` BLOQUEADO, `SAL` CRITICO, `ALB` ALERTA y `RES` con saldo, con cada evento pasando por la compuerta. Entrá en `/login` como `coord1` (coordinador) con PIN `1234`; `aprob1` da la segunda firma (mismo PIN); `compras1`, `receptor1`, `pagador1` y `super1` completan los roles. Un recorte de 400 M deja `SAL` SOBREGIRADO. Cada ensayo se hace con otra escena (`db/escena.sh` otra vez, o `db/escena.sh mi-id`). El guion paso a paso está en [docs/PLAN.md §4](docs/PLAN.md). `SESION_SECRETO` debe estar en `.env` (ver abajo).

**Sesión (solo para escribir).** Leer es público; asignar, adicionar o recortar piden ingresar en `/login` (usuarios de demo de `roles_asignados`, PIN de demo `1234`). La cookie se firma con `SESION_SECRETO`: agregala al `.env` de la raíz (`SESION_SECRETO=$(openssl rand -hex 32)`); sin ella la app falla con un mensaje claro. Cada server action revisa el rol en `roles_vigentes` con `exigir()` (`web/lib/sesion.ts`); un rechazo por rol o por separación de funciones deja alerta `R1` y, donde el flujo ya registra rechazos, un `RECHAZO` con regla `R1` en el libro.

| Acción | Rol |
|---|---|
| asignar, adición, reducción, reprogramar, resolver sobregiro | `COORDINADOR` |
| segunda firma | `APROBADOR` (distinto del solicitante) |
| validar proveedor, cargar factura | `REVISOR_COMPRAS` |
| recibido | `RECEPTOR` |
| pago | `PAGADOR` (distinto de quien registró el recibido) |
| cambiar parámetros | `SUPERVISOR` |
| aprobar o rechazar una píldora | `COMUNICACIONES` (`comunica1`; distinto de quien la generó) |

El mapeo de acciones y permisos vive en `web/lib/permisos.ts` (`ACCION_ROL`); la autorización se verifica en el servidor, también en los flujos de factura, recibido y pago.

## Paneles por actor (spec v2, ADR 0037)

Validador, contratista, proveedor, ciudadano y público sobre **la misma compuerta**: ningún panel escribe en el libro por su cuenta. Decisión en [ADR 0037](docs/adr/0037-plataforma-por-actor.md); números en [PARAMETROS §25](docs/PARAMETROS.md); glosario en [CONTEXT](docs/CONTEXT.md).

| Ruta | Quién | Qué |
|---|---|---|
| `/` | todos | portada: emergencias activas, accesos por rol, PQRS y píldoras |
| `/transparencia` | público | cuadre tope / asignado / ejecutado / saldo, alertas, bloqueos, excepciones, línea de tiempo, donaciones, hallazgos confirmados, huella diaria y CSV sin PII. Se actualiza cada 15 s |
| `/tenant` → `/tenant/panel` | validadores (PNUD, UNGRD; Contraloría solo lectura) | proveedores y antecedentes, rubros y topes, solicitudes con compra similar lado a lado, alertas con justificación, reportes ciudadanos, bitácora y «sincronizar ahora» |
| `/tenant/presupuesto` | `COORDINADOR` + `APROBADOR` de otra entidad | adición, reducción, traslado y cambio de % con vista previa; ningún rubro queda bajo lo comprometido |
| `/tenant/donaciones` | `COORDINADOR` | anunciada → recibida (evidencia) → conciliada (donante validado + `ADICION` por la compuerta) |
| `/contractors` | `CONTRATISTA` | solicitud de gasto, cotizaciones, asignar por la compuerta, factura (CUFE en la DIAN) + recibido, derecho de respuesta |
| `/providers`, `/login/registro` | `PROVEEDOR` / empresas nuevas | convocatorias abiertas por rubro, postulación con cotización; registro con RUT y Cámara de Comercio |
| `/ciudadano/registro`, `/login`, `/reportes` | ciudadanía | cédula + celular únicos, OTP, CAPTCHA, Ley 1581; reporte con evidencia, EXIF, geolocalización, radicado y hash |
| `/pildoras/guion` | comunicaciones | guion de 45 s (gancho, contexto, hallazgo, respuesta, estado) para revisión humana |
| `POST /api/sync` | cron (`SYNC_TOKEN`) o `SUPERVISOR` | cruce con SECOP y huellas diarias |

```bash
db/apply.sh                       # esquema: tablas nuevas, roles CONTRATISTA/PROVEEDOR/CONTROL, usuarios demo, parámetros §25
db/escena_r08.sh                  # emergencia r08-<fecha-hora> con R01–R08; imprime las URL
CROMA_MOCK=1 npm --prefix web run dev
```

Variables nuevas en el `.env` de la raíz: `CROMA_MOCK=1` usa el respaldo **simulado y rotulado** de Croma (DIAN, antecedentes, OFAC) cuando no hay `CROMA_API_KEY` o la fuente no responde. Sin esa variable, la app falla cerrado. `SYNC_TOKEN` es el bearer del cron que llama `POST /api/sync` cada 6 h. Para la demo **sin conexión** hacen falta, además, ClickHouse local (`CLICKHOUSE_URL=http://localhost:8123`) y `CROMA_MOCK=1`.

**Usuarios de demo (PIN 1234)**: `coord1`, `aprob1`, `compras1`, `pagador1` y `super1` son de PNUD; `coord2`, `aprob2` y `receptor1` son de UNGRD. `control1` es de Contraloría (solo lectura). `contratista1` y `contratista2` son contratistas. `proveedor1` es Agua Vital y `proveedor2` es Suministros Express.

**Demo de 2 minutos** (escena `r08-*`):

1. **Validar proveedor.** `compras1` → `/tenant/panel?v=proveedores` → «Revisar» en *Logística Express Ya*: el RUT está suspendido, así que queda `NO_VALIDADO`. *Agua Vital* sigue `VALIDADO`.
2. **Aprobar.** `coord1` → «Solicitudes de gasto»: la de agua muestra **compra similar ALTA** lado a lado con la anterior (es una alerta, no bloquea). Aprobar la de agua y la de carpas, con justificación y evidencia.
3. **Asignar e intentar el sobrecupo.** `contratista1` → `/contractors` → «Asignar por la compuerta» en la de agua: se aprueba. En la de carpas: **BLOQUEADO por CUPO** (`R06` está lleno).
4. **Cargar soportes.** En la asignación de agua: factura `FE-2002`, un CUFE nuevo, 2.900 bolsas a $6.500, PDF de factura y constancia de recibido. Queda aceptada y causada.
5. **Factura duplicada o sobreprecio.** Repetir con el CUFE de `FE-2001` (lo imprime la escena): **D1 bloquea**. Con un precio de $9.750 se acepta, pero con **alerta de sobreprecio** que retiene el pago. Un CUFE con `NOEXISTE` lo **bloquea la DIAN**.
6. **Ver el cuadre.** `/transparencia`: el cuadre por rubro ya está actualizado, y cada bloqueo aparece con su regla y su monto.

### Píldoras para la ciudadanía (ADR 0004)

Videos verticales de 8 s, solo texto en pantalla, sobre lo que pasó con el dinero: un gasto detenido, un rubro sobregirado o reabierto, recursos que entraron o salieron, y un resumen diario. Claude redacta el texto; **las cifras salen del libro y nunca pasan por Claude**; una verificación rechaza el texto si trae números o nombres de proveedor. `COMUNICACIONES` aprueba antes de publicar.

**Hace falta `ANTHROPIC_API_KEY`** en el `.env` de la raíz (`ANTHROPIC_API_KEY=sk-ant-...`). Sin ella, «Generar píldora» y el script fallan con un mensaje que lo dice; el resto de la app no se ve afectado. Los tests usan un redactor falso y no la necesitan. El render usa la CLI de HyperFrames (`pnpm dlx hyperframes`, con Chrome y FFmpeg locales).

```bash
# Generar: botón «Generar píldora» en «Lo que el sistema detuvo» y en el libro de /cuadre (pide sesión), o:
cd web && pnpm pildoras:diario escena-<fecha-hora> [AAAA-MM-DD]   # resumen del día, como «sistema»
cd web && pnpm pildoras evento escena-<fecha-hora> <evento_id>     # un evento
cd web && pnpm pildoras muestra escena-<fecha-hora> 3               # solo prueba de la plantilla (sin Claude ni base)
cd web && pnpm pildoras voz prueba [mp4]                            # solo prueba de la voz (sin Claude ni base)
cd web && pnpm pildoras papel muestra [voz] [mp4]                   # diseño «periódico de papel»: un ejemplo por tipo de hecho
#   → web/public/pildoras/papel-muestra/*.html (con pnpm dev: /pildoras/papel-muestra/rechazo-cupo.html?t=6 muestra el segundo 6; ?play la reproduce)
```

**Voz en off (opcional, ADR 0036).** Con `ELEVENLABS_API_KEY` (y `ELEVENLABS_VOICE_ID`, una voz en español de la Voice Library) en el `.env` de la raíz, cada píldora sale narrada: titular, la cifra **dicha en palabras por el código** (nunca dígitos al modelo de voz), la regla y la frase, y el video dura lo que la voz. El video abre con un **hook**: Claude propone tres, con el hueco `{CIFRA}` que llena el código, y se usa el primero que pasa la verificación (ADR 0036). Sin la key, las píldoras salen mudas como antes; si ElevenLabs falla, la píldora sale muda y el aviso lo dice. Config: PARAMETROS §19.

**Píldoras desde SECOP (ADR 0036).** Contratos reales de urgencia manifiesta (después de `db/ingesta_secop.sh` y `db/agentes/correr.sh`): `node --experimental-strip-types scripts/pildoras.ts secop senales` lista las señales C1–C5 sin píldora, `… secop <id_señal>` genera una y `… secop panorama [AAAA-MM-DD]` resume lo contratado en los últimos 30 días. Muestran la entidad pública, nunca al proveedor, y dicen en claro que una señal no es una prueba.

**Vigía (ADR 0036).** `node --experimental-strip-types scripts/vigia.ts` corre una ronda: genera como BORRADOR las píldoras de hechos nuevos del libro, señales de SECOP, el resumen del día y el panorama, con topes por ronda. `--cada 15` lo deja corriendo, `--seco` muestra qué haría sin gastar llamadas y `--demo` hace una ronda sintética y deja el resultado en `web/public/pildoras/vigia-demo/index.html`. `--prueba [base]` lee los hechos reales de la app y escribe las píldoras en otra base (por defecto `pnud_prueba`, crea la tabla si falta), una de cada formato, con HTML en `web/public/pildoras/prueba/`; sin `ANTHROPIC_API_KEY` usa textos fijos. Para ver esa cola: `PNUD_DB=pnud_prueba npm run dev` y entrar a `/pildoras/cola`. Con `--mp4` graba además cada borrador como MP4 (HyperFrames necesita Node ≥ 22.19, Chrome y FFmpeg; ≈ 2 min por video) y con `--regrabar` vuelve a grabar los que ya tenían video. La música y los efectos se generan con `node scripts/sonidos.ts` (sintetizados, sin licencias).

Aprobar: `/pildoras/cola` con `comunica1` (PIN 1234). Publicado: `/pildoras` (ver y descargar) y `/api/v1/pildoras`. Los MP4 quedan en `web/public/pildoras/` (ignorado por git); en producción, Vercel Blob (ver ADR 0004). Formato y modelo: PARAMETROS §19.

## Desplegar en Vercel

La app entera corre en Vercel, compuerta en vivo incluida. En cada instancia, una cola en memoria ordena los pedidos. Entre instancias (funciones, despliegues viejos y nuevos vivos a la vez), los excluye un turno por emergencia en ClickHouse (`compuerta_turnos`). Además, después de escribir una asignación la compuerta relee el rubro. Si otra escritura pasó el tope, la revierte con eventos nuevos (`LIBERACION` + `RECHAZO` `CONCURRENCIA`). Decisión en [ADR 0031](docs/adr/0031-compuerta-en-varias-instancias.md); plazos en PARAMETROS §2 «Concurrencia de la compuerta».

**Proyecto.**

- Importá el repo con **Root Directory = `web`**. Framework: Next.js. Install: `pnpm install`. Node 24 o 26. Con la CLI, `vercel link`, `vercel build` y `vercel deploy` se corren desde la raíz del repo, no desde `web/`.
- Dejá activa «Include files outside the root directory» (viene activa por defecto). La app lee las consultas de `db/queries/*.sql`, y `next.config.ts` las incluye en cada función (`outputFileTracingIncludes`).
- `web/vercel.json` fija:
  - la región `iad1`, junto a ClickHouse Cloud en AWS us-east-1: cada operación de la compuerta hace 4 o 5 viajes a la base;
  - `maxDuration` de 60 s en las páginas, que es donde corren las server actions de la compuerta. Cubre la espera máxima del turno, 45 s, más la operación;
  - 30 s en `/api/v1`, cuyas consultas se cortan a los 10 s.

  Los crons los agrega su propia ruta (`/api/cron/*`).
- Antes del primer despliegue, aplicá el esquema a la base: `db/apply.sh pnud`. Crea `compuerta_turnos`.

**Variables de entorno** (Settings → Environment Variables; las mismas del `.env` de la raíz):

| Variable | Obligatoria | Para qué |
|---|---|---|
| `CLICKHOUSE_URL`, `CLICKHOUSE_USER`, `CLICKHOUSE_PASSWORD` | sí | la base (libro, cuadre, auditoría, turnos). Usá un usuario con escritura en `pnud` |
| `PNUD_DB` | no (`pnud`) | base de ClickHouse que lee y escribe la app |
| `SESION_SECRETO` | sí, para escribir | firma de la cookie de sesión (`openssl rand -hex 32`). Sin ella, leer funciona y escribir falla con el motivo |
| `CROMA_API_KEY` | para validar proveedores | Croma (RUES, antecedentes) desde `/proveedores`. El tope de créditos sale de `parametros` (`croma_creditos_tope_demo`) |
| `CROMA_BUDGET` | no | tope de créditos de Croma por instancia, además del de `parametros` |
| `ANTHROPIC_API_KEY` | para píldoras | redacción de la píldora con Claude |
| `CRON_SECRET` | sí, si hay crons | Vercel lo manda como `Authorization: Bearer …` a las rutas de cron; la ruta rechaza cualquier otro pedido |
| `SITE_URL` | no | origen canónico; con `VERCEL_ENV=production` habilita la indexación (ADR 0019) |
| `TYPESAFE_API_KEY` (o `JEV_KEY`), `TYPESAFE_MODEL`, `JEV_PROVEEDOR`, `SUBQ_API_KEY` (o `SUBQ_KEY`), `SUBQ_MODEL` | no | Jev y SubQ. Hoy solo los usan los scripts (`pnpm jev:evaluar`), no las rutas |

`VERCEL`, `VERCEL_ENV` y `NODE_ENV` los pone Vercel. La app no usa AI Gateway ni ElevenLabs. Eve está diseñado ([AGENTES.md](docs/AGENTES.md)) pero no implementado, así que no hay runtime de Eve que desplegar.

**Lo que no corre en una función y cómo queda.**

- **Render de píldoras.** Necesita Chrome, `pnpm dlx` y disco persistente. En Vercel, «Generar píldora» responde `RENDER` antes de llamar a Claude. Se generan con `pnpm pildoras` en un equipo con disco y el MP4 va a Vercel Blob (ADR 0004).
- **Caché de Croma en disco.** La app no la usa: `web/lib/croma/proveedor.ts` guarda en `croma_cache` de ClickHouse.
- **Límite de pedidos de `/api/v1`.** Se cuenta en memoria por instancia. En producción va el Vercel Firewall (PARAMETROS §18).

**Plan de Vercel.**

- Hobby alcanza para la app: 300 s de duración, una región, `iad1`. Pero solo admite crons diarios.
- Un cron más frecuente, varias regiones o más de 300 s piden Pro.
- La compuerta no usa Vercel Queues ni Workflow, así que no depende de sus betas.

## PQR a la Contraloría

Desde una anomalía (un `RECHAZO` en «Lo que el sistema detuvo» de `/cuadre`, o una alerta que retiene un pago en `/factura`), el botón «Preparar PQR a la Contraloría» arma el borrador de la denuncia con los datos del libro: regla, número, umbral y parámetros vigentes, eventos como evidencia, enlace a la API y fundamento legal (NORMATIVA §8). **El sistema no envía nada**: en `/pqr` un `SUPERVISOR` (`super1`, PIN 1234) que no originó la anomalía firma, se copia el texto y una persona lo radica en SIPAR (FUENTES §7) y registra el radicado. Público: `/api/v1/pqr` (firmadas y radicadas). ADR 0012, PARAMETROS §22.

## Tesis en una línea

Un **libro de compromisos** donde ningún peso sale sin pasar por una compuerta: proveedor validado → cupo del rubro disponible → reserva. Factura y pago solo existen colgados de una reserva previa. ClickHouse guarda cada movimiento y calcula el cuadre de cada rubro en tiempo real.

**Enfoque híbrido:** descubrimos procesos y contratos públicos automáticamente; las entidades pueden aplicar el control previo desde nuestra app o mediante una API en sus sistemas. El modelo ayuda a extraer y comparar; las decisiones siguen reglas y evidencia. Ver [SPEC §1.2](docs/SPEC.md) y [marco de precios](docs/CONTROL_PRECIOS.md).

**Decisión de IA:** incorporar Jev de TypeSafe AI para evaluaciones semánticas acotadas. El primer piloto será comparabilidad de precios en modo observación, con revisión humana. Arquitectura, contratos, persistencia y fases en [diseño de Jev](docs/JEV.md). Arnés de evaluación listo (`pnpm jev:evaluar` desde `web/`); integración en la app pendiente.

**Agentes del producto:** usar Eve de Vercel con Next.js para ejecutar el asistente de auditoría, especialistas y workflows. Roles, permisos, contratos y plan del MVP en [spec de agentes](docs/AGENTES.md). Jev conserva la evaluación semántica; el presupuesto sigue bajo reglas deterministas. Implementación pendiente.

## Rúbrica del reto (pesos oficiales)

| Criterio | Peso | Qué hay que demostrar | Dónde |
|---|---|---|---|
| Impacto público | 30 % | sobrecosto, proveedor atípico y factura duplicada detenidos **antes del giro**; cuadre por rubro al instante | [`docs/SPEC.md`](docs/SPEC.md) §3 · `fraud-detector` |
| Solución técnica | 25 % | **cupo dinámico**: % de un total que cambia con cada compromiso; qué pasa con el rubro sobre su tope | SPEC §2 · PARAMETROS §1–2 · `budget-engine` |
| Innovación | 20 % | la regla impide gastar; no es un tablero de lo ejecutado | SPEC §4 |
| Viabilidad | 15 % | complementa SECOP, DIAN y RUES verificados vía Croma (mock de respaldo), cambios de topes auditables, Ley 1581 | SPEC §5 · `procurement-expert` |
| Pitch | 10 % | video 1–1,5 min con el ciclo completo y la alerta | SPEC §6 · `demo-director` |

## Video de la demo

Video de 60–90 s del guion de [SPEC §6](docs/SPEC.md), grabado sobre la app real (nada es maqueta): bloqueo por cupo, recálculo, ataques detenidos antes del giro, cuadre a una fecha en ClickHouse y transparencia. Cada cifra en pantalla sale de la escena que crea `db/escena.sh`. Guion hablado de 3 minutos y preguntas del jurado en [docs/PITCH.md](docs/PITCH.md).

- **Verlo:** [demo.mp4 (release demo-video-20261212b)](https://github.com/LucasLeguizamo/reconstruccion-pnud/releases/download/demo-video-20261212b/demo.mp4)
- **Regenerarlo desde cero:** `ENV_FILE=/ruta/al/.env video/grabar.sh` (Node 22+, Google Chrome, ffmpeg; la narración usa `say` de macOS y con `SIN_VOZ=1` sale solo con subtítulos). El script crea una escena nueva, levanta la app en un puerto libre, ejecuta el guion con los usuarios demo (`capturar.ts`, Playwright), compone el video con HyperFrames (`componer.ts`) y lo deja en `video/out/demo.mp4` (ignorado por git). Las capturas y `hechos.json` quedan en `video/captura/`.
- **Requisito:** la app debe poder atender las server actions del cuadre; en `main` a f7fed46 `web/lib/pildoras/render.ts` usa `import.meta.dirname`, que no existe dentro del bundle de Next y rompe asignar, recortar y firmar (ver el PR de corrección de render.ts). Sin ese fix `capturar.ts` falla en el primer clic.
- **Si cambia la compuerta o la UI:** volver a correr `video/grabar.sh`; los textos y cifras se releen de la escena nueva. Si cambian los formularios, ajustar los selectores de `video/capturar.ts`.

## Mapa del repo

```
README.md               ← estás aquí
AGENTS.md               ← reglas para los agentes + router de tareas (CLAUDE.md lo importa)
docs/SPEC.md            ← spec alineada al reto real (manda sobre PLAN)
docs/PITCH.md           ← guion de 3 minutos y respuestas al jurado
video/                  ← video de la demo: captura real + composición HyperFrames (grabar.sh)
docs/PLAN.md            ← plan óptimo: alcance, arquitectura, cronograma, guion de demo
docs/PARAMETROS.md      ← todos los números: rubros, topes, umbrales, scores
docs/CONTEXT.md         ← glosario del dominio: qué significa cada término y dónde vive
docs/adr/               ← decisiones (ADR): parametrización, roles y login, lectura pública/API
docs/CONTROL_PRECIOS.md ← observación externa, modelo, comparables y revisión de precios
docs/AGENTES_CONTROL.md ← agentes de control: qué vigila cada uno, modo y hoja de ruta
docs/SCHEMA.md          ← esquema ClickHouse, invariantes, observación externa
db/                     ← schema.sql, consultas, ingesta SECOP, agentes, verificar.sh
web/                    ← app Next.js: alertas de afectados + índice de contratos
docs/JEV.md             ← decisión de usar Jev y diseño del piloto de comparabilidad
.claude/agents/         ← el set de expertos (7 agentes)
```

## El set de expertos

| Agente | Rol |
|---|---|
| `budget-engine` | Motor de cupos: topes, recálculo, bloqueo, invariantes del libro. **El núcleo.** |
| `fraud-detector` | Duplicados, sobreprecio, proveedor atípico. Reglas explicables, no cajas negras. |
| `clickhouse-architect` | Esquema, vistas materializadas, idempotencia, consultas del cuadre. |
| `procurement-expert` | Contratación de emergencia en Colombia, PNUD, SECOP II, RUES, factura electrónica (CUFE). |
| `data-seeder` | Datos semilla realistas + datos abiertos de SECOP II para precios de referencia. |
| `demo-director` | Guion de demo, pitch de 3 minutos, UI mínima que cuenta la historia. |
| `jury-simulator` | Juez adversario: evalúa todo contra la rúbrica antes de cada entrega. |
