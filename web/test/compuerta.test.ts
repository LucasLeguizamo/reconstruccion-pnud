// Tests de la compuerta pura. Correr: npm test (node --test, sin dependencias).
import { test } from "node:test";
import assert from "node:assert/strict";
import { aplicar, evaluar, pendienteDeResolver, semaforo, sobregiro, tope, PPM, type Estado, type Linea, type Proveedor, type Solicitud } from "../lib/compuerta.ts";

// Mismos valores que la semilla v1 de `parametros` (PARAMETROS §2 y §5).
const prm = {
  umbral_alerta: 0.8, umbral_critico: 0.95, umbral_bloqueo: 1, aprobaciones_critico: 2, aprobaciones_reserva: 2,
  aprobaciones_proveedor_alerta: 2, aprobaciones_sobregiro: 2, reserva_absorbe_reducciones_primero: 1,
  sobreprecio_alerta: 1.2, sobreprecio_bloqueo: 1.5, tolerancia_cantidad: 0, monto_max_temprano: 0.1, monto_max_tardio: 0.03, dias_inscripcion_temprana: 30, rubro_reserva: "RES",
};
const PESOS = { AGUA: 200000, ALB: 250000, SAL: 200000, ALI: 200000, LOG: 100000, RES: 50000 };
const base = (comprometido: Record<string, number> = {}): Estado =>
  ({ emergencia_id: "t", declaratoria: "2026-08-10", total: 2_000_000_000, pesos: { ...PESOS }, pesos_base: { ...PESOS }, comprometido,
     sobregiro_aceptado: {}, asignaciones: {}, facturas: {}, prm });
const prov = (estado: Proveedor["estado"] = "VALIDADO", fecha_inscripcion = "2026-08-12"): Proveedor => ({ nit: "900", estado, fecha_inscripcion });
const asig = (rubro: string, monto: number, extra = {}) =>
  ({ tipo: "ASIGNACION" as const, id: "a", rubro, monto, proveedor: prov(), usuario: "u1", motivo: "m", ...extra });

test("recorte de $400 M del escenario: reserva absorbe, pesos del libro y SAL sobregirado", () => {
  const e = base({ ALB: 350_000_000, SAL: 380_000_000, LOG: 168_420_800 });
  const d = evaluar(e, { tipo: "REDUCCION", id: "r", monto: 400_000_000, usuario: "u", motivo: "retiro" });
  assert.ok(d.aceptado);
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["REDUCCION", "REPROGRAMACION", "SOBREGIRO"]);
  assert.deepEqual(d.eventos[1].pesos, { AGUA: 210526, ALB: 263159, SAL: 210526, ALI: 210526, LOG: 105263, RES: 0 });
  assert.equal(d.eventos[2].rubro, "SAL");
  assert.equal(d.eventos[2].monto, 43_158_400);
  const despues = aplicar(e, d.eventos);
  assert.equal(semaforo(despues, "LOG"), "BLOQUEADO");

  const a = evaluar(despues, { tipo: "ADICION", id: "x", monto: 300_000_000, usuario: "u", motivo: "adición" });
  // RES también se reabre: la adición reparte por pesos base y la reserva recupera 5 % de los 300 M.
  assert.deepEqual(a.eventos.filter((v) => v.tipo === "DESBLOQUEO").map((v) => v.rubro).sort(), ["LOG", "RES", "SAL"]);
});

test("asignación: cada regla rechaza con su número y queda como RECHAZO", () => {
  const e = base({ SAL: 380_000_000 });
  const casos: [ReturnType<typeof asig>, string][] = [
    [asig("XXX", 1), "RUBRO"],
    [asig("ALB", 1, { proveedor: prov("NO_VALIDADO") }), "PROVEEDOR"],
    [asig("ALB", 1, { proveedor: undefined }), "PROVEEDOR"],
    [asig("AGUA", 450_000_000), "CUPO"],
    [asig("ALB", 50_000_001), "MONTO_MAX"], // 10 % de 500 M
    [asig("ALB", 15_000_001, { proveedor: prov("VALIDADO", "2026-10-01") }), "MONTO_MAX"], // tardía: 3 %
    [asig("SAL", 1), "FIRMAS"], // queda en 95 %
    [asig("ALB", 1, { proveedor: prov("VALIDADO_CON_ALERTA") }), "FIRMAS"],
    [asig("RES", 1), "FIRMAS"],
    [asig("ALB", 0), "MONTO"],
  ];
  for (const [s, regla] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.aceptado, false, regla);
    assert.equal(d.regla, regla, d.motivo);
    assert.equal(d.eventos[0].tipo, "RECHAZO");
  }
  assert.match(evaluar(e, asig("AGUA", 450_000_000)).motivo, /\$450\.000\.000 > disponible \$400\.000\.000/);
  assert.ok(evaluar(e, asig("SAL", 1, { aprobaciones: ["u2"] })).aceptado);
  assert.ok(evaluar(e, asig("ALB", 50_000_000)).aceptado);
  assert.equal(evaluar(e, asig("SAL", 1, { aprobaciones: ["u1"] })).regla, "FIRMAS"); // firmas distintas
});

