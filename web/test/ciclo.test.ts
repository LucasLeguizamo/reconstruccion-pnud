// Cron del ciclo de auditoría (ADR 0032): autorización por CRON_SECRET y turno (dos ciclos nunca se pisan). Sin ClickHouse:
// la bitácora es una tabla en memoria con la misma regla que ciclo_corridas, y el cliente falla si alguien lo usa.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ClickHouseClient } from "@clickhouse/client";
import { autorizarCron } from "../lib/ciclo/autorizacion.ts";
import { correrCiclo, quienTieneElTurno, type Bitacora, type FilaBitacora, type OpcCiclo } from "../lib/ciclo/ciclo.ts";
import { sentencias, expandir } from "../lib/ciclo/sql.ts";

test("cron: sin CRON_SECRET en el servidor no corre para nadie (503)", () => {
  assert.deepEqual(autorizarCron("Bearer x", ""), { ok: false, status: 503, motivo: "falta CRON_SECRET en el servidor: el ciclo no corre sin él" });
  assert.equal(autorizarCron(null, undefined).ok, false);
});

test("cron: sin cabecera, con otro secreto o sin «Bearer» → 401; con el Bearer exacto → ok", () => {
  const s = "s3creto-de-prueba-largo";
  assert.equal(autorizarCron(null, s).ok, false);
  assert.deepEqual(autorizarCron("Bearer otro-secreto", s), { ok: false, status: 401, motivo: "no autorizado" });
  assert.equal(autorizarCron(s, s).ok, false);
  assert.equal(autorizarCron(`Bearer ${s} `, s).ok, false);
  assert.deepEqual(autorizarCron(`Bearer ${s}`, s), { ok: true });
});

// Bitácora en memoria: activos = ciclos con fila 'ciclo' y sin cierre, del más antiguo al más nuevo (como bitacoraClickHouse).
function memoria(esperaActivosMs = 0): Bitacora & { filas: FilaBitacora[] } {
  const filas: FilaBitacora[] = [];
  return {
    filas,
    async registrar(f) { filas.push(f); await new Promise((r) => setTimeout(r, 1)); },
    async activos() {
      await new Promise((r) => setTimeout(r, esperaActivosMs)); // la lectura llega después de que los dos escribieron su inicio
      const ids = [...new Set(filas.filter((f) => f.paso === "ciclo").map((f) => f.ciclo_id))]
        .filter((id) => filas.every((f) => f.ciclo_id !== id || f.paso !== "ciclo" || f.estado === "INICIADO"));
      return ids.map((id) => ({ ciclo_id: id, desde: String(Math.min(...filas.filter((f) => f.ciclo_id === id).map((f) => f.inicio))) }))
        .sort((a, b) => Number(a.desde) - Number(b.desde) || a.ciclo_id.localeCompare(b.ciclo_id));
    },
    async ultimoOk(fase) {
      const f = filas.find((x) => x.paso === "ciclo" && x.estado === "OK" && x.detalle?.startsWith(`fase ${fase}`));
      return f ? { ciclo_id: f.ciclo_id, fin: String(f.fin) } : null;
    },
  };
}
// Cliente que falla en cualquier uso, como una base que tarda 50 ms en contestar: el ciclo que pierde el turno no puede tocarla.
const sinBase = new Proxy({}, { get: (_, k) => k === "then" ? undefined
  : () => new Promise((_r, rej) => setTimeout(() => rej(new Error("sin base en la prueba")), 50)) }) as unknown as ClickHouseClient;
const opc = (o: Partial<OpcCiclo> = {}): OpcCiclo => ({ fase: "auditoria", maxDuracion: 300, margen: 45, horasEntreCiclos: 12, origen: "prueba", log: () => {}, ...o });

test("turno: lo tiene el activo más antiguo; empate de inicio, el menor ciclo_id", () => {
  assert.equal(quienTieneElTurno([], "a"), null);
  assert.equal(quienTieneElTurno([{ ciclo_id: "a", desde: "1" }, { ciclo_id: "b", desde: "2" }], "a"), null);
  assert.deepEqual(quienTieneElTurno([{ ciclo_id: "a", desde: "1" }, { ciclo_id: "b", desde: "2" }], "b"), { ciclo_id: "a", desde: "1" });
});

test("turno: con otro ciclo en curso este queda OCUPADO, deja su OMITIDO explicado y no toca la base", async () => {
  const b = memoria();
  b.filas.push({ ciclo_id: "ciclo-1-aaaa", orden: 0, paso: "ciclo", estado: "INICIADO", inicio: 1, detalle: "fase ingesta", origen: "vercel-cron" });
  const r = await correrCiclo(sinBase, opc({ ahora: () => 2 }), b);
  assert.equal(r.estado, "OCUPADO");
  assert.deepEqual(r.pasos, []);
  assert.match(r.motivo!, /otro ciclo en curso: ciclo-1-aaaa/);
  const mias = b.filas.filter((f) => f.ciclo_id === r.ciclo_id);
  assert.deepEqual(mias.map((f) => f.estado), ["INICIADO", "OMITIDO"]);
  assert.match(mias[1].detalle!, /otro ciclo en curso/); // ciclo_corridas rechaza un OMITIDO sin motivo
});

test("turno: dos ciclos que arrancan a la vez, uno solo corre", async () => {
  const b = memoria(20);
  let t = 1000;
  const [x, y] = await Promise.all([correrCiclo(sinBase, opc({ ahora: () => t++ }), b), correrCiclo(sinBase, opc({ ahora: () => t++ }), b)]);
  assert.deepEqual([x.estado, y.estado].filter((e) => e === "OCUPADO").length, 1);
  const corrio = x.estado === "OCUPADO" ? y : x;
  assert.equal(corrio.estado, "ERROR"); // corrió contra el cliente sin base: falla, pero cierra su fila 'ciclo'
  assert.equal(b.filas.filter((f) => f.ciclo_id === corrio.ciclo_id && f.paso === "ciclo").at(-1)!.estado, "ERROR");
});

test("idempotencia: si la fase ya corrió OK en la ventana no se repite, salvo forzar", async () => {
  const b = memoria();
  b.filas.push({ ciclo_id: "ciclo-9-bbbb", orden: 0, paso: "ciclo", estado: "OK", inicio: 9, fin: 10, detalle: "fase auditoria: 4 pasos", origen: "vercel-cron" });
  const r = await correrCiclo(sinBase, opc(), b);
  assert.equal(r.estado, "YA_CORRIO");
  assert.equal(b.filas.length, 1); // no registra nada
  assert.notEqual((await correrCiclo(sinBase, opc({ forzar: true }), b)).estado, "YA_CORRIO");
});

test("sql: se parte como db/apply.sh y db/sql.sh (sin comentarios, «;» al final de línea cierra) e incluye archivos", () => {
  assert.deepEqual(sentencias("-- cabecera\nSELECT 1; -- nota\n\nINSERT INTO t\nSELECT 'a;b' -- x\n;\n").map((x) => x.trim()), ["SELECT 1", "INSERT INTO t\nSELECT 'a;b'"]);
  assert.equal(expandir("FROM (__CONSULTA__) AS a", "SELECT 2"), "FROM (SELECT 2) AS a");
  assert.match(expandir("(__INCLUIR(db/queries/46_ciclo_pendientes_croma.sql)__)"), /NO_AUDITADO/);
});
