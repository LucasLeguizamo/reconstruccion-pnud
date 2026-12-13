// Turno por clave (una emergencia, una PQR, una píldora) que excluye entre procesos e instancias: dos funciones de
// Vercel, dos `next start` o dos despliegues vivos a la vez (ADR 0031). ClickHouse no tiene CAS ni transacciones; el
// turno se arma con lo que sí garantiza ClickHouse Cloud: un INSERT confirmado queda en Keeper (quórum) y un SELECT con
// select_sequential_consistency = 1 ve todo INSERT confirmado antes de empezar.
//
// Protocolo (escribir y después leer):
//   1. mirar (desde el segundo intento): si hay un turno vivo de otro, esperar sin pedir (no se pisa al que trabaja);
//   2. pedir: INSERT de una fila PIDE con token propio y vencimiento = now64() del servidor + duración;
//   3. leer: el turno es mío solo si el único PIDE vivo (sin SUELTA, sin vencer) es el mío;
//   4. si veo otro, SUELTA el mío y reintento con espera exponencial y azar.
// Por qué excluye: si A y B piden a la vez, el que lee después de que el otro confirmó lo ve y se retira. Que los dos
// se vean y se retiren cuesta un reintento, nunca la exclusión. Que ninguno vea al otro es imposible: el último en
// confirmar su PIDE lee después de los dos INSERT.
// El que tiene el turno no escribe el libro si le quedan menos de `margen_ms` (exigir()); la cuenta es local y empieza
// antes de mandar el PIDE, así que vence antes que el plazo del servidor. Si la instancia muere, el turno vence solo.
// compuerta_turnos es append-only (PIDE y SUELTA son filas nuevas) con TTL de un día: nunca UPDATE ni DELETE.
import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import type { ClickHouseClient } from "@clickhouse/client";

// PARAMETROS §2 «Concurrencia de la compuerta». Configuración técnica, no regla del gasto: no es fila de `parametros`
// (el turno se toma antes de poder leer el libro).
export const TURNO = {
  duracion_ms: 30_000, // compuerta_turno_ms
  margen_ms: 5_000, // compuerta_turno_margen_ms
  espera_max_ms: 45_000, // compuerta_espera_max_ms
  reintento_min_ms: 25, // compuerta_reintento_min_ms
  reintento_max_ms: 400, // compuerta_reintento_max_ms
};
export type OpcionesTurno = typeof TURNO;

export type Turno = {
  clave: string;
  token: string;
  /** Milisegundos que le quedan al turno según el reloj local (cota inferior del plazo del servidor). */
  restante(): number;
  /** Falla si quedan menos de margen_ms: llamar justo antes de escribir el libro. */
  exigir(): void;
};

export class SinTurno extends Error {
  clave: string;
  esperado_ms: number;
  constructor(clave: string, esperado_ms: number) {
    super(`la compuerta de ${clave} siguió ocupada ${Math.round(esperado_ms / 1000)} s (compuerta_espera_max_ms): no se evaluó, reintentá`);
    this.clave = clave;
    this.esperado_ms = esperado_ms;
  }
}
export class TurnoVencido extends Error {
  clave: string;
  constructor(clave: string) {
    super(`el turno de la compuerta de ${clave} venció antes de escribir (compuerta_turno_ms): no se escribió, reintentá`);
    this.clave = clave;
  }
}

const FUERTE = { select_sequential_consistency: "1" } as const;
const INSTANCIA = `${hostname()}:${process.pid}`;
const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function vivos(c: ClickHouseClient, clave: string): Promise<string[]> {
  const rs = await c.query({
    query: `SELECT token FROM compuerta_turnos WHERE clave = {c:String} GROUP BY token
            HAVING countIf(tipo = 'SUELTA') = 0 AND maxIf(vence, tipo = 'PIDE') > now64(3)`,
    query_params: { c: clave }, format: "JSONEachRow", clickhouse_settings: FUERTE,
  });
  return (await rs.json<{ token: string }>()).map((x) => x.token);
}

// El vencimiento lo pone el reloj del servidor: dos instancias con relojes distintos comparan contra el mismo.
const pedir = (c: ClickHouseClient, clave: string, token: string, ms: number) => c.command({
  query: `INSERT INTO compuerta_turnos (clave, token, tipo, vence, instancia)
          SELECT {c:String}, {t:String}, 'PIDE', now64(3) + toIntervalMillisecond({ms:UInt32}), {i:String}`,
  query_params: { c: clave, t: token, ms, i: INSTANCIA }, clickhouse_settings: { async_insert: 0 },
});
const soltar = (c: ClickHouseClient, clave: string, token: string) => c.command({
  query: `INSERT INTO compuerta_turnos (clave, token, tipo, vence, instancia) SELECT {c:String}, {t:String}, 'SUELTA', now64(3), {i:String}`,
  query_params: { c: clave, t: token, i: INSTANCIA }, clickhouse_settings: { async_insert: 0 },
});

export async function tomarTurno(c: ClickHouseClient, clave: string, o: OpcionesTurno = TURNO): Promise<Turno> {
  const inicio = performance.now();
  let espera = o.reintento_min_ms;
  for (let intento = 0; ; intento++) {
    // El primer intento pide sin mirar: sin competencia, el turno cuesta pedir + leer + soltar.
    if (intento === 0 || !(await vivos(c, clave)).length) {
      const token = randomUUID();
      const desde = performance.now(); // antes del INSERT: el plazo local vence antes que el del servidor
      await pedir(c, clave, token, o.duracion_ms);
      const v = await vivos(c, clave);
      if (v.length === 1 && v[0] === token) {
        const restante = () => desde + o.duracion_ms - performance.now();
        return { clave, token, restante, exigir: () => { if (restante() < o.margen_ms) throw new TurnoVencido(clave); } };
      }
      await soltar(c, clave, token);
    }
    const esperado = performance.now() - inicio;
    if (esperado > o.espera_max_ms) throw new SinTurno(clave, esperado);
    await dormir(espera * (0.5 + Math.random()));
    espera = Math.min(o.reintento_max_ms, espera * 2);
  }
}

export async function soltarTurno(c: ClickHouseClient, t: Turno): Promise<void> {
  await soltar(c, t.clave, t.token);
}

// Corre fn con el turno de la clave y lo suelta al terminar (también si fn falla). Si soltar falla, el turno vence solo.
export async function conTurno<T>(c: ClickHouseClient, clave: string, fn: (t: Turno) => Promise<T>, o: OpcionesTurno = TURNO): Promise<T> {
  const t = await tomarTurno(c, clave, o);
  try {
    return await fn(t);
  } finally {
    await soltarTurno(c, t).catch((err) => console.error("compuerta: no se pudo soltar el turno", clave, err));
  }
}