test("reducción que deja el total en 0 o menos se rechaza", () => {
  assert.equal(evaluar(base(), { tipo: "REDUCCION", id: "r", monto: 2_000_000_000, usuario: "u", motivo: "m" }).regla, "TOTAL");
});

test("propiedad: 3.000 eventos al azar nunca dejan una asignación sobre el tope ni pesos que no sumen 100 %", () => {
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const rubros = Object.keys(PESOS);
  let e = base();
  for (let i = 0; i < 3000; i++) {
    const x = rnd();
    const s = x < 0.7
      ? asig(rubros[Math.floor(rnd() * rubros.length)], 1 + Math.floor(rnd() * 60_000_000), { id: `a${i}`, aprobaciones: rnd() < 0.5 ? ["u2"] : [] })
      : { tipo: (x < 0.85 ? "ADICION" : "REDUCCION") as "ADICION" | "REDUCCION", id: `p${i}`, monto: 1 + Math.floor(rnd() * 500_000_000), usuario: "u", motivo: "m" };
    const antes = e;
    const d = evaluar(e, s);
    e = d.aceptado ? aplicar(e, d.eventos) : e;
    assert.ok(e.total > 0);
    assert.equal(Object.values(e.pesos).reduce((a, b) => a + b, 0), PPM);
    if (d.aceptado && s.tipo === "ASIGNACION") assert.ok(e.comprometido[s.rubro] <= tope(e, s.rubro), `I1 en ${s.id}`);
    if (d.aceptado && s.tipo === "REDUCCION")
      for (const r of rubros) // todo rubro sobre el tope quedó marcado: ahora o ya estaba sobregirado
        if ((e.comprometido[r] ?? 0) > tope(e, r))
          assert.ok(d.eventos.some((v) => v.tipo === "SOBREGIRO" && v.rubro === r) || semaforo(antes, r) === "SOBREGIRADO", `SOBREGIRO de ${r} en ${s.id}`);
  }
});

// ── Reserva y salidas del sobregiro (PARAMETROS §2, ADR 0005) ─────────────────────────────────────────────

const red = (monto: number, id = "r"): Solicitud => ({ tipo: "REDUCCION", id, monto, usuario: "coord1", motivo: "retiro" });
const add = (monto: number, id = "x"): Solicitud => ({ tipo: "ADICION", id, monto, usuario: "coord1", motivo: "aporte" });
const paso = (e: Estado, s: Solicitud) => {
  const d = evaluar(e, s);
  assert.ok(d.aceptado, `${s.tipo} rechazado: ${d.regla} ${d.motivo}`);
  return aplicar(e, d.eventos);
};

test("bug de la reserva: tras −400 M y +700 M la reserva vuelve a tener peso (antes quedaba en 0 % para siempre)", () => {
  let e = paso(base(), red(400_000_000));
  assert.equal(e.pesos.RES, 0);
  assert.equal(e.pesos_base.RES, 50_000, "el recorte consume la reserva pero no toca su peso base");
  e = paso(e, add(700_000_000));
  assert.equal(e.total, 2_300_000_000);
  // 5 % de la adición, salvo el redondeo a ppm (un ppm de 2.300 M son $2.300; PARAMETROS §12).
  assert.ok(Math.abs(tope(e, "RES") - 35_000_000) <= e.total / PPM, `tope RES ${tope(e, "RES")}`);
  assert.ok(e.pesos.RES > 0);
  // Con adiciones sucesivas los pesos vigentes convergen a los base.
  for (let i = 0; i < 40; i++) e = paso(e, add(2_000_000_000, `x${i}`));
  assert.ok(Math.abs(e.pesos.RES - 50_000) < 1_000, `RES ${e.pesos.RES} ppm tras 40 adiciones`);
});

test("sin recorte previo, la adición no reprograma (pesos vigentes = base)", () => {
  const d = evaluar(base(), add(300_000_000));
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["ADICION"]);
});

test("reserva_absorbe_reducciones_primero = 0: la reserva entra al reparto proporcional como uno más", () => {
  const e = { ...base(), prm: { ...prm, reserva_absorbe_reducciones_primero: 0 } };
  const d = evaluar(e, red(400_000_000));
  assert.deepEqual(d.eventos[1].pesos, PESOS);
});

