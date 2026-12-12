// Compuerta de cupo: evaluar(estado, solicitud) -> decisión + eventos a registrar. Función pura (SPEC §2):
// no lee ni escribe nada; la serialización y la persistencia están en libro.ts. Montos en COP enteros, pesos en ppm.
// Todos los umbrales llegan en `estado.prm` desde la tabla `parametros` (PARAMETROS.md), ninguno vive aquí.

export const PPM = 1_000_000;

export type Prm = {
  umbral_alerta: number; umbral_critico: number; umbral_bloqueo: number;
  aprobaciones_critico: number; aprobaciones_reserva: number; aprobaciones_proveedor_alerta: number;
  monto_max_temprano: number; monto_max_tardio: number; dias_inscripcion_temprana: number;
  rubro_reserva: string;
};

export type Proveedor = {
  nit: string;
  estado: "PENDIENTE" | "VALIDADO" | "VALIDADO_CON_ALERTA" | "NO_VALIDADO";
  fecha_inscripcion: string; // YYYY-MM-DD
};

export type Estado = {
  emergencia_id: string;
  declaratoria: string; // YYYY-MM-DD
  total: number; // total vigente = Σ ADICION − Σ REDUCCION
  pesos: Record<string, number>; // última REPROGRAMACION, ppm
  comprometido: Record<string, number>; // Σ ASIGNACION − Σ LIBERACION por rubro
  prm: Prm;
};

export type Solicitud =
  | { tipo: "ASIGNACION"; id: string; rubro: string; monto: number; proveedor?: Proveedor; usuario: string;
      aprobaciones?: string[]; actor_id?: string; motivo: string; municipio_dane?: string; item_catalogo?: string; cantidad?: number }
  | { tipo: "ADICION" | "REDUCCION"; id: string; monto: number; usuario: string; actor_id?: string; motivo: string };

type Presupuesto = Extract<Solicitud, { tipo: "ADICION" | "REDUCCION" }>;

// Fila de eventos_libro (solo las columnas que la compuerta llena).
export type Evento = {
  id: string; tipo: string; rubro: string; monto: number; usuario: string; motivo: string;
  regla?: string; tipo_intentado?: string; actor_id?: string; proveedor_nit?: string; asignacion_id?: string;
  municipio_dane?: string; item_catalogo?: string; cantidad?: number; pesos?: Record<string, number>; aprobaciones?: string[];
};

export type Decision = { aceptado: boolean; regla: string; motivo: string; eventos: Evento[] };

export const tope = (e: Pick<Estado, "total" | "pesos">, rubro: string) =>
  Math.floor((e.total * (e.pesos[rubro] ?? 0)) / PPM);

export function semaforo(e: Estado, rubro: string, comprometido = e.comprometido[rubro] ?? 0) {
  const t = tope(e, rubro);
  if (comprometido > t) return "SOBREGIRADO";
  const uso = t === 0 ? 1 : comprometido / t;
  if (uso >= e.prm.umbral_bloqueo) return "BLOQUEADO";
  if (uso >= e.prm.umbral_critico) return "CRITICO";
  if (uso >= e.prm.umbral_alerta) return "ALERTA";
  return "ABIERTO";
}

