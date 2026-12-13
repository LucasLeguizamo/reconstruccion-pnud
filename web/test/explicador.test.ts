import { test } from "node:test";
import assert from "node:assert/strict";
import { comparacionDe, glosaDe, ICONOS, pasosDe } from "../lib/pildoras/explicador.ts";
import { TIPOS_EVENTO } from "../lib/pildoras/hechos.ts";
const TIPOS = [...TIPOS_EVENTO, "RESUMEN", "SECOP", "PANORAMA"] as const;

const base = { tipo: "SECOP", regla: "C4", cifra: "$447.999.999", lineas: [{ texto: "Veces el valor típico", cifra: "39,6" }] } as never;

test("explicador: cada tipo tiene tres pasos con icono conocido y una palabra clave", () => {
  for (const tipo of TIPOS) {
    const d = { tipo, regla: "", lineas: [] } as never;
    const pasos = pasosDe(d);
    assert.equal(pasos.length, 3, tipo);
    for (const p of pasos) assert.ok(ICONOS[p.icono], `${tipo}: icono ${p.icono}`);
    assert.ok(glosaDe(d).significa.length > 10, tipo);
  }
});

test("explicador: las barras salen de los datos y no se inventan", () => {
  const c4 = comparacionDe(base)!;
  assert.equal(c4.barras![1].valor, "39,6 veces");
  assert.ok(Math.abs(c4.barras![0].ancho - 100 / 39.6) < 0.01);
  const c2 = comparacionDe({ ...(base as object), regla: "C2", lineas: [{ texto: "x", cifra: "85 %" }] } as never)!;
  assert.deepEqual(c2.barras!.map((b) => b.ancho), [85, 15]);
  assert.equal(comparacionDe({ ...(base as object), regla: "C3" } as never), undefined);
  assert.equal(comparacionDe({ ...(base as object), tipo: "RECHAZO" } as never), undefined);
});

test("tema: cada señal de SECOP tiene su propio papel e ilustración", async () => {
  const { temaDe } = await import("../lib/pildoras/tema.ts");
  const temas = ["C1", "C2", "C3", "C4", "C5"].map((regla) => temaDe({ tipo: "SECOP", regla } as never));
  assert.equal(new Set(temas.map((t) => t.papel)).size, 5);
  assert.equal(new Set(temas.map((t) => t.ilustracion)).size, 5);
});