test("recorte proporcional: deja SAL sobregirado aunque AGUA tenga saldo, y el SOBREGIRO dice cuánto hay para moverle", () => {
  const e = base({ ALB: 350_000_000, SAL: 380_000_000, LOG: 168_420_800 });
  const d = evaluar(e, red(400_000_000));
  const sob = d.eventos.find((v) => v.tipo === "SOBREGIRO")!;
  assert.equal(sob.rubro, "SAL");
  assert.match(sob.motivo, /sobregiro \$43\.158\.400\. Resolver: mover peso \(hay \$[\d.]+ disponibles en otros rubros\)/);
});

// Estado del escenario tras el recorte: SAL sobregirado en 43.158.400.
const trasRecorte = () => {
  const e = base({ ALB: 350_000_000, SAL: 380_000_000, LOG: 168_420_800 });
  e.asignaciones = {
    s1: { rubro: "SAL", proveedor_nit: "900", monto: 380_000_000, facturado: 300_000_000, causado: 0, pagado: 0 },
    l1: { rubro: "LOG", proveedor_nit: "900", monto: 168_420_800, facturado: 0, causado: 0, pagado: 0 },
  };
  return paso(e, red(400_000_000));
};
type Reprog = Extract<Solicitud, { tipo: "REPROGRAMACION" }>;
const mover = (e: Estado, de: string, a: string, ppm: number, extra: Partial<Reprog> = {}): Reprog =>
  ({ tipo: "REPROGRAMACION", id: "rp", usuario: "coord1", motivo: "cubrir SAL", pesos: { ...e.pesos, [de]: e.pesos[de] - ppm, [a]: e.pesos[a] + ppm }, ...extra });

test("salida 1, reprogramación: mover peso de AGUA a SAL resuelve el sobregiro y desbloquea", () => {
  const e = trasRecorte();
  assert.ok(pendienteDeResolver(e, "SAL"));
  const ppm = Math.ceil((sobregiro(e, "SAL") * PPM) / e.total) + 1;
  const d = evaluar(e, mover(e, "AGUA", "SAL", ppm));
  assert.ok(d.aceptado, d.motivo);
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["REPROGRAMACION", "DESBLOQUEO"]);
  assert.match(d.eventos[0].motivo, /SAL 21,05 % → 23,75 %/);
  const n = aplicar(e, d.eventos);
  assert.equal(sobregiro(n, "SAL"), 0);
  assert.equal(n.pesos_base.RES, 50_000, "mover AGUA→SAL no borra la reserva consumida de los pesos base");
  assert.equal(n.pesos_base.SAL - n.pesos_base.AGUA, 200_000 + ppm - (200_000 - ppm));
});

test("salida 1: reglas de la reprogramación manual", () => {
  const e = trasRecorte();
  const casos: [Solicitud, string, RegExp][] = [
    [{ ...mover(e, "AGUA", "SAL", 1000), pesos: { ...e.pesos, SAL: e.pesos.SAL + 1 } }, "PESOS", /suman 100 % y 0,0001 %|deben sumar 100 %/],
    [{ ...mover(e, "AGUA", "SAL", 1000), pesos: { AGUA: PPM } }, "PESOS", /exactamente los rubros/],
    [{ ...mover(e, "AGUA", "SAL", 1000), pesos: { ...e.pesos, AGUA: -1, SAL: e.pesos.SAL + e.pesos.AGUA + 1 } }, "PESOS", /AGUA no tiene peso suficiente/],
    [{ ...mover(e, "AGUA", "SAL", 1000), pesos_previos: PESOS }, "CONCURRENCIA", /los pesos cambiaron/],
    [mover(e, "AGUA", "SAL", 0), "PESOS", /no cambia/],
    // Bajar LOG (comprometido 168 M, tope ~168 M) lo deja sobregirado: sin marca se rechaza, con marca pasa.
    [mover(e, "LOG", "SAL", 50_000), "SOBREGIRO", /LOG quedaría con tope .* marcarlo explícitamente/],
  ];
  for (const [s, regla, re] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.regla, regla, d.motivo);
    assert.match(d.motivo, re);
    assert.equal(d.eventos[0].tipo, "RECHAZO");
  }
  const marcado = evaluar(e, mover(e, "LOG", "SAL", 50_000, { marcar_sobregiro: ["LOG"] }));
  assert.ok(marcado.aceptado, marcado.motivo);
  assert.deepEqual(marcado.eventos.filter((v) => v.tipo === "SOBREGIRO").map((v) => v.rubro), ["LOG"]);
});

test("salida 1: subir la reserva es libre; bajarla exige las firmas de la reserva", () => {
  let e = base();
  const bajar = mover(e, "RES", "SAL", 10_000);
  assert.equal(evaluar(e, bajar).regla, "FIRMAS");
  assert.ok(evaluar(e, { ...bajar, aprobaciones: ["aprob1"] }).aceptado);
  assert.equal(evaluar(e, { ...bajar, aprobaciones: ["coord1"] }).regla, "FIRMAS", "la propia firma no cuenta dos veces");
  e = paso(e, mover(e, "SAL", "RES", 10_000));
  assert.equal(e.pesos_base.RES, 60_000);
});

