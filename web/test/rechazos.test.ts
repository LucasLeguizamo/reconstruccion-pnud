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

// Cada llamador de segundaFirma tiene que mandar `reenvio_de` al reenviar firmado, o el RECHAZO sin firma queda suelto
// del par (ADR 0026). La alerta retenida (factura/formularios.tsx) firma con FormularioConFirma, que lo manda desde el
// modal; su server action lo lee con reenvioDe(f). Este test falla si alguien cambia uno de los dos extremos.
test("resolver una alerta firmada manda reenvio_de: el modal lo pone y la acción lo lee", async () => {
  const { readFileSync } = await import("node:fs");
  const form = readFileSync(new URL("../app/factura/formularios.tsx", import.meta.url), "utf8");
  const modal = readFileSync(new URL("../app/cuadre/sobregiro.tsx", import.meta.url), "utf8");
  const accion = readFileSync(new URL("../app/factura/acciones.ts", import.meta.url), "utf8");
  assert.match(form, /<FormularioConFirma accion=\{resolverAlerta\}/, "Retenciones firma con el modal que reenvía");
  assert.match(modal, /f\.set\("reenvio_de", r\?\.rechazo_id \?\? ""\)/, "el modal reenvía el id del RECHAZO");
  const resolver = accion.slice(accion.indexOf("export async function resolverAlerta"));
  assert.match(resolver, /reenvio_de: reenvioDe\(f\)/, "resolverAlerta pasa reenvio_de al pedido");
});
