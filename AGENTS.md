# AGENTS.md

Hackathon PNUD × ClickHouse, reto "Reconstrucción". Leé `README.md`, `docs/PLAN.md`, `docs/PARAMETROS.md` y `docs/CONTEXT.md` antes de cualquier tarea.

## Reglas

1. **`docs/PARAMETROS.md` es la única fuente de números.** Ningún umbral, peso o tope hardcodeado en código sin estar ahí.
2. **Las 4 invariantes del libro (PARAMETROS §2) no se rompen nunca.** Todo cambio al motor de cupos trae test de invariantes.
3. **Toda alerta es explicable**: muestra la regla y el número. Nada de scores sin desglose.
4. **El libro es append-only.** Nada de UPDATE/DELETE sobre `eventos_libro`; las correcciones son eventos nuevos.
5. **Rechazos también se registran** — el jurado tiene que ver lo que el sistema bloqueó.
6. **Recortar alcance en el orden de PLAN §5.** F1 (cupos) no se recorta.

7. **Las decisiones viven en `docs/adr/` y el lenguaje del dominio en `docs/CONTEXT.md`.** Antes de contradecir un ADR, escribí uno nuevo que lo reemplace; usá los términos del glosario en código, base y UI.
8. **UI siempre con UI SDK.** shadcn con `--base ui-sdk` (`@ui-sdk/react`, ui-sdk.dev); nunca `radix` ni `base`. Antes de escribir UI, leer las reglas de `ui-sdk.md` de la skill `shadcn`. Controles con efecto vidrio desde Liquid Glass UI (`pnpm dlx shadcn@4.24.1 add https://liquidglass.onemorethink.dev/r/<item>.json`, skill `liquid-glass`), instalados tal cual, sin editar `components/liquid-glass/`. Fijar las versiones de UI SDK que traiga la instalación (está en beta). Tablas, cifras y alertas en componentes UI SDK planos: tienen que leerse bien en un proyector.

## Skills a usar

| Tarea | Skill |
|---|---|
| Componentes, init, presets (`--base ui-sdk`) | `shadcn` |
| Controles de vidrio | `liquid-glass` |
| Panel conversacional del agente | `vercel:eve` (`useEveAgent`), con UI de UI SDK |
| Llamadas a modelos | `vercel:ai-sdk` |
| Esquema y consultas | `clickhouse-best-practices` (citar la regla) |
| Gráficas del cuadre y KPIs | `dataviz` |
| Pulido visual y revisión de UX | `impeccable` |
| Patrones de React y Next | `vercel:react-best-practices`, `nextjs-app-router-patterns` |
| Arquitectura general, límites entre módulos | `engineering:architecture`, `engineering:system-design`, `mattpocock-skills:codebase-design` |
| Contextos y lenguaje del dominio (libro, rubro, cupo) | `domain-driven-design`, `mattpocock-skills:domain-modeling` |
| Contratos de API y server actions | `api-and-interface-design` |
| Registrar decisiones (ADR en `docs/adr/`) | `architecture-decision-records` |
| Juicios semánticos con Jev (preguntas, arnés, herramienta de agente) | `jev` (en `.claude/skills/jev/`) |

## Router de tareas → agente

Definiciones en `.claude/agents/<agente>.md` (frontmatter + prompt); otras herramientas las leen como instrucciones de rol.

| Tarea | Agente |
|---|---|
| Topes, bloqueo, recálculo, invariantes, flujo asignación→factura→pago | `budget-engine` |
| Duplicados, sobreprecio, score de proveedor | `fraud-detector` |
| Esquema, vistas materializadas, consultas, rendimiento ClickHouse | `clickhouse-architect` |
| Reglas de contratación de emergencia, SECOP, RUES, CUFE, lenguaje PNUD | `procurement-expert` |
| Datos semilla, ingesta de datos abiertos | `data-seeder` |
| Guion, pitch, UI de la demo | `demo-director` |
| Preguntas a Jev, corpus, arnés de evaluación, conectar Jev a un agente | `jev-evaluator` |
| Revisión contra la rúbrica antes de cada entrega | `jury-simulator` |

Tareas independientes en paralelo. `jury-simulator` al final de cada fase es obligatorio.