const cop = (n: number) => "$" + n.toLocaleString("es-CO");
const dias = (desde: string, hasta: string) => (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;

export function evaluar(e: Estado, s: Solicitud): Decision {
  if (!Number.isSafeInteger(s.monto) || s.monto <= 0) return rechazo(s, "MONTO", `monto inválido: ${s.monto}`);
  if (s.tipo === "ASIGNACION") return asignar(e, s);
  if (s.tipo === "ADICION") return adicionar(e, s);
  return reducir(e, s);
}

function rechazo(s: Solicitud, regla: string, motivo: string): Decision {
  const rubro = s.tipo === "ASIGNACION" ? s.rubro : "GLOBAL";
  return {
    aceptado: false, regla, motivo,
    eventos: [{ id: s.id, tipo: "RECHAZO", rubro, monto: s.monto, usuario: s.usuario, motivo, regla, tipo_intentado: s.tipo,
      actor_id: s.actor_id, proveedor_nit: s.tipo === "ASIGNACION" ? s.proveedor?.nit : undefined }],
  };
}

function asignar(e: Estado, s: Extract<Solicitud, { tipo: "ASIGNACION" }>): Decision {
  const p = s.proveedor;
  if (!(s.rubro in e.pesos)) return rechazo(s, "RUBRO", `rubro ${s.rubro} no existe en la emergencia`);
  if (!p || (p.estado !== "VALIDADO" && p.estado !== "VALIDADO_CON_ALERTA"))
    return rechazo(s, "PROVEEDOR", `proveedor ${p?.nit ?? "(sin NIT)"} ${p ? p.estado : "no inscrito"}: solo se asigna a proveedores validados`);

  const t = tope(e, s.rubro);
  const comp = e.comprometido[s.rubro] ?? 0;
  const estado = semaforo(e, s.rubro);
  if (estado === "SOBREGIRADO" || estado === "BLOQUEADO")
    return rechazo(s, "CUPO", `${s.rubro} está ${estado}: comprometido ${cop(comp)} de un tope de ${cop(t)}`);
  if (s.monto > t - comp)
    return rechazo(s, "CUPO", `monto ${cop(s.monto)} > disponible ${cop(t - comp)} en ${s.rubro} (tope ${cop(t)})`);

  const tardia = dias(e.declaratoria, p.fecha_inscripcion) > e.prm.dias_inscripcion_temprana;
  const max = Math.floor(t * (tardia ? e.prm.monto_max_tardio : e.prm.monto_max_temprano));
  if (s.monto > max)
    return rechazo(s, "MONTO_MAX", `monto ${cop(s.monto)} > máximo por asignación ${cop(max)} (${tardia ? "inscripción tardía" : "inscripción temprana"}, ${Math.round(100 * (tardia ? e.prm.monto_max_tardio : e.prm.monto_max_temprano))} % del tope de ${s.rubro})`);

  // Firmas: el usuario cuenta como una; se exige la mayor de las tres reglas (misma lógica que la invariante I5).
  const firmas = new Set([s.usuario, ...(s.aprobaciones ?? [])]).size;
  const usoDespues = t === 0 ? 1 : (comp + s.monto) / t;
  const exigencias: [number, string][] = [
    [s.rubro === e.prm.rubro_reserva ? e.prm.aprobaciones_reserva : 1, "rubro de reserva"],
    [usoDespues >= e.prm.umbral_critico ? e.prm.aprobaciones_critico : 1, `uso tras asignar ${Math.round(100 * usoDespues)} %`],
    [p.estado === "VALIDADO_CON_ALERTA" ? e.prm.aprobaciones_proveedor_alerta : 1, "proveedor validado con alerta"],
  ];
  const [requeridas, por] = exigencias.reduce((a, b) => (b[0] > a[0] ? b : a));
  if (firmas < requeridas) return rechazo(s, "FIRMAS", `${por}: exige ${requeridas} firmas distintas, hay ${firmas}`);

  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [{ id: s.id, tipo: "ASIGNACION", rubro: s.rubro, monto: s.monto, usuario: s.usuario, motivo: s.motivo,
      actor_id: s.actor_id, proveedor_nit: p.nit, asignacion_id: s.id, municipio_dane: s.municipio_dane,
      item_catalogo: s.item_catalogo, cantidad: s.cantidad, aprobaciones: s.aprobaciones ?? [] }],
  };
}

