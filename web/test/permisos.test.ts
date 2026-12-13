// Tests de permisos puros: separación de funciones, roles por emergencia, cookie firmada y PIN. Correr: pnpm test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes, scryptSync } from "node:crypto";
import { ACCION_ROL, conflictoFunciones, firmarSesion, leerSesion, rolesEn, tieneRol, verificarPin, type RolAsignado } from "../lib/permisos.ts";

test("(1) nadie se firma a sí mismo", () => {
  assert.match(conflictoFunciones({ tipo: "FIRMA", solicitante: "coord1", aprobadores: ["coord1"] }) ?? "", /coord1 no puede dar la segunda firma/);
  assert.equal(conflictoFunciones({ tipo: "FIRMA", solicitante: "coord1", aprobadores: ["aprob1"] }), null);
});

test("(2) nadie aprueba su propia excepción", () => {
  assert.match(conflictoFunciones({ tipo: "EXCEPCION", solicitante: "coord2", aprobador: "coord2", excepcion: "aceptar sobregiro" }) ?? "", /no puede aprobarla/);
  assert.equal(conflictoFunciones({ tipo: "EXCEPCION", solicitante: "coord2", aprobador: "aprob2", excepcion: "aceptar sobregiro" }), null);
});

test("(3) quien registró el recibido no registra el pago", () => {
  assert.match(conflictoFunciones({ tipo: "PAGO", factura_id: "F1", receptor: "receptor1", pagador: "receptor1" }) ?? "", /recibido de la factura F1/);
  assert.equal(conflictoFunciones({ tipo: "PAGO", factura_id: "F1", receptor: "receptor1", pagador: "pagador1" }), null);
});

test("rol por emergencia: '*' vale en todas, otra emergencia no", () => {
  const roles: RolAsignado[] = [{ rol: "APROBADOR", emergencia_id: "*" }, { rol: "COORDINADOR", emergencia_id: "sismo-demo" }];
  assert.ok(tieneRol(roles, "APROBADOR", "cualquiera"));
  assert.ok(tieneRol(roles, "COORDINADOR", "sismo-demo"));
  assert.ok(!tieneRol(roles, "COORDINADOR", "sismo-ensayo"));
  assert.ok(!tieneRol(roles, "PAGADOR", "sismo-demo"));
  assert.deepEqual(rolesEn(roles, "sismo-ensayo"), ["APROBADOR"]);
});

test("mapeo acción → rol", () => {
  assert.equal(ACCION_ROL.asignar, "COORDINADOR");
  assert.equal(ACCION_ROL.segunda_firma, "APROBADOR");
  assert.equal(ACCION_ROL.pago, "PAGADOR");
  assert.equal(ACCION_ROL.recibido, "RECEPTOR");
  assert.equal(ACCION_ROL.cargar_factura, "REVISOR_COMPRAS");
  assert.equal(ACCION_ROL.cambiar_parametros, "SUPERVISOR");
});

test("cookie firmada: válida, alterada, otro secreto, vencida", () => {
  const ahora = 1_000_000;
  const t = firmarSesion({ u: "coord1", exp: ahora + 1 }, "s1");
  assert.deepEqual(leerSesion(t, "s1", ahora), { u: "coord1", exp: ahora + 1 });
  assert.equal(leerSesion(t, "s2", ahora), null);
  assert.equal(leerSesion(t, "s1", ahora + 1), null);
  const [datos, firma] = t.split(".");
  const otro = Buffer.from(JSON.stringify({ u: "aprob1", exp: ahora + 1 })).toString("base64url");
  assert.equal(leerSesion(`${otro}.${firma}`, "s1", ahora), null);
  assert.equal(leerSesion(`${datos}.x`, "s1", ahora), null);
  assert.equal(leerSesion(undefined, "s1", ahora), null);
  assert.equal(leerSesion("basura", "s1", ahora), null);
});

test("PIN scrypt en el formato de roles_asignados", async () => {
  const sal = randomBytes(16);
  const o = { N: 1024, r: 8, p: 1 }; // costo bajo solo para el test; el real sale del hash
  const h = `scrypt$${o.N}$${o.r}$${o.p}$${sal.toString("hex")}$${scryptSync("1234", sal, 32, o).toString("hex")}`;
  assert.ok(await verificarPin("1234", h));
  assert.ok(!(await verificarPin("0000", h)));
  assert.ok(!(await verificarPin("1234", "")));
  assert.ok(!(await verificarPin("1234", "bcrypt$x")));
});
