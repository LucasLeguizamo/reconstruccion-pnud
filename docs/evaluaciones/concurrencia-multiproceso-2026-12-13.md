# Evidencia: concurrencia entre procesos de la compuerta (ADR 0031)

- **Fecha**: 2026-12-13, 16:05–16:08 UTC
- **Commit**: `8c9e9cfc0a232e601166530c367887cf63fbbd4b` (rama `feat/s10-a32-segunda-firma`, sobre `bf57dde`, sin cambios en `turno.ts` ni en `registrar()`)
- **Comando** (desde `web/`, con `.env` cargado):
  `COLA_DB=pnud_cola_a32b node --test --test-name-pattern="dos procesos node" test/cola.test.ts`
  Es el test multiproceso de `pnpm test:cola`, aislado. La corrida completa de `pnpm test:cola` de las 15:50 UTC perdió la red con ClickHouse Cloud a mitad de camino (`getaddrinfo ENOTFOUND`, `ECONNRESET`). En esa corrida, los 3 tests que alcanzaron a terminar pasaron.

## Resumen

1. Dos procesos `node` independientes (pid 10648 y 10649), cada uno con su propio cliente de ClickHouse y su propia cola en memoria, lanzan a la vez 8 asignaciones en paralelo, 4 cada uno, por los últimos 10 M del rubro AGUA.
2. Pasa exactamente una (`multi-p1-0`). Las otras 7 quedan como `RECHAZO CUPO` en el libro, y el comprometido termina igual al tope: $200.000.000 de $200.000.000. La consulta `13_integridad_libro` queda en verde; el test lo comprueba.
3. `compuerta_turnos` de los hijos: 2 instancias, 31 `PIDE` y 31 `SUELTA`. La exclusión la dio el turno en ClickHouse, no la cola en memoria.

## Salida cruda

```
✔ dos procesos node, 4 asignaciones cada uno por los últimos 10 M del rubro: pasa exactamente una y el tope se sostiene (59224.007959ms)
ℹ {"id":"multi-p0-0","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10648}
ℹ {"id":"multi-p0-1","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10648}
ℹ {"id":"multi-p0-2","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10648}
ℹ {"id":"multi-p0-3","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10648}
ℹ {"id":"multi-p1-0","aceptado":true,"regla":"","motivo":"carrotanques","pid":10649}
ℹ {"id":"multi-p1-1","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10649}
ℹ {"id":"multi-p1-2","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10649}
ℹ {"id":"multi-p1-3","aceptado":false,"regla":"CUPO","motivo":"AGUA está BLOQUEADO: comprometido $200.000.000 de un tope de $200.000.000","pid":10649}
ℹ turnos de los hijos: {"inst":2,"pide":31,"suelta":31}
ℹ tests 1
ℹ suites 0
ℹ pass 1
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 187971.029375
```