test("salida 2, liberación: solo saldo no facturado, desbloquea y queda en el libro", () => {
  const e = trasRecorte();
  const lib = (monto: number, asignacion_id = "s1"): Solicitud => ({ tipo: "LIBERACION", id: "lb", asignacion_id, monto, usuario: "coord1", motivo: "saldo no ejecutado" });
  const mucho = evaluar(e, lib(80_000_001));
  assert.equal(mucho.regla, "LIBERACION");
  assert.match(mucho.motivo, /asignado \$380\.000\.000, facturado \$300\.000\.000, liberable \$80\.000\.000/);
  assert.equal(mucho.eventos[0].rubro, "SAL");
  assert.equal(evaluar(e, lib(1, "no-existe")).regla, "ASIGNACION");
  // Liberar justo el sobregiro deja SAL al 100 %: pasa a BLOQUEADO, sigue cerrado y no hay DESBLOQUEO.
  const justo = evaluar(e, lib(sobregiro(e, "SAL")));
  assert.deepEqual(justo.eventos.map((v) => `${v.tipo}:${v.rubro}`), ["LIBERACION:SAL"]);
  assert.equal(semaforo(aplicar(e, justo.eventos), "SAL"), "BLOQUEADO");
  const d = evaluar(e, lib(sobregiro(e, "SAL") + 30_000_000));
  assert.ok(d.aceptado);
  assert.deepEqual(d.eventos.map((v) => `${v.tipo}:${v.rubro}`), ["LIBERACION:SAL", "DESBLOQUEO:SAL"]);
  const n = aplicar(e, d.eventos);
  assert.equal(n.asignaciones.s1.monto, 380_000_000 - 73_158_400);
  assert.equal(semaforo(n, "SAL"), "ALERTA");
});

test("salida 3, aceptar el sobregiro: justificación y dos firmas; sale de la cola pero sigue bloqueado", () => {
  const e = trasRecorte();
  const ac = (extra = {}): Solicitud => ({ tipo: "ACEPTAR_SOBREGIRO", id: "ac", rubro: "SAL", usuario: "coord1", motivo: "brigadas ya contratadas", ...extra });
  assert.equal(evaluar(e, ac()).regla, "FIRMAS");
  assert.equal(evaluar(e, ac({ aprobaciones: ["coord1"] })).regla, "FIRMAS");
  assert.equal(evaluar(e, ac({ aprobaciones: ["aprob1"], motivo: "  " })).regla, "JUSTIFICACION");
  assert.equal(evaluar(e, ac({ rubro: "AGUA", aprobaciones: ["aprob1"] })).regla, "SOBREGIRO");
  const d = evaluar(e, ac({ aprobaciones: ["aprob1"] }));
  assert.ok(d.aceptado, d.motivo);
  assert.equal(d.eventos[0].tipo, "SOBREGIRO");
  assert.equal(d.eventos[0].regla, "ACEPTADO");
  assert.equal(d.eventos[0].monto, 43_158_400);
  const n = aplicar(e, d.eventos);
  assert.ok(!pendienteDeResolver(n, "SAL"));
  assert.equal(semaforo(n, "SAL"), "SOBREGIRADO");
  assert.equal(evaluar(n, asig("SAL", 1, { aprobaciones: ["u2"] })).regla, "CUPO", "aceptado no reabre el rubro");
  assert.equal(evaluar(n, ac({ aprobaciones: ["aprob1"] })).regla, "SOBREGIRO", "no se acepta dos veces");
  // Un recorte posterior que agranda el sobregiro lo devuelve a la cola.
  const m = paso(n, red(100_000_000, "r2"));
  assert.ok(pendienteDeResolver(m, "SAL"));
});

