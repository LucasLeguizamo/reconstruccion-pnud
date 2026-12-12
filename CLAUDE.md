# CLAUDE.md

Hackathon PNUD × ClickHouse, reto "Reconstrucción". Leé `README.md`, `docs/PLAN.md` y `docs/PARAMETROS.md` antes de cualquier tarea.

## Reglas

1. **`docs/PARAMETROS.md` es la única fuente de números.** Ningún umbral, peso o tope hardcodeado en código sin estar ahí.
2. **Las 4 invariantes del libro (PARAMETROS §2) no se rompen nunca.** Todo cambio al motor de cupos trae test de invariantes.
3. **Toda alerta es explicable**: muestra la regla y el número. Nada de scores sin desglose.
4. **El libro es append-only.** Nada de UPDATE/DELETE sobre `eventos_libro`; las correcciones son eventos nuevos.
5. **Rechazos también se registran** — el jurado tiene que ver lo que el sistema bloqueó.
6. **Recortar alcance en el orden de PLAN §5.** F1 (cupos) no se recorta.

## Router de tareas → agente

| Tarea | Agente |
|---|---|
| Topes, bloqueo, recálculo, invariantes, flujo asignación→factura→pago | `budget-engine` |
| Duplicados, sobreprecio, score de proveedor | `fraud-detector` |
| Esquema, vistas materializadas, consultas, rendimiento ClickHouse | `clickhouse-architect` |
| Reglas de contratación de emergencia, SECOP, RUES, CUFE, lenguaje PNUD | `procurement-expert` |
| Datos semilla, ingesta de datos abiertos | `data-seeder` |
| Guion, pitch, UI de la demo | `demo-director` |
| Revisión contra la rúbrica antes de cada entrega | `jury-simulator` |

Tareas independientes en paralelo. `jury-simulator` al final de cada fase es obligatorio.
