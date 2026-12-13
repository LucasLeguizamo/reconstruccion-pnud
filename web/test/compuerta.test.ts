// Tests de la compuerta pura. Correr: pnpm test (node --test, sin dependencias).
import { test } from "node:test";
import assert from "node:assert/strict";
import { patrimonioDeRues, type Rues } from "../lib/croma/senales.ts";
import { aplicar, capacidad, evaluar, historialSecop, type Historial, normNumero, pendienteDeResolver, pideFirma, reversoPorConcurrencia, semaforo, sobregiro, tope, PPM, type Actor, type AlertaGuardada, type Estado, type Linea, type Proveedor, type Solicitud, senalesAsignacion, sobreprecioMercado } from "../lib/compuerta.ts";

// Mismos valores que la semilla v1 de `parametros` (PARAMETROS §2, §3, §4, §5 y §8).
const prm = {
  umbral_alerta: 0.8, umbral_critico: 0.95, umbral_bloqueo: 1, aprobaciones_critico: 2, aprobaciones_reserva: 2,
  aprobaciones_proveedor_alerta: 2, aprobaciones_sobregiro: 2, reserva_absorbe_reducciones_primero: 1,
  sobreprecio_alerta: 1.2, sobreprecio_bloqueo: 1.5, tolerancia_cantidad: 0, monto_max_temprano: 0.1, monto_max_tardio: 0.03, dias_inscripcion_temprana: 30, rubro_reserva: "RES",
  adicion_monto_segunda_firma: 200_000_000, aprobaciones_adicion: 2, dup_tolerancia_total: 0.01, dup_ventana_dias: 7, dup_similitud_items: 0.8,
  dup_tolerancia_cantidad: 0.01, dup_tolerancia_precio: 0.01, fracc_ventana_dias: 7, aprobaciones_fraccionamiento: 2, aprobaciones_resolver_alerta: 2,
  // S9 capacidad: claves de A17/A27 (PARAMETROS §21), ADR 0014.
  aud_capacidad_multiplo: 10, aud_capacidad_multiplo_grave: 50, aud_puntos_A17: 20, aud_puntos_A27: 40,
  // S10 historial (PARAMETROS §5, ADR 0026).
  gate_historial_nivel_min: "ALTO",
  s2_puntos: 20, s4_puntos: 15, s6_puntos: 10, s4_multiplo: 5, s6_concentracion: 0.3, score_alerta_min: 30, score_no_validado_min: 60,
  // S10 por regla, sin importar el nivel (PARAMETROS §5, ADR 0033).
  gate_historial_reglas_firma: "A32",
};
const PESOS = { AGUA: 200000, ALB: 250000, SAL: 200000, ALI: 200000, LOG: 100000, RES: 50000 };
// Actores (PARAMETROS §8): «coop» verificado con compromiso holgado para las adiciones de los tests de recálculo.
const ACTORES: Record<string, Actor> = {
  coop: { id: "coop", estado: "VERIFICADO", compromiso_monto: 1_000_000_000_000_000, aportado: 0 },
  ong: { id: "ong", estado: "VERIFICADO", compromiso_monto: 300_000_000, aportado: 0 },
  anun: { id: "anun", estado: "ANUNCIADO", compromiso_monto: 500_000_000, aportado: 0 },
  ret: { id: "ret", estado: "RETIRADO", compromiso_monto: 400_000_000, aportado: 400_000_000 },
};
const HOY = "2026-12-12";
// Rol APROBADOR vigente (roles_vigentes): solo ellos firman (ADR 0008).
const APROBADORES = ["aprob1", "aprob2", "u2"];
const base = (comprometido: Record<string, number> = {}): Estado =>
  ({ emergencia_id: "t", declaratoria: "2026-08-10", hoy: HOY, total: 2_000_000_000, pesos: { ...PESOS }, pesos_base: { ...PESOS }, comprometido,
     sobregiro_aceptado: {}, asignaciones: {}, facturas: {}, actores: structuredClone(ACTORES), aprobadores: APROBADORES, prm });
const prov = (estado: Proveedor["estado"] = "VALIDADO", fecha_inscripcion = "2026-08-12"): Proveedor => ({ nit: "900", estado, fecha_inscripcion });
const asig = (rubro: string, monto: number, extra = {}) =>
  ({ tipo: "ASIGNACION" as const, id: "a", rubro, monto, proveedor: prov(), usuario: "u1", motivo: "m", ...extra });

test("recorte de $400 M del escenario: reserva absorbe, pesos del libro y SAL sobregirado", () => {
  const e = base({ ALB: 350_000_000, SAL: 380_000_000, LOG: 168_420_800 });
  const d = evaluar(e, { tipo: "REDUCCION", id: "r", monto: 400_000_000, usuario: "u", motivo: "retiro", aprobaciones: ["aprob1"] });
  assert.ok(d.aceptado);
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["REDUCCION", "REPROGRAMACION", "SOBREGIRO"]);
  assert.deepEqual(d.eventos[1].pesos, { AGUA: 210526, ALB: 263159, SAL: 210526, ALI: 210526, LOG: 105263, RES: 0 });
  assert.equal(d.eventos[2].rubro, "SAL");
  assert.equal(d.eventos[2].monto, 43_158_400);
  const despues = aplicar(e, d.eventos);
  assert.equal(semaforo(despues, "LOG"), "BLOQUEADO");

  const a = evaluar(despues, { tipo: "ADICION", id: "x", monto: 300_000_000, usuario: "u", motivo: "adición", actor_id: "coop", aprobaciones: ["aprob1"] });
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
      : { tipo: (x < 0.85 ? "ADICION" : "REDUCCION") as "ADICION" | "REDUCCION", id: `p${i}`, monto: 1 + Math.floor(rnd() * 500_000_000), usuario: "u", motivo: "m",
          actor_id: "coop", aprobaciones: ["aprob1"] };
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

// Con firma: un recorte que consume reserva exige aprobaciones_reserva (ADR 0008).
const red = (monto: number, id = "r"): Solicitud => ({ tipo: "REDUCCION", id, monto, usuario: "coord1", motivo: "retiro", aprobaciones: ["aprob1"] });
const add = (monto: number, id = "x"): Solicitud => ({ tipo: "ADICION", id, monto, usuario: "coord1", motivo: "aporte", actor_id: "coop", aprobaciones: ["aprob1"] });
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
    s1: { rubro: "SAL", proveedor_nit: "900", monto: 380_000_000, facturado: 300_000_000, causado: 0, pagado: 0, fecha: HOY },
    l1: { rubro: "LOG", proveedor_nit: "900", monto: 168_420_800, facturado: 0, causado: 0, pagado: 0, fecha: HOY },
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
    else if (x < 0.6) // ataque de la adición inventada: actores sin verificar, retirados, inexistentes o sin firma
      s = { tipo: "ADICION", id: `p${i}`, monto: 1 + Math.floor(rnd() * 500_000_000), usuario: "coord1", motivo: "aporte",
        actor_id: elegir(["coop", "coop", "coop", "ong", "anun", "ret", "", "fantasma"]), aprobaciones: firmas };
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
    if (s.tipo === "ADICION") {
      const a = antes.actores[s.actor_id ?? ""];
      assert.ok(a?.estado === "VERIFICADO", `adición aceptada de un actor no verificado: ${s.actor_id}`);
      assert.ok(s.monto <= prm.adicion_monto_segunda_firma || (s.aprobaciones ?? []).length > 0, `adición grande con una firma en ${s.id}`);
    }
    for (const a of Object.values(e.actores)) assert.ok(a.aportado <= a.compromiso_monto, `${a.id} aportó ${a.aportado} > compromiso ${a.compromiso_monto}`);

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
  ({ linea, item: "CARPA_4P", en_catalogo: true, nombre: "Carpa familiar 4 personas", cantidad, precio_unitario: precio, techo: 980_000 });
type Fac = Extract<Solicitud, { tipo: "FACTURA" }>;
const fac = (extra: Partial<Fac> = {}): Fac => ({ tipo: "FACTURA", id: "ev-f1", factura_id: "f1", asignacion_id: "a1", nit: "900100001",
  numero: "FE-1001", cufe: "cufe-1001", sha256: "sha-1001", fecha_emision: "2026-08-11", lineas: [carpa(20, 980_000)], usuario: "compras1", motivo: "factura", ...extra });
const rec = (cantidades: Record<number, number> = { 1: 20 }, extra = {}): Solicitud => ({ tipo: "RECIBIDO", id: "ev-r1", factura_id: "f1", lugar: "Bodega Quibdó",
  evidencia: "foto-1001.jpg", cantidades, lineas: [carpa(20, 980_000)], usuario: "receptor1", motivo: "recibido", ...extra });
// El proveedor lo relee libro.ts al pagar (validado salvo que el test diga otra cosa).
const pago = (monto: number, extra = {}): Solicitud => ({ tipo: "PAGO", id: "ev-p1", factura_id: "f1", monto, lineas: [carpa(20, 980_000)], usuario: "pagador1", motivo: "giro",
  proveedor: { nit: "900100001", estado: "VALIDADO", fecha_inscripcion: "2026-08-12" }, ...extra });
const alerta = (regla: string, x: Partial<AlertaGuardada> = {}): AlertaGuardada => ({ id: `al-${regla}`, regla, nivel: "BLOQUEA", estado: "ABIERTA",
  entidad_tipo: "FACTURA", entidad_id: "f1", valor: 1, umbral: 0, unidad: "", detalle: `${regla} sobre f1`, evidencia: "", ...x });
const conAsignacion = () => {
  const e = base({ ALB: 50_000_000 });
  e.asignaciones = { a1: { rubro: "ALB", proveedor_nit: "900100001", monto: 50_000_000, facturado: 0, causado: 0, pagado: 0, fecha: HOY } };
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
  assert.match(f.eventos[0].motivo, /pago retenido \(SOBREPRECIO\): Carpa familiar 4 personas a \$1\.850\.000; techo \$980\.000 \(\+89 %\)/);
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
  // Sin techo vigente (SIN_REFERENCIA) ahora SÍ se retiene (ADR 0007: antes pasaba, era el ataque «CARPA-X»); con un
  // umbral de emergencia más laxo, el sobreprecio no retiene.
  const sinTecho = [{ ...carpa(10, 1_850_000), techo: null }];
  e2 = paso(paso(conAsignacion(), fac({ lineas: sinTecho })), rec({ 1: 10 }, { lineas: sinTecho }));
  assert.equal(evaluar(e2, pago(18_500_000, { lineas: sinTecho })).regla, "SIN_REFERENCIA");
  assert.ok(evaluar({ ...e, prm: { ...prm, sobreprecio_bloqueo: 2 } }, pago(18_500_000, { lineas: caro })).aceptado);
});

