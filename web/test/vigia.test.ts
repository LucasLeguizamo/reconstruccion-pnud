// El vigía (ADR 0036): qué genera en cada ronda, en qué orden, con qué topes, qué omite, y que un fallo no lo detiene.
import { test } from "node:test";
import assert from "node:assert/strict";
import { esHoraDeResumen, informeTexto, planear, ronda, type Candidatos } from "../lib/pildoras/vigia.ts";
import { VIGIA } from "../lib/pildoras/config.ts";

const ev = (id: string, tipo = "RECHAZO", previas?: { fallidas: number; otras: number }) =>
  ({ emergencia_id: "sismo", evento_id: id, tipo, ts: "2026-12-12 10:00:00.000", previas });
const vacio: Candidatos = { eventos: [], senales: [], resumenes: [] };

test("orden: libro urgente, luego el resto del libro, SECOP, resumen y panorama", () => {
  const { plan } = planear({
    eventos: [ev("a", "ADICION"), ev("b", "RECHAZO")],
    senales: [{ alerta_id: "C2:x", regla: "C2", valor: 0.6 }, { alerta_id: "C5:y", regla: "C5", valor: 1 }],
    resumenes: [{ emergencia_id: "sismo", fecha: "2026-12-11" }], panorama: { fecha: "2026-12-12" },
  }, { ...VIGIA, max_por_ronda: 10 });
  assert.deepEqual(plan.map((p) => p.que), [
    "RECHAZO sismo/b", "ADICION sismo/a", "SECOP C5:y", "SECOP C2:x", "RESUMEN sismo 2026-12-11", "PANORAMA SECOP 2026-12-12"]);
  assert.deepEqual(plan[0].pedido, { emergencia_id: "sismo", evento_id: "b", generada_por: "vigia" });
  assert.deepEqual(plan[4].pedido, { emergencia_id: "sismo", fecha: "2026-12-11", generada_por: "vigia" });
  assert.equal((plan[2].pedido as { emergencia_id: string }).emergencia_id, "observacion");
});

test("topes: total por ronda y SECOP aparte; lo que no cabe queda pendiente", () => {
  const senales = ["C4:a", "C4:b", "C4:c"].map((alerta_id, i) => ({ alerta_id, regla: "C4", valor: 10 - i }));
  const r = planear({ ...vacio, eventos: [ev("1"), ev("2")], senales }, { ...VIGIA, max_por_ronda: 3, max_secop_por_ronda: 2 });
  assert.deepEqual(r.plan.map((p) => p.que), ["RECHAZO sismo/1", "RECHAZO sismo/2", "SECOP C4:a"]);
  assert.equal(r.pendientes, 2);
  const s = planear({ ...vacio, senales }, { ...VIGIA, max_por_ronda: 5, max_secop_por_ronda: 2 });
  assert.equal(s.plan.length, 2, "SECOP no pasa de su tope aunque sobre espacio");
});

test("omite lo que ya tiene píldora y lo que el verificador rechazó demasiadas veces", () => {
  const r = planear({ ...vacio, eventos: [ev("ok"), ev("hecha", "RECHAZO", { fallidas: 0, otras: 1 }),
    ev("terca", "RECHAZO", { fallidas: VIGIA.reintentos_verificador, otras: 0 }), ev("una", "RECHAZO", { fallidas: 1, otras: 0 })] });
  assert.deepEqual(r.plan.map((p) => p.que), ["RECHAZO sismo/ok", "RECHAZO sismo/una"]);
  assert.deepEqual(r.omitidos.map((o) => o.por), ["ya tiene píldora", `el verificador lo rechazó ${VIGIA.reintentos_verificador} veces`]);
});

test("hora del resumen en hora de Colombia", () => {
  assert.equal(esHoraDeResumen(new Date("2026-12-13T00:30:00Z"), { ...VIGIA, hora_resumen: 19 }), true); // 19:30 en Bogotá
  assert.equal(esHoraDeResumen(new Date("2026-12-12T20:00:00Z"), { ...VIGIA, hora_resumen: 19 }), false); // 15:00
});

test("ronda: un fallo no detiene a los demás y el informe lo cuenta", async () => {
  const inf = await ronda(async () => ({ ...vacio, eventos: [ev("1"), ev("2"), ev("3")] }), async (p) => {
    const id = (p as { evento_id: string }).evento_id;
    if (id === "2") throw new Error("Claude no respondió");
    if (id === "3") return { ok: false, motivo: "Verificación automática: titular: escribe un número con letras" };
    return { ok: true, id: "p1", estado: "BORRADOR", mp4: "/pildoras/p1.mp4", voz: true };
  });
  const t = informeTexto(inf, "hoy");
  assert.match(t, /1 de 3 píldoras nuevas en BORRADOR/);
  assert.match(t, /✓ RECHAZO sismo\/1 +BORRADOR p1 · con voz/);
  assert.match(t, /✗ RECHAZO sismo\/2 +Claude no respondió/);
  assert.match(t, /aprobar en \/pildoras\/cola/);
  assert.match(informeTexto(await ronda(async () => vacio, async () => { throw new Error("no"); }), "hoy"), /nada nuevo/);
});

test("--prueba: todos los textos fijos pasan el verificador y sus hooks también", async () => {
  const { TEXTOS_FIJOS } = await import("../scripts/vigia-prueba.ts");
  const { verificarTexto } = await import("../lib/pildoras/verificar.ts");
  const { problemasHook } = await import("../lib/pildoras/hooks.ts");
  const d = { cifra: "$30.000.000", etiqueta_cifra: "en juego" } as Parameters<typeof problemasHook>[1];
  const permitido = { numeros: [] as string[], proveedores: [] };
  for (const [k, f] of Object.entries(TEXTOS_FIJOS)) for (const cifra_es of ["monto", "conteo"] as const) {
    const t = f({ tipo_hecho: "RECHAZO", que_paso: "", nombre_regla: "", regla_explicada: "", rubro: "", cifra_es });
    assert.deepEqual(verificarTexto(t, permitido), [], `${k} (${cifra_es})`);
    for (const h of t.hooks) if (cifra_es === "monto" || !h.includes("{CIFRA}")) assert.deepEqual(problemasHook(h, d, permitido), [], `${k}: ${h}`);
  }
});