test("propiedad: 4.000 operaciones al azar (incluidas reprogramación, liberación y aceptación) no rompen las invariantes", () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const elegir = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const rubros = Object.keys(PESOS);
  let e = base();
  const marcados = new Set<string>(); // rubros con un SOBREGIRO en el libro y todavía sobre el tope
  const aceptados: Record<string, number> = {};
  let recuperaciones = 0; // adiciones que subieron el peso de la reserva consumida
  for (let i = 0; i < 4000; i++) {
    const x = rnd();
    const firmas = rnd() < 0.5 ? ["u2"] : [];
    let s: Solicitud;
    if (x < 0.45) s = asig(elegir(rubros), 1 + Math.floor(rnd() * 60_000_000), { id: `a${i}`, aprobaciones: firmas });
    else if (x < 0.6) s = add(1 + Math.floor(rnd() * 500_000_000), `p${i}`);
    else if (x < 0.75) s = red(1 + Math.floor(rnd() * 500_000_000), `p${i}`);
    else if (x < 0.85) {
      const de = elegir(rubros), a = elegir(rubros);
      const ppm = Math.min(e.pesos[de], Math.floor(rnd() * 80_000));
      s = { tipo: "REPROGRAMACION", id: `rp${i}`, usuario: "u1", motivo: "m", aprobaciones: firmas,
        pesos: { ...e.pesos, [de]: e.pesos[de] - ppm, [a]: e.pesos[a] + (de === a ? ppm : 0) + (de === a ? -ppm : ppm) },
        marcar_sobregiro: rnd() < 0.3 ? [de] : [] };
    } else if (x < 0.95) {
      const ids = Object.keys(e.asignaciones);
      s = { tipo: "LIBERACION", id: `l${i}`, asignacion_id: ids.length ? elegir(ids) : "nada", monto: 1 + Math.floor(rnd() * 40_000_000), usuario: "u1", motivo: "m" };
    } else s = { tipo: "ACEPTAR_SOBREGIRO", id: `s${i}`, rubro: elegir(rubros), usuario: "u1", motivo: "m", aprobaciones: firmas };

    const antes = e;
    const d = evaluar(e, s);
    if (!d.aceptado) {
      assert.deepEqual(d.eventos.map((v) => v.tipo), ["RECHAZO"]);
      assert.ok(d.regla && d.motivo, "todo rechazo trae regla y motivo");
      continue;
    }
    e = aplicar(e, d.eventos);
    aceptados[s.tipo] = (aceptados[s.tipo] ?? 0) + 1;
    // Facturas simuladas: una parte de cada asignación nueva ya está facturada (la liberación no puede tocarla).
    if (s.tipo === "ASIGNACION") e.asignaciones[s.id].facturado = Math.floor(s.monto * rnd());
    if (s.tipo === "ADICION" && e.pesos.RES > antes.pesos.RES) recuperaciones++;

    assert.ok(e.total > 0);
    assert.equal(Object.values(e.pesos).reduce((a, b) => a + b, 0), PPM, `Σ pesos en ${s.id}`);
    assert.equal(Object.values(e.pesos_base).reduce((a, b) => a + b, 0), PPM, `Σ pesos base en ${s.id}`);
    for (const v of d.eventos) if (v.tipo === "SOBREGIRO") marcados.add(v.rubro);
    for (const r of rubros) {
      // I1: comprometido ≤ tope salvo rubros marcados SOBREGIRADO en el libro.
      if (sobregiro(e, r) === 0) marcados.delete(r);
      else assert.ok(marcados.has(r), `I1: ${r} sobre el tope sin SOBREGIRO tras ${s.tipo} ${s.id}`);
      const suma = Object.values(e.asignaciones).filter((a) => a.rubro === r).reduce((a, b) => a + b.monto, 0);
      assert.equal(e.comprometido[r] ?? 0, suma, `comprometido de ${r} = Σ asignaciones`);
    }
    if (s.tipo === "ASIGNACION") assert.ok(e.comprometido[s.rubro] <= tope(e, s.rubro), `I1 en ${s.id}`);
    // I2 por asignación: nunca se libera lo facturado.
    for (const [id, a] of Object.entries(e.asignaciones)) assert.ok(a.facturado <= a.monto && a.monto >= 0, `I2 en ${id}`);
  }
  for (const t of ["ASIGNACION", "ADICION", "REDUCCION", "REPROGRAMACION", "LIBERACION", "ACEPTAR_SOBREGIRO"])
    assert.ok((aceptados[t] ?? 0) > 5, `la corrida acepta ${t}: ${aceptados[t] ?? 0}`);
  assert.ok(recuperaciones > 10, `adiciones que recuperaron la reserva: ${recuperaciones}`);
});

// ── Ciclo factura → recibido → pago (PARAMETROS §2 inv. 2–4, §3 D1–D3, §4 sobreprecio, §6 constancia, §17 R1) ──────

// Líneas tal como las completa libro.ts (techo del catálogo de demo).
const carpa = (cantidad: number, precio: number, linea = 1): Linea =>
  ({ linea, item: "CARPA_4P", nombre: "Carpa familiar 4 personas", cantidad, precio_unitario: precio, techo: 980_000 });
type Fac = Extract<Solicitud, { tipo: "FACTURA" }>;
const fac = (extra: Partial<Fac> = {}): Fac => ({ tipo: "FACTURA", id: "ev-f1", factura_id: "f1", asignacion_id: "a1", nit: "900100001",
  numero: "FE-1001", cufe: "cufe-1001", sha256: "sha-1001", fecha_emision: "2026-08-11", lineas: [carpa(20, 980_000)], usuario: "compras1", motivo: "factura", ...extra });