test("alerta BLOQUEA abierta sobre la factura retiene el pago (I6)", () => {
  const e = paso(paso(conAsignacion(), fac()), rec());
  const d = evaluar(e, pago(1, { alertas: [alerta("D4", { detalle: "casi duplicado de FE-0999" })] }));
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

// ── Ataques del jurado sobre main f7fed46 (ADR 0007) ─────────────────────────────────────────────────────────

test("ataque 1: adición inventada de 50 billones para reabrir AGUA bloqueado → ACTOR; sin firma → FIRMAS; el cupo no se desvía", () => {
  let e = base({ AGUA: 400_000_000 });
  assert.equal(semaforo(e, "AGUA"), "BLOQUEADO");
  const coord = (s: Partial<Solicitud> & { tipo: Solicitud["tipo"] }) => ({ id: "x", usuario: "coord1", motivo: "m", ...s }) as Solicitud;
  // El ataque exacto: ADICION 50 billones sola, asignar 900 M a AGUA, REDUCCION de lo mismo.
  const inventada = evaluar(e, coord({ tipo: "ADICION", monto: 50_000_000_000_000 }));
  assert.equal(inventada.regla, "ACTOR");
  assert.match(inventada.motivo, /no dice de qué actor viene/);
  assert.equal(evaluar(e, coord({ tipo: "ADICION", monto: 50_000_000_000_000, actor_id: "fantasma" })).regla, "ACTOR");
  assert.match(evaluar(e, coord({ tipo: "ADICION", monto: 1, actor_id: "anun" })).motivo, /anun está ANUNCIADO/);
  assert.match(evaluar(e, coord({ tipo: "ADICION", monto: 1, actor_id: "ret" })).motivo, /ret está RETIRADO/);
  const excede = evaluar(e, coord({ tipo: "ADICION", monto: 50_000_000_000_000, actor_id: "ong", aprobaciones: ["aprob1"] }));
  assert.equal(excede.regla, "ACTOR");
  assert.match(excede.motivo, /ong comprometió \$300\.000\.000 y ya aportó \$0: la adición de \$50\.000\.000\.000\.000 supera su saldo verificado de \$300\.000\.000/);
  assert.equal(excede.eventos[0].tipo, "RECHAZO");
  assert.equal(evaluar(e, coord({ tipo: "ASIGNACION", rubro: "AGUA", monto: 900_000_000, proveedor: prov(), aprobaciones: ["aprob1"] } as Solicitud)).regla, "CUPO");
  assert.equal(evaluar(e, coord({ tipo: "REDUCCION", monto: 50_000_000_000_000 })).regla, "TOTAL");
  assert.ok((e.comprometido.AGUA ?? 0) <= tope(e, "AGUA"));

  // Un aporte real: verificado, dentro del compromiso; sobre adicion_monto_segunda_firma pide la firma de un APROBADOR.
  const sola = evaluar(e, coord({ tipo: "ADICION", monto: 300_000_000, actor_id: "ong" }));
  assert.equal(sola.regla, "FIRMAS");
  assert.match(sola.motivo, /adición de \$300\.000\.000 > \$200\.000\.000 \(adicion_monto_segunda_firma\): exige 2 firmas distintas, hay 1/);
  assert.equal(evaluar(e, coord({ tipo: "ADICION", monto: 300_000_000, actor_id: "ong", aprobaciones: ["coord1"] })).regla, "FIRMAS", "firmarse a sí mismo no cuenta");
  assert.ok(evaluar(e, coord({ tipo: "ADICION", monto: 200_000_000, actor_id: "ong" })).aceptado, "hasta el umbral basta una firma");
  const firmada = evaluar(e, coord({ tipo: "ADICION", monto: 300_000_000, actor_id: "ong", aprobaciones: ["aprob1"] }));
  assert.ok(firmada.aceptado);
  assert.deepEqual(firmada.eventos[0].aprobaciones, ["aprob1"]);
  e = aplicar(e, firmada.eventos);
  assert.equal(e.actores.ong.aportado, 300_000_000);
  assert.equal(evaluar(e, coord({ tipo: "ADICION", id: "y", monto: 1, actor_id: "ong" })).regla, "ACTOR", "el compromiso ya se aportó completo");
  // El retiro del actor (REDUCCION con su actor_id) devuelve su saldo de compromiso.
  e = paso(e, { tipo: "REDUCCION", id: "z", monto: 100_000_000, usuario: "coord1", motivo: "retira", actor_id: "ong", aprobaciones: ["aprob1"] });
  assert.equal(e.actores.ong.aportado, 200_000_000);
});

test("ataque 4: nueve asignaciones de 50 M al mismo NIT en ALB → desde la segunda exige segunda firma (D5)", () => {
  let e = base();
  const r: string[] = [];
  for (let i = 0; i < 9; i++) {
    const d = evaluar(e, asig("ALB", 50_000_000, { id: `f${i}` }));
    r.push(d.aceptado ? "OK" : d.regla);
    if (d.aceptado) e = aplicar(e, d.eventos);
  }
  assert.deepEqual(r, ["OK", "D5", "D5", "D5", "D5", "D5", "D5", "D5", "D5"]);
  const d = evaluar(e, asig("ALB", 50_000_000, { id: "g" }));
  assert.match(d.motivo, /posible fraccionamiento \(D5\): 1 asignación\(es\) al mismo proveedor en ALB en los últimos 7 días suman \$50\.000\.000; con esta, \$100\.000\.000 > máximo por asignación \$50\.000\.000: exige 2 firmas distintas, hay 1/);
  assert.equal(d.eventos[0].tipo, "RECHAZO");
  assert.ok(!/(^|\D)900(\D|$)/.test(d.motivo), "el motivo de D5 no lleva el NIT (puede ser una cédula, Ley 1581)");
  assert.ok(evaluar(e, asig("ALB", 50_000_000, { id: "g", aprobaciones: ["aprob1"] })).aceptado, "con segunda firma pasa");
  assert.ok(evaluar(e, asig("ALB", 50_000_000, { id: "g", proveedor: { ...prov(), nit: "901" } })).aceptado, "otro NIT no suma");
  assert.ok(evaluar(e, asig("ALI", 40_000_000, { id: "g" })).aceptado, "otro rubro no suma");
  // Fuera de la ventana (la asignación previa es de hace 7 días) no cuenta.
  const viejo = { ...e, asignaciones: Object.fromEntries(Object.entries(e.asignaciones).map(([k, a]) => [k, { ...a, fecha: "2026-12-05" }])) };
  assert.ok(evaluar(viejo, asig("ALB", 50_000_000, { id: "g" })).aceptado);
  // Junto con otra exigencia (rubro crítico) la regla es FIRMAS y el motivo dice las dos.
  const sal = { ...base({ SAL: 340_000_000 }), asignaciones: { s0: { rubro: "SAL", proveedor_nit: "900", monto: 30_000_000, facturado: 0, causado: 0, pagado: 0, fecha: HOY } } };
  const ambas = evaluar(sal, asig("SAL", 40_000_000));
  assert.equal(ambas.regla, "FIRMAS");
  assert.match(ambas.motivo, /uso tras asignar 95 %; posible fraccionamiento \(D5\)/);
});

test("ataque 3a: D2 normaliza el número (FE-1001 = FE1001 = fe 001001)", () => {
  assert.equal(normNumero("FE-1001"), "FE1001");
  assert.equal(normNumero("fe 001001"), "FE1001");
  assert.equal(normNumero(" fe.1001 "), "FE1001");
  assert.equal(normNumero("0000"), "0");
  const e = paso(conAsignacion(), fac());
  for (const numero of ["FE1001", "fe 001001", "FE-01001", "fe_1001"]) {
    const d = evaluar(e, fac({ id: "ev-f2", factura_id: "f2", numero, cufe: "otro", sha256: "", lineas: [carpa(1, 980_000)] }));
    assert.equal(d.regla, "D2", `${numero}: ${d.motivo}`);
  }
  assert.ok(evaluar(e, fac({ id: "ev-f2", factura_id: "f2", numero: "FE-10010", cufe: "otro", sha256: "", lineas: [carpa(1, 980_000)] })).aceptado);
});

test("ataque 3b: D4 casi duplicado en la compuerta → la factura entra con alerta BLOQUEA y el pago se retiene hasta RESUELTA", () => {
  let e = paso(conAsignacion(), fac({ lineas: [carpa(20, 980_000)] }));
  const copia = fac({ id: "ev-f2", factura_id: "f2", numero: "FE-1002", cufe: "cufe-otra", sha256: "", fecha_emision: "2026-08-13", lineas: [carpa(20, 980_000)] });
  const d = evaluar(e, copia);
  assert.ok(d.aceptado, d.motivo);
  const d4 = d.alertas?.find((a) => a.regla === "D4");
  assert.equal(d4?.nivel, "BLOQUEA");
  assert.equal(d4?.valor, 1);
  assert.match(d4!.detalle, /Casi duplicado de FE-1001 \(f1\): total \$19\.600\.000 vs \$19\.600\.000 \(0 %\), 2 día\(s\) de diferencia, 100 % de ítems iguales/);
  assert.match(d.eventos[0].motivo, /pago retenido \(D4\)/);
  // Fuera de la ventana de días, con otro total o con ítems distintos, no es casi duplicado.
  assert.ok(!evaluar(e, { ...copia, fecha_emision: "2026-08-19" }).alertas?.some((a) => a.regla === "D4"), "8 días > dup_ventana_dias 7");
  assert.ok(!evaluar(e, { ...copia, lineas: [carpa(21, 980_000)] }).alertas?.some((a) => a.regla === "D4"));
  assert.ok(!evaluar(e, { ...copia, nit: "900100002", asignacion_id: "a2" }).alertas?.some((a) => a.regla === "D4"));
  // El pago: con la alerta ABIERTA se retiene; RESUELTA lo libera.
  e = paso(e, copia);
  e = paso(e, rec({ 1: 20 }, { id: "ev-r2", factura_id: "f2" }));
  const abierta = alerta("D4", { entidad_id: "f2", detalle: d4!.detalle });
  assert.equal(evaluar(e, pago(19_600_000, { factura_id: "f2", alertas: [abierta] })).regla, "D4");
  assert.ok(evaluar(e, pago(19_600_000, { factura_id: "f2", alertas: [{ ...abierta, estado: "RESUELTA" }] })).aceptado);
  assert.equal(evaluar(e, pago(19_600_000, { factura_id: "f2", alertas: [{ ...abierta, estado: "DESCARTADA" }] })).regla, "D4");
});

test("ataque 2: ítem fuera del catálogo → CATALOGO; sin techo vigente → SIN_REFERENCIA retiene; fecha fuera de la emergencia → FECHA", () => {
  const e = conAsignacion();
  const x = { linea: 1, item: "CARPA-X", cantidad: 10, precio_unitario: 2_500_000, techo: null };
  const fuera = evaluar(e, fac({ lineas: [x] }));
  assert.equal(fuera.regla, "CATALOGO");
  assert.match(fuera.motivo, /línea 1: «CARPA-X» no está en el catálogo/);
  assert.equal(evaluar(e, fac({ lineas: [{ ...x, en_catalogo: false }] })).regla, "CATALOGO");
  assert.match(evaluar(e, fac({ fecha_emision: "2020-01-01" })).motivo, /se emitió el 2020-01-01, antes de la declaratoria del 2026-08-10/);
  assert.match(evaluar(e, fac({ fecha_emision: "2027-01-01" })).motivo, /fecha de emisión futura \(2027-01-01; hoy es 2026-12-12\)/);
  assert.equal(evaluar(e, fac({ fecha_emision: "ayer" })).regla, "FECHA");

  const sin = [{ ...carpa(10, 2_500_000), item: "CARPA_X", techo: null }];
  const f = evaluar(e, fac({ lineas: sin }));
  assert.ok(f.aceptado);
  assert.deepEqual(f.alertas?.map((a) => `${a.regla}:${a.nivel}`), ["SIN_REFERENCIA:BLOQUEA"]);
  let e2 = paso(paso(e, fac({ lineas: sin })), rec({ 1: 10 }, { lineas: sin }));
  const ret = evaluar(e2, pago(25_000_000, { lineas: sin, alertas: [alerta("SIN_REFERENCIA")] }));
  assert.equal(ret.regla, "SIN_REFERENCIA");
  assert.match(ret.motivo, /Carpa familiar 4 personas a \$2\.500\.000 sin precio techo vigente en el catálogo: pago retenido hasta resolución autorizada/);
  // Sin la alerta guardada (techo retirado después de cargar), el rechazo la crea para que se pueda resolver.
  const sinAlerta = evaluar(e2, pago(25_000_000, { lineas: sin }));
  assert.deepEqual(sinAlerta.alertas?.map((a) => `${a.regla}:${a.nivel}`), ["SIN_REFERENCIA:BLOQUEA"]);
  assert.ok(evaluar(e2, pago(25_000_000, { lineas: sin, alertas: [alerta("SIN_REFERENCIA", { estado: "RESUELTA" })] })).aceptado);
  e2 = paso(e2, pago(25_000_000, { lineas: sin, alertas: [alerta("SIN_REFERENCIA", { estado: "RESUELTA" })] }));
  assert.equal(e2.facturas.f1.pagado, 25_000_000);
});

test("ataque 5: RESOLVER_ALERTA exige alerta BLOQUEA abierta, justificación, dos firmas y que no firme quien cargó la factura", () => {
  const caro = [carpa(10, 1_850_000)];
  const e = paso(paso(conAsignacion(), fac({ lineas: caro })), rec({ 1: 10 }, { lineas: caro }));
  const sp = alerta("SOBREPRECIO", { detalle: "Carpa a $1.850.000; techo $980.000 (+89 %)", evidencia: JSON.stringify({ linea: 1 }) });
  type Res = Extract<Solicitud, { tipo: "RESOLVER_ALERTA" }>;
  const resolver = (x: Partial<Res> = {}): Res => ({ tipo: "RESOLVER_ALERTA", id: "ev-res", alerta_id: sp.id, resolucion: "RESUELTA", alerta: sp,
    usuario: "compras2", aprobaciones: ["aprob1"], motivo: "Cotización de emergencia: flete fluvial incluido", ...x });
  const casos: [Res, string, RegExp][] = [
    [resolver({ alerta: undefined }), "ALERTA", /no existe/],
    [resolver({ alerta: { ...sp, entidad_id: "f9" } }), "ALERTA", /no es de una factura aceptada/],
    [resolver({ alerta: { ...sp, nivel: "ALERTA" } }), "ALERTA", /no retiene el pago/],
    [resolver({ alerta: { ...sp, estado: "RESUELTA" } }), "ALERTA", /ya está RESUELTA/],
    [resolver({ motivo: " " }), "JUSTIFICACION", /exige una justificación escrita/],
    [resolver({ aprobaciones: [] }), "FIRMAS", /exige 2 firmas distintas, hay 1/],
    [resolver({ aprobaciones: ["compras2"] }), "FIRMAS", /hay 1/],
    [resolver({ aprobaciones: ["compras1"] }), "R1", /compras1 no tiene rol APROBADOR vigente en t/],
    [resolver({ usuario: "compras1" }), "R1", /compras1 cargó la factura FE-1001 y no puede solicitar la resolución de su alerta SOBREPRECIO/],
  ];
  for (const [s, regla, re] of casos) {
    const d = evaluar(e, s);
    assert.equal(d.regla, regla, d.motivo);
    assert.match(d.motivo, re);
    assert.equal(d.eventos[0].tipo, "RECHAZO");
    assert.equal(d.eventos[0].tipo_intentado, "RESOLVER_ALERTA");
  }
  // Aunque quien cargó la factura tuviera además el rol APROBADOR, no firma la resolución de su alerta.
  const doble = evaluar({ ...e, aprobadores: [...APROBADORES, "compras1"] }, resolver({ aprobaciones: ["compras1"] }));
  assert.equal(doble.regla, "R1");
  assert.match(doble.motivo, /compras1 cargó la factura FE-1001 y no puede firmar la resolución de su alerta SOBREPRECIO/);
  const ok = evaluar(e, resolver());
  assert.ok(ok.aceptado, ok.motivo);
  assert.equal(ok.eventos[0].tipo, "RESOLUCION");
  assert.equal(ok.eventos[0].factura_id, "f1");
  assert.equal(ok.eventos[0].monto, 0);
  assert.deepEqual(ok.eventos[0].aprobaciones, ["aprob1"]);
  assert.match(ok.eventos[0].motivo, /Alerta SOBREPRECIO de FE-1001 RESUELTA \(el pago se libera\) con las firmas de compras2 y aprob1/);
  const version = ok.alertas![0];
  assert.deepEqual([version.id, version.estado, version.resuelta_por], [sp.id, "RESUELTA", "compras2,aprob1"]);
  assert.deepEqual(JSON.parse(version.evidencia!).resolucion.firmas, ["compras2", "aprob1"]);
  assert.equal(JSON.parse(version.evidencia!).linea, 1, "la evidencia original se conserva");

  // El pago: retenido con la alerta abierta o descartada; RESUELTA lo libera (también sin la alerta en la lista, no).
  assert.equal(evaluar(e, pago(18_500_000, { lineas: caro, alertas: [sp] })).regla, "SOBREPRECIO");
  const desc = evaluar(e, pago(18_500_000, { lineas: caro, alertas: [{ ...sp, estado: "DESCARTADA" }] }));
  assert.equal(desc.regla, "SOBREPRECIO");
  assert.match(desc.motivo, /fue DESCARTADA: la factura no se paga/);
  const libre = evaluar(e, pago(18_500_000, { lineas: caro, alertas: [{ ...sp, estado: "RESUELTA" }] }));
  assert.ok(libre.aceptado, libre.motivo);
  assert.match(libre.eventos[0].motivo, /retención liberada por resolución de SOBREPRECIO \(al-SOBREPRECIO\)/);
});

test("ataque 5b: el pago relee el proveedor; si hoy está NO_VALIDADO (o no aparece) se retiene con regla PROVEEDOR", () => {
  const e = paso(paso(conAsignacion(), fac()), rec());
  for (const proveedor of [{ nit: "900100001", estado: "NO_VALIDADO" as const, fecha_inscripcion: "2026-08-12" }, undefined]) {
    const d = evaluar(e, pago(19_600_000, { proveedor }));
    assert.equal(d.regla, "PROVEEDOR");
    assert.match(d.motivo, /el proveedor 900100001 está (NO_VALIDADO|sin registro) hoy/);
  }
  assert.ok(evaluar(e, pago(19_600_000, { proveedor: { nit: "900100001", estado: "VALIDADO_CON_ALERTA", fecha_inscripcion: "2026-08-12" } })).aceptado);
});

// ── Segunda ronda del jurado sobre main a23b16f (ADR 0008) ─────────────────────────────────────────────────────

test("ataque C: rev1 carga FE-9 al doble del techo y pide él mismo la resolución firmada por aprob1 → R1; el pago sigue retenido", () => {
  const doble = [carpa(10, 1_960_000)]; // 2 × techo de $980.000
  let e = paso(conAsignacion(), fac({ id: "ev-fe9", factura_id: "fe9", numero: "FE-9", cufe: "cufe-fe9", sha256: "", lineas: doble, usuario: "rev1" }));
  assert.equal(e.facturas.fe9.cargada_por, "rev1");
  e = paso(e, rec({ 1: 10 }, { id: "ev-r9", factura_id: "fe9", lineas: doble }));
  const sp = alerta("SOBREPRECIO", { id: "al-fe9", entidad_id: "fe9", detalle: "Carpa a $1.960.000; techo $980.000 (+100 %)" });
  const pide = (x: Partial<Extract<Solicitud, { tipo: "RESOLVER_ALERTA" }>>): Solicitud => ({ tipo: "RESOLVER_ALERTA", id: "ev-res9", alerta_id: sp.id, alerta: sp,
    resolucion: "RESUELTA", usuario: "rev1", aprobaciones: ["aprob1"], motivo: "precio de emergencia", ...x });
  const d = evaluar(e, pide({}));
  assert.equal(d.regla, "R1", d.motivo);
  assert.match(d.motivo, /rev1 cargó la factura FE-9 y no puede solicitar la resolución de su alerta SOBREPRECIO/);
  assert.deepEqual([d.eventos[0].tipo, d.eventos[0].regla, d.eventos[0].factura_id], ["RECHAZO", "R1", "fe9"], "queda en el libro, colgado de la factura");
  const giro = evaluar(e, pago(19_600_000, { id: "ev-p9", factura_id: "fe9", lineas: doble, alertas: [sp] }));
  assert.equal(giro.regla, "SOBREPRECIO");
  assert.match(giro.motivo, /\$1\.960\.000; techo \$980\.000 \(\+100 %\) > límite ×1,5: pago retenido/);
  // Firma de alguien sin rol APROBADOR (pedido armado fuera de la app): R1 en la compuerta, no solo en la pantalla.
  const sinRol = evaluar(e, pide({ usuario: "compras2", aprobaciones: ["compras3"] }));
  assert.equal(sinRol.regla, "R1");
  assert.match(sinRol.motivo, /compras3 no tiene rol APROBADOR vigente en t: su firma no cuenta \(1 firma\(s\) de aprobación pedidas, 0 de un APROBADOR\)/);
  assert.equal(evaluar(e, asig("SAL", 1, { aprobaciones: ["coord2"] })).regla, "R1", "vale para toda segunda firma, no solo resoluciones");
  assert.ok(evaluar(e, pide({ usuario: "compras2" })).aceptado, "otro REVISOR_COMPRAS + aprob1 sí");
});

test("ataque A: un COORDINADOR solo, REDUCCION 200 M + ADICION 200 M del mismo actor, ya no vacía la reserva", () => {
  // gob aportó todo su compromiso; AGUA bloqueado. El ataque: recorte atribuido a gob (le devuelve saldo) y re-adición.
  const e0 = base({ AGUA: 400_000_000 });
  e0.actores.gob = { id: "gob", estado: "VERIFICADO", compromiso_monto: 2_000_000_000, aportado: 2_000_000_000 };
  const coord = (s: Record<string, unknown>) => ({ id: "x", usuario: "coord1", motivo: "m", actor_id: "gob", ...s }) as Solicitud;
  assert.equal(semaforo(e0, "AGUA"), "BLOQUEADO");
  assert.equal(tope(e0, "RES"), 100_000_000);

  const r = evaluar(e0, coord({ tipo: "REDUCCION", id: "r1", monto: 200_000_000 }));
  assert.equal(r.regla, "FIRMAS", r.motivo);
  assert.equal(r.motivo, "la reducción de $200.000.000 consume $100.000.000 de la reserva RES (tope $100.000.000 → $0): " +
    "consumir reserva exige 2 firmas distintas, hay 1");
  assert.deepEqual([r.eventos[0].tipo, r.eventos[0].tipo_intentado, r.eventos[0].monto], ["RECHAZO", "REDUCCION", 200_000_000]);
  assert.equal(evaluar(e0, coord({ tipo: "REDUCCION", id: "r1", monto: 200_000_000, aprobaciones: ["coord1"] })).regla, "FIRMAS", "firmarse a sí mismo no cuenta");
  // Sin el recorte, gob no tiene saldo de compromiso: la re-adición tampoco entra. AGUA sigue BLOQUEADO y la reserva intacta.
  assert.equal(evaluar(e0, coord({ tipo: "ADICION", id: "a1", monto: 200_000_000 })).regla, "ACTOR");
  assert.equal(semaforo(e0, "AGUA"), "BLOQUEADO");

  // Con la segunda firma el recorte es una decisión de dos personas (como bajar la reserva en una reprogramación).
  const firmado = evaluar(e0, coord({ tipo: "REDUCCION", id: "r1", monto: 200_000_000, aprobaciones: ["aprob1"] }));
  assert.ok(firmado.aceptado, firmado.motivo);
  assert.deepEqual(firmado.eventos[0].aprobaciones, ["aprob1"]);
});

test("propiedad: ninguna secuencia de eventos con una sola firma baja el tope de la reserva, salvo migajas de su propio redondeo (nadie la mueve solo a otros rubros)", () => {
  // Estados de partida: reserva intacta, reserva ya consumida por un recorte firmado y reserva comprometida completa
  // (con dos firmas); con la reserva absorbiendo primero y con reparto proporcional.
  const consumida = paso(base({ ALB: 350_000_000, SAL: 300_000_000 }), red(400_000_000));
  const comprometida = base({ RES: 100_000_000 });
  // Sin adiciones, la reserva consumida o comprometida no recupera disponible y los recortes con una firma sí pasan.
  const partidas: [string, Estado, boolean][] = [];
  for (const absorbe of [1, 0])
    for (const adiciones of [true, false])
      for (const [n, e] of [["intacta", base({ AGUA: 380_000_000, LOG: 150_000_000 })], ["consumida", consumida], ["comprometida", comprometida]] as const)
        partidas.push([`${n}, absorbe=${absorbe}, adiciones=${adiciones}`, { ...e, prm: { ...e.prm, reserva_absorbe_reducciones_primero: absorbe }, actores: {
          ...e.actores, gob: { id: "gob", estado: "VERIFICADO", compromiso_monto: 2_000_000_000, aportado: 2_000_000_000 } } }, adiciones]);
  const rubros = Object.keys(PESOS);
  let seed = 23;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const elegir = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const aceptados: Record<string, number> = {};
  const antesTotal = (e: Estado, d: ReturnType<typeof evaluar>) => e.total + d.eventos.reduce((a, v) => a + (v.tipo === "REDUCCION" ? v.monto : v.tipo === "ADICION" ? -v.monto : 0), 0);
  for (const [nombre, inicial, adiciones] of partidas) {
    let e = inicial;
    let maximo = tope(inicial, "RES"), grano = Math.ceil(inicial.total / PPM);
    for (let i = 0; i < 1000; i++) {
      // Sin adiciones tampoco hay reprogramaciones: subir la reserva le da saldo real, y consumirlo vuelve a pedir firmas.
      const x = adiciones ? rnd() : rnd() < 0.5 ? rnd() * 0.3 : 0.75 + rnd() * 0.25;
      // Una sola firma: sin aprobaciones, o con la propia (que no cuenta).
      const una = rnd() < 0.5 ? [] : ["coord1"];
      const monto = 1 + Math.floor(rnd() * (adiciones ? 250_000_000 : 2_000_000)); // sin adiciones, recortes chicos: el total no se agota
      let s: Solicitud;
      if (x < 0.3) s = { tipo: "REDUCCION", id: `r${i}`, monto, usuario: "coord1", motivo: "retiro", actor_id: elegir(["gob", "coop", ""]), aprobaciones: una };
      else if (x < 0.6) s = { tipo: "ADICION", id: `x${i}`, monto, usuario: "coord1", motivo: "aporte", actor_id: elegir(["gob", "coop"]), aprobaciones: una };
      else if (x < 0.75) {
        const de = elegir(rubros), a = elegir(rubros.filter((r) => r !== de));
        const ppm = Math.min(e.pesos[de], Math.floor(rnd() * 60_000));
        s = { tipo: "REPROGRAMACION", id: `p${i}`, usuario: "coord1", motivo: "m", aprobaciones: una,
          pesos: { ...e.pesos, [de]: e.pesos[de] - ppm, [a]: e.pesos[a] + ppm }, marcar_sobregiro: rnd() < 0.5 ? [de] : [] };
      } else if (x < 0.9) s = asig(elegir(rubros), 1 + Math.floor(rnd() * 40_000_000), { id: `a${i}`, usuario: "coord1", aprobaciones: una });
      else {
        const ids = Object.keys(e.asignaciones);
        s = { tipo: "LIBERACION", id: `l${i}`, asignacion_id: ids.length ? elegir(ids) : "nada", monto: 1 + Math.floor(rnd() * 20_000_000), usuario: "coord1", motivo: "m" };
      }
      const d = evaluar(e, s);
      if (!d.aceptado) { assert.equal(d.eventos[0].tipo, "RECHAZO"); continue; }
      const antes = tope(e, "RES");
      e = aplicar(e, d.eventos);
      aceptados[s.tipo] = (aceptados[s.tipo] ?? 0) + 1;
      // La reserva solo devuelve migajas de su propio redondeo hacia arriba (≤ un ppm del total) y nunca queda bajo lo
      // comprometido en ella: medido contra el mayor tope que tuvo en la corrida, no hay drenaje acumulado.
      grano = Math.max(grano, Math.ceil(e.total / PPM), Math.ceil(antesTotal(e, d) / PPM));
      maximo = Math.max(maximo, antes);
      const ahora = tope(e, "RES");
      assert.ok(ahora >= antes || (antes - ahora <= grano && ahora >= (e.comprometido.RES ?? 0)),
        `[${nombre}] ${s.tipo} ${s.id} con una firma bajó el tope de RES de ${antes} a ${ahora}`);
      assert.ok(ahora >= maximo - grano, `[${nombre}] drenaje acumulado: RES ${ahora} < máximo ${maximo} − ${grano}`);
      assert.equal(Object.values(e.pesos).reduce((a, b) => a + b, 0), PPM);
    }
  }
  for (const t of ["REDUCCION", "ADICION", "REPROGRAMACION", "ASIGNACION", "LIBERACION"])
    assert.ok((aceptados[t] ?? 0) > 20, `la corrida acepta ${t} con una firma: ${aceptados[t] ?? 0}`);
});

test("ataque B: D4 compara por ítem agregado con tolerancia — $19.999 vs $20.000, 4 días después y 1.000 partidas en 2 × 500 quedan retenidas", () => {
  const original = [carpa(1000, 20_000)];
  const e = paso(conAsignacion(), fac({ lineas: original }));
  const copia = (x: Partial<Fac>) => fac({ id: "ev-f2", factura_id: "f2", numero: "FE-1002", cufe: "cufe-otra", sha256: "", lineas: original, ...x });
  const d4 = (s: Fac) => evaluar(e, s).alertas?.find((a) => a.regla === "D4");
  const casos: [string, Fac][] = [
    ["precio $19.999 vs $20.000", copia({ lineas: [carpa(1000, 19_999)] })],
    ["emisión 4 días después (ventana 7)", copia({ fecha_emision: "2026-08-15" })],
    ["misma compra partida en dos líneas de 500", copia({ lineas: [carpa(500, 20_000, 1), carpa(500, 20_000, 2)] })],
    ["las tres a la vez", copia({ fecha_emision: "2026-08-15", lineas: [carpa(500, 19_999, 1), carpa(500, 20_000, 2)] })],
  ];
  for (const [que, s] of casos) {
    const d = evaluar(e, s);
    assert.ok(d.aceptado, `${que}: ${d.motivo}`);
    const a = d4(s);
    assert.equal(a?.nivel, "BLOQUEA", `${que}: sin D4`);
    assert.equal(a?.valor, 1, que);
    assert.match(d.eventos[0].motivo, /pago retenido \(D4\): Casi duplicado de FE-1001 \(f1\)/, que);
  }
  // Fuera de tolerancia no es casi duplicado: 5 % más caro, 5 % más cantidad, otro ítem u 8 días.
  assert.equal(d4(copia({ lineas: [carpa(1000, 21_000)] })), undefined, "precio +5 %");
  assert.equal(d4(copia({ lineas: [carpa(1050, 20_000)] })), undefined, "cantidad +5 %");
  assert.equal(d4(copia({ lineas: [{ ...carpa(1000, 20_000), item: "COLCHONETA" }] })), undefined, "otro ítem");
  assert.equal(d4(copia({ fecha_emision: "2026-08-19" })), undefined, "8 días");
  // El pago de la copia se retiene hasta una resolución RESUELTA.
  const e2 = paso(paso(e, casos[2][1]), rec({ 1: 500, 2: 500 }, { id: "ev-r2", factura_id: "f2", lineas: casos[2][1].lineas }));
  const ab = alerta("D4", { entidad_id: "f2" });
  assert.equal(evaluar(e2, pago(20_000_000, { factura_id: "f2", lineas: casos[2][1].lineas, alertas: [ab] })).regla, "D4");
});

test("ataque B: D2 no junta números legítimos distintos (FE-10-01 ≠ FE-100-1) y sigue atrapando la renumeración simple", () => {
  assert.equal(normNumero("FE-10-01"), "FE10-1");
  assert.equal(normNumero("FE-100-1"), "FE100-1");
  assert.equal(normNumero("FE-10-1"), "FE10-1");
  assert.equal(normNumero("F-E-1001"), "FE1001", "el separador entre letras no distingue");
  assert.equal(normNumero("FE1001A"), normNumero("fe-001001-a"));
  const e = paso(conAsignacion(), fac({ numero: "FE-10-01", lineas: [carpa(1, 980_000)] }));
  const otra = evaluar(e, fac({ id: "ev-f2", factura_id: "f2", numero: "FE-100-1", cufe: "cufe-2", sha256: "", lineas: [carpa(3, 980_000)] }));
  assert.ok(otra.aceptado, otra.motivo);
  assert.equal(evaluar(e, fac({ id: "ev-f2", factura_id: "f2", numero: "fe 10 001", cufe: "cufe-2", sha256: "", lineas: [carpa(3, 980_000)] })).regla, "D2");
});

// ── S9 capacidad (PARAMETROS §5, NORMATIVA §7.6 X4, ADR 0014) ──────────────────────────────────────────────────────

// Respuesta real de RUES (Croma rues/entity-by-nit, NIT 901894980) guardada en croma_cache el 2026-12-13: solo los
// estados financieros. El año es el de la renovación: 2026 reporta el año fiscal 2025.
const RUES_FUNDACION: Rues = { found: true, entity: { name: "FUNDACION PROSPERIDAD Y FUTURO DEL PACIFICO", registration_status: "ACTIVA", last_renewed_year: "2026" },
  financials: [{ year: "2024", equity: 40_000_000, total_assets: 40_000_000 }, { year: "2026", equity: 89_110_704, total_assets: 123_442_004 },
    { year: "2025", equity: 57_000_000, total_assets: 57_000_000 }] };
const FUNDACION = "901894980";
// Emergencia con cupo para el caso real: total 400.000 M; ALB tope 100.000 M (máximo por asignación 10.000 M) y AGUA
// 80.000 M (máximo 8.000 M). Lo previo está en AGUA para que D5 (por rubro) no se mezcle con S9.
const conFundacion = (previo = 6_050_000_000) => {
  const e = base({ AGUA: previo });
  e.total = 400_000_000_000;
  e.asignaciones = { "secop-1": { rubro: "AGUA", proveedor_nit: FUNDACION, monto: previo, facturado: 0, causado: 0, pagado: 0, fecha: "2026-08-20" } };
  return e;
};
const provF = (patrimonio = patrimonioDeRues(RUES_FUNDACION, "2026-12-13 02:59:47.539")): Proveedor =>
  ({ nit: FUNDACION, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", patrimonio });

test("caso real: la Fundación Prosperidad y Futuro del Pacífico (10.100 M con 89 M de patrimonio, 113×) exige dos firmas (S9)", () => {
  const pat = patrimonioDeRues(RUES_FUNDACION, "2026-12-13 02:59:47.539");
  assert.deepEqual(pat, { valor: 89_110_704, anio_renovacion: 2026, as_of: "2026-12-13 02:59:47.539" }); // el último balance, no el primero

  const e = conFundacion();
  const pedido = { tipo: "ASIGNACION" as const, id: "a-fund", rubro: "ALB", monto: 4_050_000_000, proveedor: provF(), usuario: "coord1", motivo: "carrotanques" };
  const d = evaluar(e, pedido);
  assert.equal(d.aceptado, false);
  assert.equal(d.regla, "S9", d.motivo);
  assert.ok(pideFirma(d.regla), "la UI abre el modal de segunda firma");
  assert.deepEqual(d.eventos.map((v) => v.tipo), ["RECHAZO"]); // el rechazo queda en el libro (regla 5)
  assert.match(d.motivo, /\$6\.050\.000\.000 ya asignados en la emergencia \+ \$4\.050\.000\.000 de esta asignación = \$10\.100\.000\.000 = 113,3 veces el patrimonio de \$89\.110\.704 en RUES \(renovación 2026, año fiscal 2025\)/);
  assert.match(d.motivo, /exige 2 firmas distintas, hay 1/);
  const [s9] = d.senales ?? [];
  assert.equal(s9.codigo, "S9");
  assert.equal(s9.nivel, "ALTA");
  assert.equal(s9.puntos, 40); // aud_puntos_A27
  assert.equal(s9.umbral, 50);
  assert.equal(s9.acumulado, 10_100_000_000);
  assert.equal(Math.round(s9.razon * 10) / 10, 113.3);
  assert.equal(d.alertas?.[0].regla, "S9");
  assert.equal(d.alertas?.[0].entidad_id, "a-fund");

  const ok = evaluar(e, { ...pedido, aprobaciones: ["aprob1"] });
  assert.ok(ok.aceptado, ok.motivo);
  assert.deepEqual(ok.eventos[0].aprobaciones, ["aprob1"]);
  assert.equal(ok.senales?.[0].disparada, true);
  assert.equal(ok.alertas?.[0].regla, "S9");
  assert.equal(evaluar(e, { ...pedido, aprobaciones: ["coord1"] }).regla, "S9"); // la firma propia no cuenta
});

test("S9: ALERTA entre 10× y 50× (20 puntos), sin disparo hasta 10×, y sin patrimonio no dispara: «sin dato»", () => {
  const pat = { valor: 100_000_000, anio_renovacion: 2026, as_of: null };
  const e = conFundacion(500_000_000);
  // 500 M previos + 499 M = 999 M = 9,99× → no dispara; una sola firma basta.
  const bajo = evaluar(e, { tipo: "ASIGNACION", id: "b", rubro: "ALB", monto: 499_000_000, proveedor: provF(pat), usuario: "u1", motivo: "m" });
  assert.ok(bajo.aceptado, bajo.motivo);
  assert.equal(bajo.senales?.[0].disparada, false);
  assert.equal(bajo.alertas, undefined);
  // 500 M + 1.000 M = 15× → ALERTA, 20 puntos (aud_puntos_A17), segunda firma.
  const medio = evaluar(e, { tipo: "ASIGNACION", id: "m", rubro: "ALB", monto: 1_000_000_000, proveedor: provF(pat), usuario: "u1", motivo: "m" });
  assert.equal(medio.regla, "S9");
  assert.equal(medio.senales?.[0].nivel, "ALERTA");
  assert.equal(medio.senales?.[0].puntos, 20);
  assert.match(medio.motivo, /15 veces .* umbral 10 veces \(aud_capacidad_multiplo\)/);
  // Lo liberado no cuenta: con la asignación previa liberada a 0, 1.000 M = 10× exacto, no supera el umbral.
  const lib = conFundacion(500_000_000); lib.asignaciones["secop-1"].monto = 0;
  assert.ok(evaluar(lib, { tipo: "ASIGNACION", id: "l", rubro: "ALB", monto: 1_000_000_000, proveedor: provF(pat), usuario: "u1", motivo: "m" }).aceptado);
  // Sin estados financieros, o patrimonio ≤ 0: no dispara, queda registrada como «sin dato» y no se inventa nada.
  for (const p of [null, undefined, { valor: 0, anio_renovacion: 2026, as_of: null }, { valor: -5_000_000, anio_renovacion: 2025, as_of: null }]) {
    const d = evaluar(e, { tipo: "ASIGNACION", id: "n", rubro: "ALB", monto: 9_000_000_000, proveedor: { ...provF(), patrimonio: p }, usuario: "u1", motivo: "m" });
    assert.ok(d.aceptado, d.motivo);
    assert.equal(d.senales?.[0].evaluada, false);
    assert.equal(d.senales?.[0].valor, "sin dato");
    assert.match(d.senales?.[0].detalle ?? "", /^Sin dato: /);
  }
  assert.equal(patrimonioDeRues({ found: true, financials: [] }), null);
  assert.equal(patrimonioDeRues({ found: false }), null);
  assert.equal(patrimonioDeRues({ found: true, financials: [{ year: "2026", equity: null }] }), null);
  // Solo suma lo del mismo NIT.
  const otro = conFundacion(); otro.asignaciones["secop-1"].proveedor_nit = "800";
  assert.equal(capacidad(otro, FUNDACION, 1, pat).acumulado, 1);
});

test("S9 junto a otras reglas: si faltan firmas por varias, la regla es FIRMAS y el motivo nombra a todas", () => {
  const e = conFundacion();
  const d = evaluar(e, { tipo: "ASIGNACION", id: "x", rubro: "ALB", monto: 4_050_000_000, proveedor: { ...provF(), estado: "VALIDADO_CON_ALERTA" }, usuario: "u1", motivo: "m" });
  assert.equal(d.regla, "FIRMAS");
  assert.match(d.motivo, /proveedor validado con alerta; capacidad \(S9\)/);
  assert.ok(evaluar(e, { tipo: "ASIGNACION", id: "x", rubro: "ALB", monto: 4_050_000_000, proveedor: { ...provF(), estado: "VALIDADO_CON_ALERTA" }, usuario: "u1", motivo: "m", aprobaciones: ["aprob1"] }).aceptado);
});

test("propiedad S9: 3.000 asignaciones al azar con patrimonios al azar nunca aceptan una S9 disparada con una firma ni rompen I1", () => {
  let seed = 99;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const nits = ["n1", "n2", "n3"];
  const pats: Record<string, Proveedor["patrimonio"]> = { n1: { valor: 5_000_000, anio_renovacion: 2026, as_of: null }, n2: null, n3: { valor: 400_000_000, anio_renovacion: 2025, as_of: null } };
  let e = base();
  let disparadas = 0, sinDato = 0, conDosFirmas = 0;
  for (let i = 0; i < 3000; i++) {
    const nit = nits[Math.floor(rnd() * nits.length)];
    const rubro = ["AGUA", "ALB", "SAL", "ALI", "LOG"][Math.floor(rnd() * 5)];
    const firmas = rnd() < 0.5 ? ["u2"] : [];
    const s: Solicitud = { tipo: "ASIGNACION", id: `s${i}`, rubro, monto: 1 + Math.floor(rnd() * 40_000_000), usuario: "u1", motivo: "m", aprobaciones: firmas,
      proveedor: { nit, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", patrimonio: pats[nit] } };
    const d = evaluar(e, s);
    const s9 = d.senales?.[0];
    if (s9) {
      assert.equal(s9.nit, nit);
      assert.equal(s9.disparada, s9.evaluada && s9.razon > prm.aud_capacidad_multiplo, `S9 coherente con su razón en ${s.id}`);
      assert.equal(s9.puntos, !s9.disparada ? 0 : s9.razon > prm.aud_capacidad_multiplo_grave ? prm.aud_puntos_A27 : prm.aud_puntos_A17);
      if (!s9.evaluada) sinDato++;
    }
    if (!d.aceptado) { assert.deepEqual(d.eventos.map((v) => v.tipo), ["RECHAZO"]); continue; }
    if (s9?.disparada) { disparadas++; assert.ok(firmas.length > 0, `S9 disparada aceptada con una firma en ${s.id}`); conDosFirmas++; }
    e = aplicar(e, d.eventos);
    for (const r of Object.keys(PESOS)) assert.ok((e.comprometido[r] ?? 0) <= tope(e, r), `I1 en ${r} tras ${s.id}`);
  }
  assert.ok(disparadas > 10 && sinDato > 10 && conDosFirmas > 10, `cobertura: ${disparadas} disparadas, ${sinDato} sin dato`);
});

const vivoCH = Boolean(process.env.CLICKHOUSE_URL);
test("en vivo: el patrimonio de la Fundación sale de croma_cache (89.110.704, renovación 2026) y S9 exige dos firmas", { skip: !vivoCH && "sin credenciales de ClickHouse" }, async () => {
  const { cliente } = await import("../lib/ch.ts");
  const c = cliente();
  try {
    const rs = await c.query({ query: `SELECT response_json, toString(as_of) AS as_of FROM croma_cache
      WHERE endpoint = 'rues/entity-by-nit' AND status_code = 200 AND JSONExtractString(request_json, 'document_number') = {d:String}
      ORDER BY ts DESC LIMIT 1`, query_params: { d: FUNDACION }, format: "JSONEachRow" });
    const [r] = await rs.json<{ response_json: string; as_of: string }>();
    assert.ok(r, "croma_cache tiene la respuesta de RUES del NIT 901894980");
    const pat = patrimonioDeRues(JSON.parse(r.response_json) as Rues, r.as_of);
    assert.equal(pat?.valor, 89_110_704);
    assert.equal(pat?.anio_renovacion, 2026);
    const d = evaluar(conFundacion(), { tipo: "ASIGNACION", id: "a-vivo", rubro: "ALB", monto: 4_050_000_000, proveedor: provF(pat), usuario: "coord1", motivo: "m" });
    assert.equal(d.regla, "S9");
    assert.match(d.motivo, /113,3 veces .* exige 2 firmas distintas, hay 1/);
  } finally { await c.close(); }
});

// ── S10 historial en SECOP (PARAMETROS §5, ADR 0026) ─────────────────────────────────────────────────────────────

// Cortes vigentes de la auditoría (aud_nivel_*_min, PARAMETROS §21) y el caso real de la corrida aud-1797155357179:
// el peor contrato del contratista 901655627 en v_score_contrato.
const CORTES = { MEDIO: 20, ALTO: 40, CRITICO: 60 };
const HIST_CRITICO: Historial = { contratos: 1, persona_natural: false, corrida_id: "aud-1797155357179", cortes: CORTES,
  marcados: [{ id_contrato: "CO1.PCCNTR.10044137", nivel: "CRITICO", score: 85, reglas: ["A15", "A21", "A27"], periodo: "CRISIS" }] };
const hist = (marcados: Historial["marcados"], extra: Partial<Historial> = {}): Historial =>
  ({ contratos: marcados.length + 3, persona_natural: false, corrida_id: "aud-x", cortes: CORTES, marcados, ...extra });
const provH = (historial?: Historial, estado: Proveedor["estado"] = "VALIDADO"): Proveedor =>
  ({ nit: "901655627", estado, fecha_inscripcion: "2026-08-12", historial });
const asigH = (historial?: Historial, extra = {}): Extract<Solicitud, { tipo: "ASIGNACION" }> =>
  ({ tipo: "ASIGNACION", id: "a-hist", rubro: "ALB", monto: 40_000_000, proveedor: provH(historial), usuario: "coord1", motivo: "carpas", ...extra });

test("S10 caso real: proveedor con historial CRITICO en SECOP se bloquea sin segunda firma y pasa con ella", () => {
  const e = base();
  const d = evaluar(e, asigH(HIST_CRITICO));
  assert.equal(d.aceptado, false);
  assert.equal(d.regla, "S10", d.motivo);
  assert.ok(pideFirma(d.regla), "la UI abre el modal de segunda firma");
  // El rechazo queda en el libro (regla 5) con la regla y el número: contrato, nivel, score y reglas.
  assert.deepEqual(d.eventos.map((v) => [v.tipo, v.regla, v.tipo_intentado]), [["RECHAZO", "S10", "ASIGNACION"]]);
  assert.match(d.eventos[0].motivo, /historial \(S10\): Dispara: historial: CO1\.PCCNTR\.10044137 CRITICO 85 \(A15, A21, A27\)/);
  assert.match(d.motivo, /nivel ≥ ALTO \(score ≥ 40\) \(gate_historial_nivel_min\)/);
  assert.match(d.motivo, /exige 2 firmas distintas, hay 1/);
  assert.doesNotMatch(d.motivo, /irregular/i);
  const s10 = d.historial!;
  assert.equal(s10.codigo, "S10");
  assert.equal(s10.disparada, true);
  assert.equal(s10.puntos, 0); // no se suma al score de validación
  assert.equal(s10.resumen, "historial: CO1.PCCNTR.10044137 CRITICO 85 (A15, A21, A27)");
  const [al] = d.alertas ?? [];
  assert.equal(al.regla, "S10");
  assert.equal(al.entidad_id, "a-hist");
  assert.equal(al.valor, 85);
  assert.equal(al.umbral, 40);
  assert.equal(JSON.parse(al.evidencia ?? "{}").id_contrato, "CO1.PCCNTR.10044137");

  assert.equal(evaluar(e, asigH(HIST_CRITICO, { aprobaciones: ["coord1"] })).regla, "S10"); // la firma propia no cuenta
  assert.equal(evaluar(e, asigH(HIST_CRITICO, { aprobaciones: ["intruso"] })).regla, "R1"); // ni la de quien no es APROBADOR
  const ok = evaluar(e, asigH(HIST_CRITICO, { aprobaciones: ["aprob1"] }));
  assert.ok(ok.aceptado, ok.motivo);
  assert.deepEqual(ok.eventos.map((v) => v.tipo), ["ASIGNACION"]);
  assert.deepEqual(ok.eventos[0].aprobaciones, ["aprob1"]);
  assert.equal(ok.historial?.disparada, true); // la señal y la alerta quedan aunque se acepte
  assert.equal(ok.alertas?.[0].regla, "S10");
  // El proveedor no cambia de estado ni la asignación queda distinta de cualquier otra: solo pidió dos firmas.
  assert.equal(aplicar(e, ok.eventos).comprometido.ALB, 40_000_000);
});

test("S10: el umbral es el nivel de gate_historial_nivel_min; MEDIO no dispara con ALTO, sin historial no dispara", () => {
  const e = base();
  const medio = hist([{ id_contrato: "CO1.PCCNTR.1", nivel: "MEDIO", score: 35, reglas: ["A9"], periodo: "CRISIS" }]);
  const alto = hist([{ id_contrato: "CO1.PCCNTR.2", nivel: "ALTO", score: 45, reglas: ["A22", "A27"], periodo: "CRISIS" }, ...medio.marcados]);
  const d1 = evaluar(e, asigH(medio));
  assert.ok(d1.aceptado, d1.motivo);
  assert.equal(d1.historial?.disparada, false);
  assert.match(d1.historial?.detalle ?? "", /^No dispara: historial: CO1\.PCCNTR\.1 MEDIO 35 \(A9\); 0 de 4 contrato/);
  assert.equal(d1.alertas, undefined);
  const d2 = evaluar(e, asigH(alto));
  assert.equal(d2.regla, "S10");
  assert.match(d2.motivo, /CO1\.PCCNTR\.2 ALTO 45 \(A22, A27\); 1 de 5 contrato/);
  // Bajar el umbral a MEDIO endurece; subirlo a CRITICO afloja.
  const eMedio = base(); eMedio.prm = { ...prm, gate_historial_nivel_min: "MEDIO" };
  assert.equal(evaluar(eMedio, asigH(medio)).regla, "S10");
  assert.match(evaluar(eMedio, asigH(medio)).motivo, /score ≥ 20/);
  const eCrit = base(); eCrit.prm = { ...prm, gate_historial_nivel_min: "CRITICO" };
  assert.ok(evaluar(eCrit, asigH(alto)).aceptado);
  assert.equal(evaluar(eCrit, asigH(HIST_CRITICO)).regla, "S10");
  // Un nivel mínimo que no existe falla cerrado: cuenta desde BAJO.
  const eMal = base(); eMal.prm = { ...prm, gate_historial_nivel_min: "ALTISIMO" };
  assert.equal(evaluar(eMal, asigH(medio)).regla, "S10");
  // Sin contratos, sin ninguno marcado o sin leer el historial: no dispara y queda dicho por qué.
  for (const [h, texto] of [[hist([], { contratos: 0 }), /ninguno en nivel MEDIO o más/], [hist([], { contratos: 7 }), /7 contrato/], [undefined, /^Sin dato: /]] as const) {
    const d = evaluar(e, asigH(h));
    assert.ok(d.aceptado, d.motivo);
    assert.equal(d.historial?.disparada, false);
    assert.equal(d.historial?.evaluada, h !== undefined);
    assert.match(d.historial?.detalle ?? "", texto);
  }
  // El peor es el de mayor score, aunque llegue después en la lista.
  assert.equal(historialSecop(e, "1", hist([...medio.marcados, ...HIST_CRITICO.marcados])).id_contrato, "CO1.PCCNTR.10044137");
});

test("S10 persona natural efectiva (ADR 0024): cruza por hash y ningún texto lleva cédula ni nombre", () => {
  const e = base();
  const cedula = "1077123456";
  const h = hist([{ id_contrato: "CO1.PCCNTR.777", nivel: "CRITICO", score: 70, reglas: ["A21", "A27"], periodo: "CRISIS" }], { persona_natural: true });
  const d = evaluar(e, { ...asigH(h), proveedor: { nit: cedula, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", historial: h } });
  assert.equal(d.regla, "S10");
  assert.match(d.motivo, /la persona natural \(cruce por hash del documento\)/);
  const textos = [d.motivo, d.eventos[0].motivo, d.historial!.detalle, d.historial!.valor, d.historial!.resumen, ...(d.alertas ?? []).flatMap((a) => [a.detalle, a.evidencia ?? ""])];
  for (const t of textos) assert.ok(!t.includes(cedula), `sin cédula: ${t}`);
  assert.ok(evaluar(e, { ...asigH(h, { aprobaciones: ["aprob2"] }), proveedor: { nit: cedula, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", historial: h } }).aceptado);
});

test("S10 junto a S9 y a un proveedor con alerta: la regla es FIRMAS, el motivo nombra a todas y dos firmas bastan", () => {
  const e = conFundacion();
  const p = { ...provF(), estado: "VALIDADO_CON_ALERTA" as const, historial: HIST_CRITICO };
  const pedido = { tipo: "ASIGNACION" as const, id: "x", rubro: "ALB", monto: 4_050_000_000, proveedor: p, usuario: "u1", motivo: "m" };
  const d = evaluar(e, pedido);
  assert.equal(d.regla, "FIRMAS");
  assert.match(d.motivo, /proveedor validado con alerta; capacidad \(S9\).*; historial \(S10\): Dispara: historial: CO1\.PCCNTR\.10044137 CRITICO 85/);
  assert.deepEqual(d.alertas?.map((a) => a.regla), ["S9", "S10"]);
  assert.ok(evaluar(e, { ...pedido, aprobaciones: ["aprob1"] }).aceptado);
});

// ── S10 por regla: A32 pide segunda firma sin importar el nivel (PARAMETROS §5, ADR 0033) ──────────────────────────
// Caso real de la corrida ciclo-1797170960702-dd67-aud: persona natural con un contrato de la crisis por $2.711 M, A32
// (20 puntos, MEDIO). Con gate_historial_nivel_min = ALTO, sin la regla pasaba con una firma.
const HIST_A32: Historial = { contratos: 1, persona_natural: true, corrida_id: "ciclo-1797170960702-dd67-aud", cortes: CORTES,
  marcados: [{ id_contrato: "CO1.PCCNTR.10065113", nivel: "MEDIO", score: 20, reglas: ["A32"], periodo: "CRISIS", valor: 2_711_270_601 }] };
const CEDULA_A32 = "1098765432";
const asigPN = (h: Historial | undefined, extra = {}): Extract<Solicitud, { tipo: "ASIGNACION" }> =>
  ({ ...asigH(h, extra), proveedor: { nit: CEDULA_A32, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", historial: h } });

test("S10 por A32: persona natural con solo un contrato A32 MEDIO se bloquea sin segunda firma y pasa con ella", () => {
  const e = base();
  const d = evaluar(e, asigPN(HIST_A32));
  assert.equal(d.aceptado, false);
  assert.equal(d.regla, "S10", d.motivo);
  assert.ok(pideFirma(d.regla), "la UI abre el modal de segunda firma (#69)");
  // El rechazo queda en el libro con el contrato, la regla y el valor (regla 5).
  assert.deepEqual(d.eventos.map((v) => [v.tipo, v.regla, v.tipo_intentado]), [["RECHAZO", "S10", "ASIGNACION"]]);
  assert.match(d.motivo, /historial \(S10\): Dispara: historial: CO1\.PCCNTR\.10065113 MEDIO 20 \(A32\); 0 de 1 contrato\(s\) de la persona natural/);
  assert.match(d.motivo, /1 contrato\(s\) con A32 \(CO1\.PCCNTR\.10065113, valor \$2\.711\.270\.601\), regla que pide segunda firma sin importar el nivel \(gate_historial_reglas_firma\)/);
  assert.match(d.motivo, /exige 2 firmas distintas, hay 1/);
  const s10 = d.historial!;
  assert.deepEqual([s10.disparada, s10.por_regla, s10.sobre_umbral, s10.reglas_halladas, s10.puntos], [true, 1, 1, ["A32"], 0]);
  assert.equal(s10.umbral_txt, "nivel ≥ ALTO (score ≥ 40) o regla A32");
  const [al] = d.alertas ?? [];
  assert.equal(al.regla, "S10");
  assert.deepEqual(JSON.parse(al.evidencia ?? "{}").reglas_firma, ["A32"]);
  // Ningún texto lleva la cédula (ADR 0024): solo contrato, regla y valor.
  for (const t of [d.motivo, d.eventos[0].motivo, s10.detalle, s10.valor, s10.resumen, s10.umbral_txt, al.detalle, al.evidencia ?? ""])
    assert.ok(!t.includes(CEDULA_A32), `sin cédula: ${t}`);
  // La firma propia no cuenta; la de un APROBADOR sí.
  assert.equal(evaluar(e, asigPN(HIST_A32, { aprobaciones: ["coord1"] })).regla, "S10");
  const ok = evaluar(e, asigPN(HIST_A32, { aprobaciones: ["aprob1"] }));
  assert.ok(ok.aceptado, ok.motivo);
  assert.deepEqual(ok.eventos.map((v) => v.tipo), ["ASIGNACION"]);
  assert.equal(ok.historial?.disparada, true);
  assert.equal(aplicar(e, ok.eventos).comprometido.ALB, 40_000_000);
});

test("S10 por A32: con gate_historial_reglas_firma vacío no dispara (queda solo el nivel)", () => {
  const e = base(); e.prm = { ...prm, gate_historial_reglas_firma: "" };
  const d = evaluar(e, asigPN(HIST_A32));
  assert.ok(d.aceptado, d.motivo);
  assert.equal(d.historial?.disparada, false);
  assert.equal(d.historial?.por_regla, 0);
  assert.equal(d.historial?.umbral_txt, "nivel ≥ ALTO (score ≥ 40)");
  assert.match(d.historial?.detalle ?? "", /^No dispara: historial: CO1\.PCCNTR\.10065113 MEDIO 20 \(A32\); 0 de 1/);
  assert.equal(d.alertas, undefined);
  // Otra lista sin A32 tampoco dispara; separadores y minúsculas se aceptan.
  assert.ok(evaluar({ ...e, prm: { ...prm, gate_historial_reglas_firma: "A17" } }, asigPN(HIST_A32)).aceptado);
  assert.equal(evaluar({ ...e, prm: { ...prm, gate_historial_reglas_firma: " a17 ; a32 " } }, asigPN(HIST_A32)).regla, "S10");
  // Un contrato ALTO sigue disparando por nivel con la lista vacía.
  assert.equal(evaluar(e, asigH(HIST_CRITICO)).regla, "S10");
});

test("S10 por A32 y por nivel a la vez: cita el peor contrato y cuenta los dos", () => {
  const e = base();
  const h = hist([...HIST_CRITICO.marcados, ...HIST_A32.marcados]);
  const s10 = historialSecop(e, "x", h);
  assert.equal(s10.id_contrato, "CO1.PCCNTR.10044137");
  assert.deepEqual([s10.sobre_umbral, s10.por_regla], [2, 1]);
  assert.match(s10.detalle, /1 de 5 contrato.*; 1 contrato\(s\) con A32 \(CO1\.PCCNTR\.10065113, valor \$2\.711\.270\.601\)/);
  // Un contrato BAJO con A32 (no llega a MEDIO) también dispara: la regla no mira el nivel.
  const bajo = hist([{ id_contrato: "CO1.PCCNTR.9", nivel: "BAJO", score: 15, reglas: ["A32"], periodo: "CRISIS" }]);
  assert.equal(evaluar(e, asigH(bajo)).regla, "S10");
});

test("propiedad S10 y las 4 invariantes: 3.000 pasos con historiales al azar nunca aceptan una S10 disparada con una firma", () => {
  let seed = 2026;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const elegir = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];
  const niveles = ["MEDIO", "ALTO", "CRITICO"] as const;
  const historiales: Record<string, Historial | undefined> = {
    n1: HIST_CRITICO, n2: hist([{ id_contrato: "CO1.PCCNTR.2", nivel: "MEDIO", score: 30, reglas: ["A9"], periodo: "CRISIS" }]), n3: undefined,
    n4: hist([], { contratos: 0 }), n5: hist([{ id_contrato: "CO1.PCCNTR.5", nivel: "ALTO", score: 55, reglas: ["A15", "A27"], periodo: "CRISIS" }], { persona_natural: true }),
    n6: HIST_A32, // ADR 0033: solo A32 MEDIO; dispara si A32 está en gate_historial_reglas_firma
  };
  const listas = ["A32", "", "A17", "A32, A17"];
  const nits = Object.keys(historiales);
  let e = base();
  const lineasDe: Record<string, Linea[]> = {};
  let disparadas = 0, rechazadasS10 = 0;
  for (let i = 0; i < 3000; i++) {
    const x = rnd();
    const facs = Object.keys(e.facturas), asigs = Object.keys(e.asignaciones);
    if (rnd() < 0.02) e = { ...e, prm: { ...e.prm, gate_historial_nivel_min: elegir(niveles) } };
    if (rnd() < 0.02) e = { ...e, prm: { ...e.prm, gate_historial_reglas_firma: elegir(listas) } };
    let s: Solicitud;
    if (x < 0.35) {
      const nit = elegir(nits);
      s = asig(elegir(["AGUA", "ALB", "ALI", "LOG"]), 1 + Math.floor(rnd() * 30_000_000), { id: `a${i}`, aprobaciones: rnd() < 0.5 ? ["aprob1"] : [],
        proveedor: { nit, estado: "VALIDADO", fecha_inscripcion: "2026-08-12", historial: historiales[nit] } });
    } else if (x < 0.6 && asigs.length) {
      const a = elegir(asigs);
      const lineas = [carpa(1 + Math.floor(rnd() * 10), 500_000 + Math.floor(rnd() * 1_500_000))];
      lineasDe[`f${i}`] = lineas;
      s = fac({ id: `ef${i}`, factura_id: `f${i}`, asignacion_id: a, nit: rnd() < 0.9 ? e.asignaciones[a].proveedor_nit : elegir(nits),
        numero: `N${i}`, cufe: `C${i}`, sha256: "", lineas });
    } else if (x < 0.8 && facs.length) {
      const f = elegir(facs);
      s = rec({ 1: Math.floor(rnd() * 12) }, { id: `er${i}`, factura_id: f, lineas: lineasDe[f], usuario: "receptor1" });
    } else if (facs.length) {
      const f = elegir(facs);
      s = pago(1 + Math.floor(rnd() * 15_000_000), { id: `ep${i}`, factura_id: f, lineas: lineasDe[f], usuario: "pagador1" });
    } else continue;

    const d = evaluar(e, s);
    if (s.tipo === "ASIGNACION") {
      const h = d.historial;
      const min = ["SIN_HALLAZGOS", "BAJO", "MEDIO", "ALTO", "CRITICO"].indexOf(e.prm.gate_historial_nivel_min);
      const lista = e.prm.gate_historial_reglas_firma.split(",").map((x) => x.trim()).filter(Boolean);
      const debe = !!s.proveedor?.historial?.marcados.some((c) => ["SIN_HALLAZGOS", "BAJO", "MEDIO", "ALTO", "CRITICO"].indexOf(c.nivel) >= min
        || c.reglas.some((r) => lista.includes(r)));
      if (h) assert.equal(h.disparada, debe, `S10 coherente con el historial en ${s.id}`);
      if (h?.disparada) { disparadas++; assert.ok(!d.aceptado || (s.aprobaciones ?? []).length > 0, `S10 disparada aceptada con una firma en ${s.id}`); }
      if (d.regla === "S10") rechazadasS10++;
    }
    if (!d.aceptado) { assert.deepEqual(d.eventos.map((v) => v.tipo), ["RECHAZO"]); assert.ok(d.regla && d.motivo); continue; }
    e = aplicar(e, d.eventos);
    for (const r of Object.keys(PESOS)) assert.ok((e.comprometido[r] ?? 0) <= tope(e, r), `I1 comprometido ≤ tope en ${r} tras ${s.id}`);
    for (const [id, a] of Object.entries(e.asignaciones)) {
      assert.ok(a.causado <= a.monto, `I2 causado ≤ comprometido en ${id}`);
      assert.ok(a.pagado <= a.causado, `I3 pagado ≤ causado en ${id}`);
    }
    for (const [id, f] of Object.entries(e.facturas)) {
      const a = e.asignaciones[f.asignacion_id];
      assert.ok(a && a.proveedor_nit === f.nit, `I4 factura → una asignación → su proveedor en ${id}`);
    }
  }
  assert.ok(disparadas > 50 && rechazadasS10 > 20, `cobertura: ${disparadas} S10 disparadas, ${rechazadasS10} rechazadas por S10`);
});

test("en vivo: leerHistorial trae de v_score_contrato el peor contrato (con y sin dígito de verificación) y S10 exige dos firmas", { skip: !vivoCH && "sin credenciales de ClickHouse" }, async () => {
  const [{ cliente }, { leerHistorial }] = await Promise.all([import("../lib/ch.ts"), import("../lib/libro.ts")]);
  const c = cliente();
  try {
    const h = await leerHistorial(c, "901655627");
    assert.ok(h.contratos >= 1 && h.corrida_id, "v_score_contrato tiene contratos de 901655627 y una corrida");
    assert.deepEqual(h.cortes, CORTES, "cortes aud_nivel_*_min de PARAMETROS §21");
    const peor = historialSecop(base(), "901655627", h);
    assert.ok(["ALTO", "CRITICO"].includes(peor.nivel), `nivel ${peor.nivel}`);
    const d = evaluar(base(), asigH(h));
    assert.equal(d.regla, "S10");
    assert.match(d.motivo, new RegExp(`historial: ${peor.id_contrato.replaceAll(".", "\\.")} ${peor.nivel} ${peor.score}`));
    assert.ok(evaluar(base(), asigH(h, { aprobaciones: ["aprob1"] })).aceptado);
    // SECOP trae el NIT 900827011 con dígito de verificación (9008270116): los dos cruzan con el mismo contrato.
    const [sinDv, conDv] = await Promise.all([leerHistorial(c, "900827011"), leerHistorial(c, "9008270116")]);
    assert.ok(sinDv.marcados.length > 0);
    assert.deepEqual(sinDv.marcados, conDv.marcados);
    // Un NIT sin contratos en SECOP no dispara.
    const nadie = await leerHistorial(c, "999999999");
    assert.equal(nadie.contratos, 0);
    assert.equal(historialSecop(base(), "999999999", nadie).disparada, false);
  } finally { await c.close(); }
});

test("en vivo: una persona natural con A32 en la última corrida cruza por su hash PN- y S10 le pide dos firmas (ADR 0033)", { skip: !vivoCH && "sin credenciales de ClickHouse" }, async () => {
  const [{ cliente }, { leerHistorial }] = await Promise.all([import("../lib/ch.ts"), import("../lib/libro.ts")]);
  const c = cliente();
  try {
    // El hash PN- es el seudónimo que guarda la ingesta (nunca la cédula); leerHistorial lo cruza tal cual.
    const rs = await c.query({ query: `SELECT proveedor_id FROM v_score_contrato WHERE has(reglas, 'A32') AND startsWith(proveedor_id, 'PN-')
      AND nivel IN ('MEDIO', 'BAJO') ORDER BY valor DESC LIMIT 1`, format: "JSONEachRow" });
    const [r] = await rs.json<{ proveedor_id: string }>();
    if (!r) return; // la corrida vigente no tiene A32 de persona natural en MEDIO
    const h = await leerHistorial(c, r.proveedor_id, ["A32"]);
    assert.ok(h.persona_natural && h.marcados.some((x) => x.reglas.includes("A32")), "el contrato A32 entra en marcados");
    const d = evaluar(base(), asigH(h));
    assert.equal(d.regla, "S10", d.motivo);
    assert.match(d.motivo, /con A32 \(CO1\.PCCNTR\.\d+, valor \$[\d.]+\)/);
    assert.ok(!d.motivo.includes(r.proveedor_id), "el motivo no lleva ni el seudónimo");
    assert.ok(evaluar(base(), asigH(h, { aprobaciones: ["aprob1"] })).aceptado);
    assert.ok(evaluar({ ...base(), prm: { ...prm, gate_historial_reglas_firma: "" } }, asigH(h)).aceptado, "con la lista vacía, una firma basta");
  } finally { await c.close(); }
});

// ── Concurrencia (ADR 0027 y 0031) ─────────────────────────────────────────────────────────────────────
test("sin la cola, dos asignaciones evaluadas sobre el mismo saldo pasan las dos y rompen I1; en serie, la segunda es CUPO", () => {
  // AGUA: tope 400 M, comprometido 360 M; quedan 40 M y cada asignación pide 40 M (= máximo temprano, 10 % del tope).
  const e = base({ AGUA: 360_000_000 });
  const a1 = asig("AGUA", 40_000_000, { id: "x1", aprobaciones: ["aprob1"] }), a2 = asig("AGUA", 40_000_000, { id: "x2", aprobaciones: ["aprob1"] });
  // Lo que pasaría con dos instancias que leen el saldo a la vez: cada una ve 40 M libres.
  const [d1, d2] = [evaluar(e, a1), evaluar(e, a2)];
  assert.ok(d1.aceptado && d2.aceptado, "las dos lecturas viejas aceptan");
  const roto = aplicar(aplicar(e, d1.eventos), d2.eventos);
  assert.ok(roto.comprometido.AGUA > tope(roto, "AGUA"), "por eso hace falta el turno: comprometido > tope");
  // Con la cola por emergencia, la segunda se evalúa sobre el estado que dejó la primera.
  const tras1 = aplicar(e, d1.eventos);
  const s2 = evaluar(tras1, a2);
  assert.equal(s2.regla, "CUPO", s2.motivo);
  assert.equal(aplicar(tras1, s2.eventos).comprometido.AGUA, tope(e, "AGUA"));
});

// ── Defensa en profundidad entre instancias (ADR 0031) ───────────────────────────────────────────────────────────
test("reverso por concurrencia: la asignación que, releída tras escribir, deja el rubro sobre el tope se revierte con LIBERACION + RECHAZO", () => {
  const e = base({ AGUA: 360_000_000 });
  const a1 = asig("AGUA", 40_000_000, { id: "x1", aprobaciones: ["aprob1"] }), a2 = asig("AGUA", 40_000_000, { id: "x2", aprobaciones: ["aprob1"] });
  const [d1, d2] = [evaluar(e, a1), evaluar(e, a2)]; // dos instancias con el turno vencido leen el mismo saldo
  // x1 confirma y relee primero: solo se ve a sí misma, no hay exceso.
  const tras1 = aplicar(e, d1.eventos);
  assert.equal(reversoPorConcurrencia(tras1, d1.eventos[0]), null);
  // x2 confirma después y relee: ve las dos, el rubro pasa el tope y revierte la suya.
  const tras2 = aplicar(tras1, d2.eventos);
  const r = reversoPorConcurrencia(tras2, d2.eventos[0]);
  assert.ok(r && !r.aceptado);
  assert.equal(r.regla, "CONCURRENCIA");
  assert.deepEqual(r.eventos.map((v) => [v.id, v.tipo, v.regla, v.monto, v.asignacion_id]),
    [["x2:reverso", "LIBERACION", "CONCURRENCIA", 40_000_000, "x2"], ["x2:concurrencia", "RECHAZO", "CONCURRENCIA", 40_000_000, "x2"]]);
  assert.match(r.motivo, /comprometido quedó en \$440\.000\.000 de un tope de \$400\.000\.000 \(\+\$40\.000\.000\)/, "explicable: regla y números");
  const fin = aplicar(tras2, r.eventos);
  assert.equal(fin.comprometido.AGUA, tope(fin, "AGUA"), "I1 recuperada: comprometido = tope");
  assert.equal(fin.asignaciones.x2.monto, 0);
  // Ni otro tipo de evento ni una asignación que cabe se tocan.
  assert.equal(reversoPorConcurrencia(tras2, { ...d2.eventos[0], tipo: "FACTURA" }), null);
  assert.equal(reversoPorConcurrencia(fin, d1.eventos[0]), null);
});

test("propiedad: N asignaciones que escriben sin turno, cada una relee después de confirmar y revierte si ve exceso → el tope se sostiene", () => {
  let semilla = 7;
  const azar = () => ((semilla = (semilla * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let revertidas = 0;
  for (let corrida = 0; corrida < 500; corrida++) {
    const e = base({ AGUA: Math.floor(azar() * 400) * 1_000_000 });
    // Todas leen el mismo saldo (el peor caso: ninguna tiene el turno) y evalúan; pasan las que caben solas.
    const aceptadas = Array.from({ length: 2 + Math.floor(azar() * 6) }, (_, i) =>
      evaluar(e, asig("AGUA", (1 + Math.floor(azar() * 40)) * 1_000_000, { id: `p${i}`, aprobaciones: ["aprob1"] }))).filter((d) => d.aceptado);
    // Línea de tiempo al azar: cada instancia CONFIRMA su INSERT y, más tarde, RELEE (ve todo lo confirmado hasta ahí,
    // reversos incluidos) y, si ve exceso, confirma su reverso.
    const pasos = aceptadas.flatMap((_, i) => [{ i, paso: "confirma" }, { i, paso: "relee" }]);
    const orden: typeof pasos = [];
    const listo = new Set<number>();
    while (orden.length < pasos.length) {
      const posibles = pasos.filter((p) => !orden.includes(p) && (p.paso === "confirma" || listo.has(p.i)));
      const p = posibles[Math.floor(azar() * posibles.length)];
      orden.push(p);
      if (p.paso === "confirma") listo.add(p.i);
    }
    let libro = e;
    for (const { i, paso } of orden) {
      const v = aceptadas[i].eventos[0];
      if (paso === "confirma") { libro = aplicar(libro, aceptadas[i].eventos); continue; }
      const r = reversoPorConcurrencia(libro, v);
      if (r) { libro = aplicar(libro, r.eventos); revertidas++; }
    }
    assert.ok(libro.comprometido.AGUA <= tope(libro, "AGUA"), `corrida ${corrida}: comprometido ${libro.comprometido.AGUA} > tope ${tope(libro, "AGUA")}`);
    for (const a of Object.values(libro.asignaciones)) assert.ok(a.monto >= 0 && a.causado <= a.monto && a.pagado <= a.causado);
  }
  assert.ok(revertidas > 0, "el generador produce carreras de verdad");
});

test("reprogramación con rubros nuevos: entra un rubro declarado; sin declararlo se rechaza; Σ sigue en 100 %", () => {
  const e = base({ ALB: 100_000_000 });
  const pesos = { ...PESOS, LOG: 50_000, R09: 50_000 };
  const sin = evaluar(e, { tipo: "REPROGRAMACION", id: "n0", usuario: "coord1", motivo: "nuevo rubro", pesos });
  assert.equal(sin.aceptado, false);
  assert.equal(sin.regla, "PESOS");
  const d = evaluar(e, { tipo: "REPROGRAMACION", id: "n1", usuario: "coord1", motivo: "nuevo rubro", pesos, rubros_nuevos: ["R09"] });
  assert.ok(d.aceptado, d.motivo);
  const despues = aplicar(e, d.eventos);
  assert.equal(tope(despues, "R09"), 100_000_000);
  assert.equal(Object.values(despues.pesos).reduce((a, b) => a + b, 0), PPM);
  assert.equal(Object.values(despues.pesos_base).reduce((a, b) => a + b, 0), PPM);
  for (const malo of ["AGUA", "GLOBAL", "r-9"])
    assert.equal(evaluar(e, { tipo: "REPROGRAMACION", id: "n2", usuario: "coord1", motivo: "m", pesos, rubros_nuevos: [malo] }).regla, "PESOS");
});

test("distribución inicial de una emergencia nueva: todos los rubros entran como nuevos", () => {
  const e: Estado = { ...base(), total: 0, pesos: {}, pesos_base: {} };
  const pesos = { R01: 310_000, R02: 180_000, R03: 170_000, R04: 130_000, R05: 90_000, R06: 60_000, R07: 40_000, R08: 20_000 };
  const d = evaluar(e, { tipo: "REPROGRAMACION", id: "i", usuario: "coord1", motivo: "distribución inicial", pesos, rubros_nuevos: Object.keys(pesos) });
  assert.ok(d.aceptado, d.motivo);
  assert.deepEqual(aplicar(e, d.eventos).pesos, pesos);
  const mal = evaluar(e, { tipo: "REPROGRAMACION", id: "i2", usuario: "coord1", motivo: "m", pesos: { ...pesos, R08: 10_000 }, rubros_nuevos: Object.keys(pesos) });
  assert.equal(mal.regla, "PESOS");
});

// ── Reglas de alertas del tablero: CUFE entre emergencias, S2/S4/S6 al asignar, sobreprecio de mercado ──────────────

test("D1 entre emergencias: un CUFE ya aceptado en otra emergencia rechaza la factura con alerta enlazada", () => {
  const d = evaluar(conAsignacion(), fac({ cufe_en_otra: { emergencia_id: "inundacion-2026", factura_id: "f-77", numero: "FE-77" } }));
  assert.equal(d.aceptado, false);
  assert.equal(d.regla, "D1");
  assert.match(d.motivo, /repite el CUFE de la FE-77 \(f-77\), ya aceptada en la emergencia inundacion-2026/);
  assert.equal(JSON.parse(d.alertas![0].evidencia!).original, "f-77");
});

test("S2, S4 y S6 al asignar: suman al score, piden segunda firma o rechazan, y sin dato no se evalúan", () => {
  const e = base();
  const t = tope(e, "ALB"); // 500 M
  const p = { ...prov(), score: 0, ciiu: "4290", rubros_ciiu: ["LOG"], rubros_mapeados: ["ALB", "LOG"], mayor_previo: 1_000_000 };
  const s = senalesAsignacion(e, { rubro: "ALB", monto: 40_000_000 }, p, t);
  assert.deepEqual(s.map((x) => x.codigo), ["S2", "S4"]);
  assert.match(s[1].texto, /40 veces su mayor contrato previo/);
  assert.deepEqual(senalesAsignacion(e, { rubro: "ALB", monto: 40_000_000 }, { ...prov(), ciiu: "4290", mayor_previo: null }, t), []);
  e.asignaciones = { x: { rubro: "ALB", proveedor_nit: "900", monto: 120_000_000, facturado: 0, causado: 0, pagado: 0, fecha: "2026-11-01" } };
  assert.deepEqual(senalesAsignacion(e, { rubro: "ALB", monto: 40_000_000 }, prov(), t).map((x) => x.codigo), ["S6"]);

  const firma = evaluar(base(), asig("ALB", 40_000_000, { proveedor: { ...p, score: 0 } })); // 0 + 20 + 15 = 35 ≥ 30
  assert.equal(firma.regla, "FIRMAS");
  assert.match(firma.motivo, /score del proveedor con esta asignación 35/);
  assert.ok(evaluar(base(), asig("ALB", 40_000_000, { proveedor: { ...p, score: 0 }, aprobaciones: ["aprob1"] })).aceptado);
  const no = evaluar(base(), asig("ALB", 40_000_000, { proveedor: { ...p, score: 25 } })); // 25 + 35 = 60
  assert.equal(no.regla, "PROVEEDOR");
  assert.deepEqual(no.alertas!.map((x) => x.regla), ["S2", "S4"]);
  const ok = evaluar(base(), asig("ALB", 4_000_000, { proveedor: { ...p, rubros_ciiu: ["ALB"] } }));
  assert.ok(ok.aceptado);
  assert.equal(ok.alertas, undefined);
});

test("sobreprecio de mercado: mediana pública con n mínimo, alerta sin retener el pago", () => {
  const caro = { ...carpa(20, 1_300_000), techo: 2_000_000, mercado: { mediana: 1_000_000, n: 12, fuente: "la Tienda Virtual del Estado" } };
  assert.equal(sobreprecioMercado(base(), [caro]).length, 1);
  assert.match(sobreprecioMercado(base(), [caro])[0].texto, /mediana de la Tienda Virtual del Estado \$1\.000\.000 \(n = 12, \+30 %\)/);
  assert.equal(sobreprecioMercado(base(), [{ ...caro, mercado: null }]).length, 0);
  const e = conAsignacion();
  e.asignaciones.a1.monto = 50_000_000;
  const d = evaluar(e, fac({ lineas: [caro] }));
  assert.ok(d.aceptado);
  const m = d.alertas!.find((x) => x.regla === "SOBREPRECIO_MERCADO")!;
  assert.equal(m.nivel, "ALERTA");
});
