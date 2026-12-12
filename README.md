# Reconstrucción — PNUD × ClickHouse

> **¿Cómo validar el gasto de una emergencia _antes_ de asignar los recursos, y no cuando el dinero ya se giró?**

Repo de planeación para el hackathon. Todavía sin código: solo el plan, los parámetros y el equipo de agentes expertos que lo van a construir.

## Tesis en una línea

Un **libro de compromisos** donde ningún peso sale sin pasar por una compuerta: proveedor validado → cupo del rubro disponible → reserva. Factura y pago solo existen colgados de una reserva previa. ClickHouse guarda cada movimiento y calcula el cuadre de cada rubro en tiempo real.

## Qué pide el jurado (y cuánto esfuerzo le damos)

| # | Criterio | Peso que le asignamos | Dónde se resuelve |
|---|---|---|---|
| 1 | **Cupo por rubro**: bloquear el rubro que llegó a su tope y recalcular topes cuando entra o sale presupuesto. *"Es lo que más pesa."* | **50 %** | [`docs/PARAMETROS.md` §1–2](docs/PARAMETROS.md) · agente `budget-engine` |
| 2 | **Alertas**: factura repetida, sobreprecio, proveedor atípico | **30 %** | [`docs/PARAMETROS.md` §3–5](docs/PARAMETROS.md) · agente `fraud-detector` |
| 3 | **Mínimo PNUD**: validar proveedor → asignar recursos → cargar factura con constancia de recibido → ver cuadre por rubro | **20 %** (pero es requisito: sin esto no hay demo) | [`docs/PLAN.md` §4](docs/PLAN.md) |

## Mapa del repo

```
README.md               ← estás aquí
CLAUDE.md               ← reglas para los agentes + router de tareas
docs/PLAN.md            ← plan óptimo: alcance, arquitectura, cronograma, guion de demo
docs/PARAMETROS.md      ← todos los números: rubros, topes, umbrales, scores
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
