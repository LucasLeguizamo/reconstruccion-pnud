# Reconstrucción — PNUD × ClickHouse

> **¿Cómo validar el gasto de una emergencia _antes_ de asignar los recursos, y no cuando el dinero ya se giró?**

Repo del hackathon: plan, parámetros, esquema ClickHouse con su verificación (`db/`), agentes de control sobre contratos de urgencia manifiesta y la app (`web/`).

```bash
db/apply.sh && db/ingesta_secop.sh && db/agentes/correr.sh   # esquema, índice SECOP, alertas
db/apply.sh pnud db/semilla_demo.sql                         # emergencia sismo-demo para /cuadre
bash db/test/verificar.sh                                    # 67 chequeos SQL en una base temporal
cd web && npm i && npm test && npm run test:cola             # compuerta pura + 50 asignaciones simultáneas
npm run dev                                                  # http://localhost:3000/cuadre (portada) y /observacion
```

## Cómo correr la demo

```bash
db/apply.sh                      # esquema y parámetros (idempotente)
db/escena.sh                     # crea escena-<fecha-hora>: emergencia nueva, no toca sismo-demo; imprime la URL
cd web && npm run dev            # http://localhost:3000/cuadre?e=escena-<fecha-hora>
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

En la web hoy existen asignar, adición/reducción y segunda firma; el resto del mapeo está en `web/lib/permisos.ts` (`ACCION_ROL`) para cuando tengan pantalla.

### Píldoras para la ciudadanía (ADR 0004)

Videos verticales de 8 s, solo texto en pantalla, sobre lo que pasó con el dinero: un gasto detenido, un rubro sobregirado o reabierto, recursos que entraron o salieron, y un resumen diario. Claude redacta el texto; **las cifras salen del libro y nunca pasan por Claude**; una verificación rechaza el texto si trae números o nombres de proveedor. `COMUNICACIONES` aprueba antes de publicar.

**Hace falta `ANTHROPIC_API_KEY`** en el `.env` de la raíz (`ANTHROPIC_API_KEY=sk-ant-...`). Sin ella, «Generar píldora» y el script fallan con un mensaje que lo dice; el resto de la app no se ve afectado. Los tests usan un redactor falso y no la necesitan. El render usa la CLI de HyperFrames (`npx hyperframes`, con Chrome y FFmpeg locales).

```bash
# Generar: botón «Generar píldora» en «Lo que el sistema detuvo» y en el libro de /cuadre (pide sesión), o:
cd web && npm run pildoras:diario -- escena-<fecha-hora> [AAAA-MM-DD]   # resumen del día, como «sistema»
cd web && npm run pildoras -- evento escena-<fecha-hora> <evento_id>     # un evento
cd web && npm run pildoras -- muestra escena-<fecha-hora> 3               # solo prueba de la plantilla (sin Claude ni base)
cd web && npm run pildoras -- voz prueba [mp4]                            # solo prueba de la voz (sin Claude ni base)
cd web && npm run pildoras -- papel muestra [voz] [mp4]                   # diseño «periódico de papel»: un ejemplo por tipo de hecho
#   → web/public/pildoras/papel-muestra/*.html (con npm run dev: /pildoras/papel-muestra/rechazo-cupo.html?t=6 muestra el segundo 6; ?play la reproduce)
```

**Voz en off (opcional, ADR 0009).** Con `ELEVENLABS_API_KEY` (y `ELEVENLABS_VOICE_ID`, una voz en español de la Voice Library) en el `.env` de la raíz, cada píldora sale narrada: titular, la cifra **dicha en palabras por el código** (nunca dígitos al modelo de voz), la regla y la frase, y el video dura lo que la voz. El video abre con un **hook**: Claude propone tres, con el hueco `{CIFRA}` que llena el código, y se usa el primero que pasa la verificación (ADR 0009). Sin la key, las píldoras salen mudas como antes; si ElevenLabs falla, la píldora sale muda y el aviso lo dice. Config: PARAMETROS §19.

**Píldoras desde SECOP (ADR 0009).** Contratos reales de urgencia manifiesta (después de `db/ingesta_secop.sh` y `db/agentes/correr.sh`): `node --experimental-strip-types scripts/pildoras.ts secop senales` lista las señales C1–C5 sin píldora, `… secop <id_señal>` genera una y `… secop panorama [AAAA-MM-DD]` resume lo contratado en los últimos 30 días. Muestran la entidad pública, nunca al proveedor, y dicen en claro que una señal no es una prueba.

**Vigía (ADR 0009).** `node --experimental-strip-types scripts/vigia.ts` corre una ronda: genera como BORRADOR las píldoras de hechos nuevos del libro, señales de SECOP, el resumen del día y el panorama, con topes por ronda. `--cada 15` lo deja corriendo, `--seco` muestra qué haría sin gastar llamadas y `--demo` hace una ronda sintética y deja el resultado en `web/public/pildoras/vigia-demo/index.html`. `--prueba [base]` lee los hechos reales de la app y escribe las píldoras en otra base (por defecto `pnud_prueba`, crea la tabla si falta), una de cada formato, con HTML en `web/public/pildoras/prueba/`; sin `ANTHROPIC_API_KEY` usa textos fijos. Para ver esa cola: `PNUD_DB=pnud_prueba npm run dev` y entrar a `/pildoras/cola`. Con `--mp4` graba además cada borrador como MP4 (HyperFrames necesita Node ≥ 22.19, Chrome y FFmpeg; ≈ 2 min por video) y con `--regrabar` vuelve a grabar los que ya tenían video. La música y los efectos se generan con `node scripts/sonidos.ts` (sintetizados, sin licencias).

Aprobar: `/pildoras/cola` con `comunica1` (PIN 1234). Publicado: `/pildoras` (ver y descargar) y `/api/v1/pildoras`. Los MP4 quedan en `web/public/pildoras/` (ignorado por git); en producción, Vercel Blob (ver ADR 0004). Formato y modelo: PARAMETROS §19.

## Tesis en una línea

Un **libro de compromisos** donde ningún peso sale sin pasar por una compuerta: proveedor validado → cupo del rubro disponible → reserva. Factura y pago solo existen colgados de una reserva previa. ClickHouse guarda cada movimiento y calcula el cuadre de cada rubro en tiempo real.

**Enfoque híbrido:** descubrimos procesos y contratos públicos automáticamente; las entidades pueden aplicar el control previo desde nuestra app o mediante una API en sus sistemas. El modelo ayuda a extraer y comparar; las decisiones siguen reglas y evidencia. Ver [SPEC §1.2](docs/SPEC.md) y [marco de precios](docs/CONTROL_PRECIOS.md).

**Decisión de IA:** incorporar Jev de TypeSafe AI para evaluaciones semánticas acotadas. El primer piloto será comparabilidad de precios en modo observación, con revisión humana. Arquitectura, contratos, persistencia y fases en [diseño de Jev](docs/JEV.md); integración aún pendiente.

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
