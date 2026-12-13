// Guardas de exigir() antes de escribir un rechazo (lib/rechazos.ts) y límite por IP (lib/publico/limites.ts).
// Funciones puras con dependencias falsas: sin cookies ni ClickHouse. Correr: pnpm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { antesDeRechazar } from "../lib/rechazos.ts";
import { limitador, permitir, permitirRechazoAnonimo, RATE_RECHAZO_ANONIMO } from "../lib/publico/limites.ts";

const EXISTEN = new Set(["sismo-demo"]);
const existe = async (e: string) => EXISTEN.has(e);
const libre = () => ({ ok: true, reintentar_s: 0, restantes: 9 });

test("emergencia inexistente: no se escribe y el motivo lo explica", async () => {
  const r = await antesDeRechazar({ emergencia_id: "no-existe", usuario: "coord1", ip: "1.1.1.1" }, { existe, permitirAnonimo: libre });
  assert.equal(r.escribir, false);
  assert.match(!r.escribir ? r.motivo : "", /la emergencia «no-existe» no existe.*no se registró/);
  const vacia = await antesDeRechazar({ emergencia_id: "", usuario: null, ip: "1.1.1.1" }, { existe, permitirAnonimo: libre });
  assert.equal(vacia.escribir, false);
});

test("emergencia existente: el rechazo se escribe (con o sin sesión)", async () => {
  assert.deepEqual(await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: "coord1", ip: "1.1.1.1" }, { existe, permitirAnonimo: libre }), { escribir: true });
  assert.deepEqual(await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: null, ip: "1.1.1.1" }, { existe, permitirAnonimo: libre }), { escribir: true });
});

test("anónimo: pasado el límite por IP se rechaza sin escribir; con sesión no cuenta", async () => {
  const lim = limitador(60_000, 3);
  const t0 = 1_000_000;
  const d = { existe, permitirAnonimo: (ip: string) => lim(ip, t0) };
  for (let i = 0; i < 3; i++) assert.equal((await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: null, ip: "9.9.9.9" }, d)).escribir, true);
  const r = await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: null, ip: "9.9.9.9" }, d);
  assert.equal(r.escribir, false);
  assert.match(!r.escribir ? r.motivo : "", /demasiados intentos sin sesión.*reintentá en 60 s/);
  // otra IP y un usuario con sesión desde la misma IP siguen escribiendo
  assert.equal((await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: null, ip: "8.8.8.8" }, d)).escribir, true);
  assert.equal((await antesDeRechazar({ emergencia_id: "sismo-demo", usuario: "coord1", ip: "9.9.9.9" }, d)).escribir, true);
  // pasada la ventana se reabre
  assert.ok(lim("9.9.9.9", t0 + 60_000).ok);
});

test("el límite anónimo de exigir() es independiente del de la API pública", () => {
  for (let i = 0; i < RATE_RECHAZO_ANONIMO.max; i++) assert.ok(permitirRechazoAnonimo("7.7.7.7", 5).ok);
  assert.equal(permitirRechazoAnonimo("7.7.7.7", 6).ok, false);
  assert.ok(permitir("7.7.7.7", 6).ok, "la misma IP sigue pudiendo leer /api/v1");
});