const rec = (cantidades: Record<number, number> = { 1: 20 }, extra = {}): Solicitud => ({ tipo: "RECIBIDO", id: "ev-r1", factura_id: "f1", lugar: "Bodega Quibdó",
  evidencia: "foto-1001.jpg", cantidades, lineas: [carpa(20, 980_000)], usuario: "receptor1", motivo: "recibido", ...extra });
const pago = (monto: number, extra = {}): Solicitud => ({ tipo: "PAGO", id: "ev-p1", factura_id: "f1", monto, lineas: [carpa(20, 980_000)], usuario: "pagador1", motivo: "giro", ...extra });
const conAsignacion = () => {
  const e = base({ ALB: 50_000_000 });
  e.asignaciones = { a1: { rubro: "ALB", proveedor_nit: "900100001", monto: 50_000_000, facturado: 0, causado: 0, pagado: 0 } };
  return e;
};

test("ciclo feliz: factura → recibido → pago mueve facturado, causado y pagado de la asignación y la factura", () => {
  let e = paso(conAsignacion(), fac());
  assert.equal(e.asignaciones.a1.facturado, 19_600_000);
  e = paso(e, rec());
  assert.equal(e.facturas.f1.causado, 19_600_000);
  assert.deepEqual(e.facturas.f1.receptores, ["receptor1"]);
  e = paso(e, pago(19_600_000));
  assert.equal(e.facturas.f1.pagado, 19_600_000);
  assert.equal(e.asignaciones.a1.pagado, 19_600_000);
  const d = evaluar(e, pago(1, { id: "ev-p2" }));
  assert.equal(d.regla, "I3");
  assert.match(d.motivo, /pago \$1 > causado sin pagar \$0/);
});

test("invariantes 2 y 4 en FACTURA: asignación existente, mismo proveedor y Σ facturas ≤ asignado", () => {
  const e = conAsignacion();
  const casos: [Fac, string, RegExp][] = [
    [fac({ asignacion_id: "no-existe" }), "I4", /no cuelga de ninguna asignación existente/],
    [fac({ nit: "800999999" }), "I4", /NIT 800999999 y la asignación a1 es del proveedor 900100001/],
    [fac({ lineas: [carpa(60, 980_000)] }), "I2", /facturado \$0 \+ esta factura \$58\.800\.000 = \$58\.800\.000 > asignado \$50\.000\.000/],
    [fac({ cufe: " " }), "FACTURA", /exige número y CUFE/],
    [fac({ lineas: [] }), "FACTURA", /no trae líneas/],
    [fac({ lineas: [carpa(0, 980_000)] }), "FACTURA", /línea 1 inválida/],
  ];
  for (const [s, regla, re] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.regla, regla, d.motivo);
    assert.match(d.motivo, re);
    assert.equal(d.eventos[0].tipo, "RECHAZO");
    assert.equal(d.eventos[0].factura_id, "f1", "el rechazo queda colgado de la factura intentada");
  }
  // Dos facturas que juntas superan la asignación: la segunda se rechaza (I2 acumulado).
  const e2 = paso(e, fac({ lineas: [carpa(40, 980_000)] }));
  assert.equal(evaluar(e2, fac({ id: "ev-f2", factura_id: "f2", numero: "FE-1002", cufe: "c2", sha256: "s2", lineas: [carpa(12, 980_000)] })).regla, "I2");
});

test("D1, D2, D3: CUFE, NIT + número y archivo repetidos se rechazan con alerta BLOQUEA", () => {
  const e = paso(conAsignacion(), fac());
  const otra = (x: Partial<Fac>) => fac({ id: "ev-f2", factura_id: "f2", numero: "FE-2000", cufe: "cufe-2000", sha256: "sha-2000", lineas: [carpa(1, 980_000)], ...x });
  const casos: [Fac, string, RegExp][] = [
    [otra({ cufe: "CUFE-1001" }), "D1", /CUFE repetido: la factura FE-2000 repite el CUFE de la FE-1001 \(f1\)/], // misma factura con otro número
    [otra({ numero: "fe-1001" }), "D2", /Número \+ NIT repetido/],
    [otra({ sha256: "sha-1001" }), "D3", /Archivo idéntico/],
  ];
  for (const [s, regla, re] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.regla, regla, d.motivo);
    assert.match(d.motivo, re);
    assert.deepEqual(d.alertas?.map((a) => `${a.regla}:${a.nivel}:${a.entidad_id}`), [`${regla}:BLOQUEA:f2`]);
  }
  assert.ok(evaluar(e, otra({})).aceptado);
  assert.ok(evaluar(e, otra({ sha256: "" })).aceptado, "sin hash no hay D3");
});