function adicionar(e: Estado, s: Presupuesto): Decision {
  const despues = { ...e, total: e.total + s.monto };
  const eventos: Evento[] = [{ id: s.id, tipo: "ADICION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, motivo: s.motivo, actor_id: s.actor_id }];
  // Un rubro BLOQUEADO o SOBREGIRADO que recupera disponible se reabre solo, y queda en el libro.
  for (const r of Object.keys(e.pesos)) {
    const antes = semaforo(e, r), ahora = semaforo(despues, r);
    if ((antes === "BLOQUEADO" || antes === "SOBREGIRADO") && ahora !== "BLOQUEADO" && ahora !== "SOBREGIRADO")
      eventos.push({ id: `${s.id}:des:${r}`, tipo: "DESBLOQUEO", rubro: r, monto: 0, usuario: "sistema", regla: "ADICION",
        motivo: `${r} pasa de ${antes} a ${ahora}: tope ${cop(tope(e, r))} → ${cop(tope(despues, r))}` });
  }
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Reducción (PARAMETROS §2): la reserva absorbe primero con su disponible; el resto se reparte entre los demás
// rubros en proporción a sus pesos. Se emite REPROGRAMACION con los pesos nuevos (Σ = 100 %) y un SOBREGIRO por
// cada rubro que queda con comprometido > tope. No se cancela nada.
function reducir(e: Estado, s: Presupuesto): Decision {
  const nuevoTotal = e.total - s.monto;
  if (nuevoTotal <= 0) return rechazo(s, "TOTAL", `reducción ${cop(s.monto)} ≥ total vigente ${cop(e.total)}`);

  const rubros = Object.keys(e.pesos);
  const res = e.prm.rubro_reserva;
  const topes = Object.fromEntries(rubros.map((r) => [r, tope(e, r)]));
  const absorbe = res in topes ? Math.min(s.monto, Math.max(0, topes[res] - (e.comprometido[res] ?? 0))) : 0;
  const resto = s.monto - absorbe;
  const otros = rubros.filter((r) => r !== res);
  const pesoOtros = otros.reduce((a, r) => a + e.pesos[r], 0);
  const nuevos: Record<string, number> = {};
  for (const r of rubros) {
    const t = r === res ? topes[r] - absorbe : topes[r] - (pesoOtros ? (resto * e.pesos[r]) / pesoOtros : 0);
    nuevos[r] = Math.max(0, t);
  }
  // A ppm, con el residuo de redondeo en el rubro de mayor peso para que sumen exactamente 1.000.000.
  const ppm = Object.fromEntries(rubros.map((r) => [r, Math.round((nuevos[r] / nuevoTotal) * PPM)]));
  const mayor = rubros.reduce((a, b) => (ppm[b] > ppm[a] ? b : a));
  ppm[mayor] += PPM - rubros.reduce((a, r) => a + ppm[r], 0);

  const despues = { ...e, total: nuevoTotal, pesos: ppm };
  const eventos: Evento[] = [
    { id: s.id, tipo: "REDUCCION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, motivo: s.motivo, actor_id: s.actor_id },
    { id: `${s.id}:rep`, tipo: "REPROGRAMACION", rubro: "GLOBAL", monto: 0, usuario: s.usuario, pesos: ppm,
      motivo: `Reducción de ${cop(s.monto)}: la reserva absorbe ${cop(absorbe)} y ${cop(resto)} se reparte por pesos` },
  ];
  for (const r of rubros) {
    const comp = e.comprometido[r] ?? 0, t = tope(despues, r);
    if (comp > t && semaforo(e, r) !== "SOBREGIRADO")
      eventos.push({ id: `${s.id}:sob:${r}`, tipo: "SOBREGIRO", rubro: r, monto: comp - t, usuario: "sistema", regla: "RECORTE",
        motivo: `${r} comprometido ${cop(comp)} > tope ${cop(t)}: sobregiro ${cop(comp - t)}` });
  }
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Aplica los eventos aceptados al estado en memoria (lo usan los tests; el estado real se relee del libro).
export function aplicar(e: Estado, eventos: Evento[]): Estado {
  const n: Estado = { ...e, pesos: { ...e.pesos }, comprometido: { ...e.comprometido } };
  for (const v of eventos) {
    if (v.tipo === "ADICION") n.total += v.monto;
    if (v.tipo === "REDUCCION") n.total -= v.monto;
    if (v.tipo === "REPROGRAMACION" && v.pesos) n.pesos = { ...v.pesos };
    if (v.tipo === "ASIGNACION") n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) + v.monto;
    if (v.tipo === "LIBERACION") n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) - v.monto;
  }
  return n;
}
