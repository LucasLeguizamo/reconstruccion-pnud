# Inventario de dependencias

Revisión del 2026-12-13 contra el registro npm. Versiones instaladas de los lockfiles, con sus límites de compatibilidad explícitos. Decisión: [ADR 0022](adr/0022-actualizaciones-dependencias.md).

## web

| Paquete directo | Instalado | npm latest | Estado |
|---|---|---|---|
| `@anthropic-ai/sdk` | 1.20.0 | 1.20.0 | Al día |
| `@clickhouse/client` | 1.26.0 | 1.26.0 | Al día |
| `@ui-sdk/core` | 0.1.0-beta.25 | 0.1.0-beta.25 | Al día |
| `@ui-sdk/react` | 0.1.0-beta.25 | 0.1.0-beta.25 | Al día |
| `class-variance-authority` | 0.7.1 | 0.7.1 | Al día |
| `cn` | 0.5.2 | 0.5.2 | Al día |
| `lucide-react` | 1.91.0 | 1.91.0 | Al día |
| `next` | 16.5.1 | 16.5.1 | Al día |
| `react` | 19.3.1 | 19.3.1 | Al día |
| `react-dom` | 19.3.1 | 19.3.1 | Al día |
| `shadcn` | 4.24.1 | 4.24.1 | Al día |
| `tw-animate-css` | 1.4.0 | 1.4.0 | Al día |
| `@tailwindcss/turbopack` | 4.3.5 | 4.3.5 | Al día |
| `@types/node` | 26.6.12 | 26.6.12 | Al día |
| `@types/react` | 19.3.3 | 19.3.3 | Al día |
| `@types/react-dom` | 19.3.0 | 19.3.0 | Al día |
| `eslint` | 9.39.5 | 10.17.0 | Última compatible con los plugins actuales; ver límites abajo |
| `eslint-config-next` | 16.5.1 | 16.5.1 | Al día |
| `tailwindcss` | 4.3.5 | 4.3.5 | Al día |
| `typescript` | 6.0.3 | 7.0.2 | Última compatible con los plugins actuales; ver límites abajo |

## video

| Paquete directo | Instalado | npm latest | Estado |
|---|---|---|---|
| `hyperframes` | 0.10.40 | 0.10.40 | Al día |
| `playwright-core` | 1.66.0 | 1.66.0 | Al día |

## GitHub Actions

| Acción | Último release verificado | Uso |
|---|---|---|
| `actions/checkout` | v7.0.1 | SHA fijado en CI |
| `pnpm/action-setup` | v6.1.1 | SHA fijado en CI |
| `actions/setup-node` | v7.2.0 | SHA fijado en CI |

## Compatibilidad y validación

- TypeScript se mantiene dentro del rango admitido por eslint-config-next y typescript-eslint. La versión latest no está soportada por ese parser, aunque Next pueda ejecutar su CLI.
- ESLint se mantiene dentro de los peers de import, React y JSX accessibility. Upstream marca la rama compatible como obsoleta; actualizar los plugins es requisito para migrar sin peers incumplidos. No se silencian esas restricciones con overrides.
- UI SDK core/react se actualizan juntos y quedan fijados. Tailwind y su loader comparten versión. No se modifican componentes Liquid Glass.
- Lucide y Hyperframes usan excepciones de antigüedad solo para sus versiones exactas en pnpm-workspace.yaml. No se desactiva la política general de pnpm; se pueden retirar las excepciones tras la maduración.
- pnpm coincide con la versión fijada en packageManager. Las acciones se contrastaron con sus releases oficiales y se mantienen fijadas por SHA.
- Instalación con lockfile congelado, comprobación de peers, build, lint, pruebas unitarias y captura de Chrome se verifican en esta actualización. CI incluye web y video sin secretos. La captura de prueba es sintética; no equivale a ejecutar el guion completo con ClickHouse.
- pnpm audit no reportó vulnerabilidades conocidas en los dos proyectos durante la revisión. No equivale a una auditoría del código ni garantiza ausencia de vulnerabilidades desconocidas.

Los paquetes transitivos permanecen bajo los rangos de sus consumidores y sus lockfiles; no se fuerzan versiones mayores que incumplan sus contratos.

Fuentes: [npm](https://registry.npmjs.org/), [releases UI SDK](https://github.com/vercel-labs/ui/releases), [releases Playwright](https://github.com/microsoft/playwright/releases), [releases Hyperframes](https://github.com/heygen-com/hyperframes/releases).