test("una factura rechazada no cuenta como previa para D1–D3", () => {
  const e = conAsignacion();
  assert.equal(evaluar(e, fac({ lineas: [carpa(60, 980_000)] })).regla, "I2");
  assert.ok(evaluar(e, fac()).aceptado, "la corrección con el mismo número y CUFE pasa");
});

test("invariante 3 y constancia (§6): sin recibido no hay pago; constancia incompleta; recibido parcial causa solo lo recibido", () => {
  let e = paso(conAsignacion(), fac());
  const sin = evaluar(e, pago(19_600_000));
  assert.equal(sin.regla, "I3");
  assert.match(sin.motivo, /FE-1001 no tiene constancia de recibido \(PENDIENTE_SOPORTE\)/);
  assert.equal(sin.eventos[0].rubro, "ALB");

  assert.match(evaluar(e, rec({}, { lugar: "", evidencia: "" })).motivo, /falta dónde, foto o firma, cantidad recibida de la línea 1/);
  assert.equal(evaluar(e, rec({ 1: 0 })).regla, "CONSTANCIA");
  assert.equal(evaluar(e, rec({ 1: 20 }, { factura_id: "f9" })).regla, "FACTURA");

  const parcial = evaluar(e, rec({ 1: 18 }));
  assert.ok(parcial.aceptado);
  assert.equal(parcial.eventos[0].monto, 17_640_000);
  assert.match(parcial.eventos[0].motivo, /causa \$17\.640\.000 de \$19\.600\.000 · faltan 2 Carpa/);
  assert.deepEqual(parcial.alertas?.map((a) => `${a.regla}:${a.nivel}`), ["CANTIDAD:ALERTA"]);
  assert.equal(evaluar(e, rec({ 1: 25 })).eventos[0].monto, 19_600_000, "nunca causa más de lo facturado");

  e = aplicar(e, parcial.eventos);
  assert.equal(evaluar(e, rec({ 1: 2 }, { id: "ev-r2", usuario: "receptor2" })).regla, "RECIBIDO", "una constancia por factura");
  assert.equal(evaluar(e, pago(19_600_000)).regla, "I3", "no se paga más que lo causado");
  assert.ok(evaluar(e, pago(17_640_000)).aceptado);
});

test("separación de funciones: quien registró el recibido no paga (R1)", () => {
  const e = paso(paso(conAsignacion(), fac()), rec({ 1: 20 }, { usuario: "multi1" }));
  const d = evaluar(e, pago(19_600_000, { usuario: "multi1" }));
  assert.equal(d.regla, "R1");
  assert.match(d.motivo, /multi1 registró el recibido de la factura FE-1001 y no puede registrar su pago/);
  assert.ok(evaluar(e, pago(19_600_000)).aceptado);
});

test("sobreprecio contra el techo: > sobreprecio_bloqueo retiene el pago con el número; > sobreprecio_alerta paga y alerta", () => {
  const caro = [carpa(10, 1_850_000)];
  let e = paso(conAsignacion(), fac({ lineas: caro }));
  const f = evaluar(conAsignacion(), fac({ lineas: caro }));
  assert.match(f.eventos[0].motivo, /pago retenido: Carpa familiar 4 personas a \$1\.850\.000; techo \$980\.000 \(\+89 %\)/);
  assert.deepEqual(f.alertas?.map((a) => `${a.regla}:${a.nivel}:${a.valor}:${a.umbral}`), ["SOBREPRECIO:BLOQUEA:1.8878:1.5"]);
  e = paso(e, rec({ 1: 10 }, { lineas: caro }));
  const d = evaluar(e, pago(18_500_000, { lineas: caro }));
  assert.equal(d.regla, "SOBREPRECIO");
  assert.equal(d.motivo, "Carpa familiar 4 personas a $1.850.000; techo $980.000 (+89 %) > límite ×1,5: pago retenido hasta resolución autorizada");

  const algo = [carpa(10, 1_200_000)]; // +22 %: entre alerta (1,2) y bloqueo (1,5)
  let e2 = paso(paso(conAsignacion(), fac({ lineas: algo })), rec({ 1: 10 }, { lineas: algo }));
  const ok = evaluar(e2, pago(12_000_000, { lineas: algo }));
  assert.ok(ok.aceptado);
  assert.match(ok.eventos[0].motivo, /alerta: Carpa familiar 4 personas a \$1\.200\.000; techo \$980\.000 \(\+22 %\)/);
  assert.deepEqual(ok.alertas?.map((a) => `${a.regla}:${a.nivel}`), ["SOBREPRECIO:ALERTA"]);
  // Sin techo vigente (SIN_REFERENCIA) no se retiene; con un umbral de emergencia más laxo, tampoco.
  const sinTecho = [{ ...carpa(10, 1_850_000), techo: null }];
  e2 = paso(paso(conAsignacion(), fac({ lineas: sinTecho })), rec({ 1: 10 }, { lineas: sinTecho }));
  assert.ok(evaluar(e2, pago(18_500_000, { lineas: sinTecho })).aceptado);
  assert.ok(evaluar({ ...e, prm: { ...prm, sobreprecio_bloqueo: 2 } }, pago(18_500_000, { lineas: caro })).aceptado);
});

