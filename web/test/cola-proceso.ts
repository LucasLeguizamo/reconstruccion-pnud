// Proceso hijo de la prueba de concurrencia entre procesos (cola.test.ts, ADR 0031). Es otra instancia de la
// compuerta: su propia cola en memoria, su propio cliente de ClickHouse. Espera la hora de salida común (para que
// todos los procesos pidan a la vez), registra sus pedidos en paralelo e imprime las decisiones en JSON.
// Uso: node test/cola-proceso.ts <base> <pedidos.json> <salida_epoch_ms>
import { cliente } from "../lib/ch.ts";
import { registrar, type Pedido } from "../lib/libro.ts";

process.loadEnvFile(process.env.ENV_FILE ?? "../.env");
const [db, json, salida] = process.argv.slice(2);
const pedidos = JSON.parse(json) as Pedido[];
const c = cliente(db);
await new Promise((r) => setTimeout(r, Math.max(0, Number(salida) - Date.now())));
const r = await Promise.all(pedidos.map((p) => registrar(p, c)));
await c.close();
process.stdout.write(JSON.stringify(r.map((d, i) => ({ id: pedidos[i].id, aceptado: d.aceptado, regla: d.regla, motivo: d.motivo, pid: process.pid }))));