test("alerta BLOQUEA abierta sobre la factura retiene el pago (I6)", () => {
  const e = paso(paso(conAsignacion(), fac()), rec());
  const d = evaluar(e, pago(1, { bloqueos: [{ regla: "D4", detalle: "casi duplicado de FE-0999" }] }));
  assert.equal(d.regla, "D4");
  assert.match(d.motivo, /alerta D4 abierta sobre la factura FE-1001: casi duplicado/);
});

test("propiedad: 3.000 pasos de asignación, factura, recibido, pago y liberación nunca rompen las invariantes 2–4", () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const elegir = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const nits = ["900", "901"];
  const usuarios = ["u1", "u2", "u3"];
  let e = base();
  const lineasDe: Record<string, Linea[]> = {};
  const aceptados: Record<string, number> = {};
  for (let i = 0; i < 3000; i++) {
    const x = rnd();
    const facs = Object.keys(e.facturas), asigs = Object.keys(e.asignaciones);
    let s: Solicitud;
    if (x < 0.2) s = asig(elegir(["AGUA", "ALB", "ALI"]), 1 + Math.floor(rnd() * 40_000_000), { id: `a${i}`, proveedor: { ...prov(), nit: elegir(nits) }, aprobaciones: ["u2"] });
    else if (x < 0.5) {
      const lineas = [carpa(1 + Math.floor(rnd() * 10), 500_000 + Math.floor(rnd() * 1_500_000))];
      lineasDe[`f${i}`] = lineas;
      s = fac({ id: `ef${i}`, factura_id: `f${i}`, asignacion_id: asigs.length && rnd() < 0.9 ? elegir(asigs) : "nada", nit: elegir(nits),
        numero: `N${Math.floor(rnd() * 400)}`, cufe: `C${Math.floor(rnd() * 400)}`, sha256: rnd() < 0.5 ? `S${Math.floor(rnd() * 400)}` : "", lineas });
    } else if (x < 0.7 && facs.length) {
      const f = elegir(facs);
      s = rec({ 1: Math.floor(rnd() * 12) }, { id: `er${i}`, factura_id: f, lineas: lineasDe[f], usuario: elegir(usuarios) });
    } else if (x < 0.9 && facs.length) {
      const f = elegir(facs);
      s = pago(1 + Math.floor(rnd() * 15_000_000), { id: `ep${i}`, factura_id: f, lineas: lineasDe[f], usuario: elegir(usuarios) });
    } else s = { tipo: "LIBERACION", id: `l${i}`, asignacion_id: asigs.length ? elegir(asigs) : "nada", monto: 1 + Math.floor(rnd() * 20_000_000), usuario: "u1", motivo: "m" };

    const d = evaluar(e, s);
    if (!d.aceptado) { assert.ok(d.regla && d.motivo && d.eventos[0].tipo === "RECHAZO"); continue; }
    aceptados[s.tipo] = (aceptados[s.tipo] ?? 0) + 1;
    e = aplicar(e, d.eventos);
    for (const [id, a] of Object.entries(e.asignaciones)) {
      assert.ok(a.causado <= a.facturado && a.facturado <= a.monto, `I2 en ${id}: causado ${a.causado}, facturado ${a.facturado}, asignado ${a.monto}`);
      assert.ok(a.pagado <= a.causado, `I3 en ${id}`);
    }
    for (const [id, f] of Object.entries(e.facturas)) {
      const a = e.asignaciones[f.asignacion_id];
      assert.ok(a && a.proveedor_nit === f.nit, `I4 en ${id}`);
      assert.ok(f.pagado <= f.causado && f.causado <= f.total, `I3 en ${id}`);
      assert.ok(f.pagado === 0 || !f.receptores.includes(""), `R1 en ${id}`);
    }
    const cufes = Object.values(e.facturas).map((f) => f.cufe.toUpperCase());
    assert.equal(new Set(cufes).size, cufes.length, "D1: ningún CUFE dos veces entre las aceptadas");
    if (s.tipo === "PAGO") assert.ok(!e.facturas[s.factura_id].receptores.includes(s.usuario), "R1: quien recibió no pagó");
  }
  for (const t of ["ASIGNACION", "FACTURA", "RECIBIDO", "PAGO", "LIBERACION"]) assert.ok((aceptados[t] ?? 0) > 5, `la corrida acepta ${t}: ${aceptados[t] ?? 0}`);
});
