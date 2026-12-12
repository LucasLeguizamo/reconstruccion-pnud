// Compuerta de cupo: evaluar(estado, solicitud) -> decisión + eventos a registrar. Función pura (SPEC §2):
// no lee ni escribe nada; la serialización y la persistencia están en libro.ts. Montos en COP enteros, pesos en ppm.
// Todos los umbrales llegan en `estado.prm` desde la tabla `parametros` (PARAMETROS.md), ninguno vive aquí.
import { conflictoFunciones } from "./permisos.ts";

export const PPM = 1_000_000;

export type Prm = {
  umbral_alerta: number; umbral_critico: number; umbral_bloqueo: number;
  aprobaciones_critico: number; aprobaciones_reserva: number; aprobaciones_proveedor_alerta: number;
  aprobaciones_sobregiro: number; reserva_absorbe_reducciones_primero: number;
  monto_max_temprano: number; monto_max_tardio: number; dias_inscripcion_temprana: number;
  sobreprecio_alerta: number; sobreprecio_bloqueo: number; tolerancia_cantidad: number;
  rubro_reserva: string;
};

export type Proveedor = {
  nit: string;
  estado: "PENDIENTE" | "VALIDADO" | "VALIDADO_CON_ALERTA" | "NO_VALIDADO";
  fecha_inscripcion: string; // YYYY-MM-DD
};

// Una asignación y lo que ya colgó de ella. `monto` es lo asignado menos lo liberado.
export type Asignacion = { rubro: string; proveedor_nit: string; monto: number; facturado: number; causado: number; pagado: number };

// Factura ACEPTADA (con evento FACTURA en el libro). Las rechazadas no cuentan para D1–D3 ni para el cupo.
export type Factura = {
  asignacion_id: string; nit: string; numero: string; cufe: string; sha256: string; total: number;
  causado: number; pagado: number; receptores: string[]; // usuarios que registraron su RECIBIDO
};

// Línea de factura. `nombre`, `techo` y `techo_fuente` los pone libro.ts desde catalogo_items (precio techo vigente,
// PARAMETROS §4 referencia 3); nunca vienen del formulario.
export type Linea = { linea: number; item: string; cantidad: number; precio_unitario: number; nombre?: string; techo?: number | null; techo_fuente?: string };

export type Estado = {
  emergencia_id: string;
  declaratoria: string; // YYYY-MM-DD
  total: number; // total vigente = Σ ADICION − Σ REDUCCION
  pesos: Record<string, number>; // vigentes: última REPROGRAMACION, ppm
  // Pesos base (PARAMETROS §2): la distribución que decidieron personas. Recortes y adiciones mueven los vigentes,
  // no los base; las adiciones reparten por los base, así la reserva consumida por un recorte se recupera.
  pesos_base: Record<string, number>;
  comprometido: Record<string, number>; // Σ ASIGNACION − Σ LIBERACION por rubro
  // Sobregiro aceptado con justificación y firmas: monto aceptado, si la última marca SOBREGIRO del rubro es la aceptación.
  sobregiro_aceptado: Record<string, number>;
  asignaciones: Record<string, Asignacion>;
  facturas: Record<string, Factura>;
  prm: Prm;
};

type Base = { id: string; usuario: string; motivo: string; actor_id?: string };
export type Solicitud =
  | (Base & { tipo: "ASIGNACION"; rubro: string; monto: number; proveedor?: Proveedor; aprobaciones?: string[];
      municipio_dane?: string; item_catalogo?: string; cantidad?: number })
  | (Base & { tipo: "ADICION" | "REDUCCION"; monto: number })
  // Salida 1 del sobregiro: pesos nuevos completos (Σ = 100 %). `marcar_sobregiro` = rubros que se aceptan por debajo
  // de lo comprometido a sabiendas (quedan SOBREGIRADO en la cola); sin marca, eso se rechaza.
  // `pesos_previos`: los vigentes sobre los que se armó el pedido; si cambiaron antes del turno en la cola, se rechaza.
  | (Base & { tipo: "REPROGRAMACION"; pesos: Record<string, number>; aprobaciones?: string[]; marcar_sobregiro?: string[];
      pesos_previos?: Record<string, number> })
  // Salida 2: devolver al cupo saldo no ejecutado (no facturado) de una asignación.
  | (Base & { tipo: "LIBERACION"; asignacion_id: string; monto: number })
  // Salida 3: aceptar el sobregiro de un rubro con justificación (motivo) y segunda firma.
  | (Base & { tipo: "ACEPTAR_SOBREGIRO"; rubro: string; aprobaciones?: string[] })
  // Ciclo de pago (PARAMETROS §2–§6). FACTURA trae su cabecera y líneas; RECIBIDO y PAGO reciben las líneas (y PAGO
  // las alertas BLOQUEA abiertas de la factura) desde libro.ts, leídas dentro del turno de la cola.
  | (Base & { tipo: "FACTURA"; factura_id: string; asignacion_id: string; nit: string; numero: string; cufe: string; sha256?: string;
      fecha_emision: string; lineas: Linea[] })
  | (Base & { tipo: "RECIBIDO"; factura_id: string; lugar: string; municipio_dane?: string; evidencia: string;
      cantidades: Record<number, number>; lineas?: Linea[] })
  | (Base & { tipo: "PAGO"; factura_id: string; monto: number; lineas?: Linea[]; bloqueos?: { regla: string; detalle: string }[] });

type Presupuesto = Extract<Solicitud, { tipo: "ADICION" | "REDUCCION" }>;

// Fila de eventos_libro (solo las columnas que la compuerta llena).
export type Evento = {
  id: string; tipo: string; rubro: string; monto: number; usuario: string; motivo: string;
  regla?: string; tipo_intentado?: string; actor_id?: string; proveedor_nit?: string; asignacion_id?: string; factura_id?: string;
  municipio_dane?: string; item_catalogo?: string; cantidad?: number; pesos?: Record<string, number>; aprobaciones?: string[];
  detalle?: string;
};

// Alerta explicable que acompaña la decisión (tabla `alertas`): regla, nivel, el número y el umbral.
export type Alerta = {
  regla: string; nivel: "ALERTA" | "BLOQUEA"; entidad_tipo: string; entidad_id: string; valor: number; umbral: number; unidad: string;
  detalle: string; evidencia?: string;
};

export type Decision = { aceptado: boolean; regla: string; motivo: string; eventos: Evento[]; alertas?: Alerta[] };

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

export const sobregiro = (e: Estado, rubro: string) => Math.max(0, (e.comprometido[rubro] ?? 0) - tope(e, rubro));

// Cola de reprogramación (SPEC §2): rubros sobregirados que nadie resolvió. Uno aceptado sale de la cola mientras su
// sobregiro no crezca por encima de lo aceptado.
export const pendienteDeResolver = (e: Estado, rubro: string) => sobregiro(e, rubro) > (e.sobregiro_aceptado[rubro] ?? 0);

export const cop = (n: number) => "$" + n.toLocaleString("es-CO");
const pct = (ppm: number) => `${(ppm / 10_000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`;
const dias = (desde: string, hasta: string) => (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
const firmas = (usuario: string, aprobaciones: string[] = []) => new Set([usuario, ...aprobaciones]).size;

export function evaluar(e: Estado, s: Solicitud): Decision {
  if ("monto" in s && (!Number.isSafeInteger(s.monto) || s.monto <= 0)) return rechazo(s, "MONTO", `monto inválido: ${s.monto}`);
  switch (s.tipo) {
    case "ASIGNACION": return asignar(e, s);
    case "ADICION": return adicionar(e, s);
    case "REDUCCION": return reducir(e, s);
    case "REPROGRAMACION": return reprogramar(e, s);
    case "LIBERACION": return liberar(e, s);
    case "ACEPTAR_SOBREGIRO": return aceptarSobregiro(e, s);
    case "FACTURA": return facturar(e, s);
    case "RECIBIDO": return recibir(e, s);
    case "PAGO": return pagar(e, s);
  }
}

// Monto y rubro con que un pedido aparece en el libro cuando se rechaza (también lo usa libro.ts para los R1).
export const montoDe = (s: Solicitud) => ("monto" in s && Number.isSafeInteger(s.monto) && s.monto > 0 ? s.monto : 0);
export const rubroDe = (s: Solicitud) => ("rubro" in s ? s.rubro : "GLOBAL");

function rechazo(s: Solicitud, regla: string, motivo: string, extra: Partial<Evento> = {}, alertas?: Alerta[]): Decision {
  return {
    aceptado: false, regla, motivo, alertas,
    eventos: [{ id: s.id, tipo: "RECHAZO", rubro: rubroDe(s), monto: montoDe(s), usuario: s.usuario, motivo, regla, tipo_intentado: s.tipo,
      actor_id: s.actor_id, proveedor_nit: s.tipo === "ASIGNACION" ? s.proveedor?.nit : undefined,
      aprobaciones: "aprobaciones" in s ? s.aprobaciones ?? [] : [], factura_id: "factura_id" in s ? s.factura_id : undefined, ...extra }],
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
  const hay = firmas(s.usuario, s.aprobaciones);
  const usoDespues = t === 0 ? 1 : (comp + s.monto) / t;
  const exigencias: [number, string][] = [
    [s.rubro === e.prm.rubro_reserva ? e.prm.aprobaciones_reserva : 1, "rubro de reserva"],
    [usoDespues >= e.prm.umbral_critico ? e.prm.aprobaciones_critico : 1, `uso tras asignar ${Math.round(100 * usoDespues)} %`],
    [p.estado === "VALIDADO_CON_ALERTA" ? e.prm.aprobaciones_proveedor_alerta : 1, "proveedor validado con alerta"],
  ];
  const [requeridas, por] = exigencias.reduce((a, b) => (b[0] > a[0] ? b : a));
  if (hay < requeridas) return rechazo(s, "FIRMAS", `${por}: exige ${requeridas} firmas distintas, hay ${hay}`);

  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [{ id: s.id, tipo: "ASIGNACION", rubro: s.rubro, monto: s.monto, usuario: s.usuario, motivo: s.motivo,
      actor_id: s.actor_id, proveedor_nit: p.nit, asignacion_id: s.id, municipio_dane: s.municipio_dane,
      item_catalogo: s.item_catalogo, cantidad: s.cantidad, aprobaciones: s.aprobaciones ?? [] }],
  };
}

// Topes deseados (COP, con decimales) → ppm que suman exactamente 1.000.000; el residuo de redondeo va al rubro de
// mayor peso. Con total 0 no hay pesos que derivar: se devuelven los vigentes.
function aPpm(topes: Record<string, number>, total: number, respaldo: Record<string, number>): Record<string, number> {
  const rubros = Object.keys(topes);
  if (total <= 0 || !rubros.length) return { ...respaldo };
  const ppm = Object.fromEntries(rubros.map((r) => [r, Math.max(0, Math.round((topes[r] / total) * PPM))]));
  return ajustar(ppm);
}

// Lleva Σ ppm a 1.000.000 tocando el rubro de mayor peso (que siempre puede absorber unos pocos ppm).
function ajustar(ppm: Record<string, number>): Record<string, number> {
  const rubros = Object.keys(ppm);
  const mayor = rubros.reduce((a, b) => (ppm[b] > ppm[a] ? b : a));
  ppm[mayor] += PPM - rubros.reduce((a, r) => a + ppm[r], 0);
  return ppm;
}

const iguales = (a: Record<string, number>, b: Record<string, number>) =>
  Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]);

// Evento REPROGRAMACION: lleva los pesos vigentes y, en `detalle`, los pesos base (así el estado se relee del libro).
const reprogramacion = (id: string, usuario: string, pesos: Record<string, number>, base: Record<string, number>, motivo: string,
  extra: Partial<Evento> = {}): Evento =>
  ({ id, tipo: "REPROGRAMACION", rubro: "GLOBAL", monto: 0, usuario, pesos, motivo, detalle: JSON.stringify({ pesos_base: base }), ...extra });

// Un rubro BLOQUEADO o SOBREGIRADO que recupera disponible se reabre solo, y queda en el libro (PARAMETROS §2.4).
function desbloqueos(antes: Estado, despues: Estado, id: string, regla: string): Evento[] {
  const cerrado = (x: string) => x === "BLOQUEADO" || x === "SOBREGIRADO";
  return Object.keys(despues.pesos).flatMap((r) => {
    const a = semaforo(antes, r), d = semaforo(despues, r);
    return cerrado(a) && !cerrado(d)
      ? [{ id: `${id}:des:${r}`, tipo: "DESBLOQUEO", rubro: r, monto: 0, usuario: "sistema", regla,
          motivo: `${r} pasa de ${a} a ${d}: tope ${cop(tope(antes, r))} → ${cop(tope(despues, r))}, comprometido ${cop(despues.comprometido[r] ?? 0)}` }]
      : [];
  });
}

// SOBREGIRO por cada rubro que el cambio deja (o deja peor) con comprometido > tope.
function sobregiros(antes: Estado, despues: Estado, id: string, regla: string, rubros = Object.keys(despues.pesos)): Evento[] {
  const disponibleOtros = (r: string) => Object.keys(despues.pesos).filter((x) => x !== r)
    .reduce((a, x) => a + Math.max(0, tope(despues, x) - (despues.comprometido[x] ?? 0)), 0);
  return rubros.flatMap((r) => {
    const s = sobregiro(despues, r);
    if (s === 0 || (semaforo(antes, r) === "SOBREGIRADO" && s <= sobregiro(antes, r))) return [];
    return [{ id: `${id}:sob:${r}`, tipo: "SOBREGIRO", rubro: r, monto: s, usuario: "sistema", regla,
      motivo: `${r} comprometido ${cop(despues.comprometido[r] ?? 0)} > tope ${cop(tope(despues, r))}: sobregiro ${cop(s)}. ` +
        `Resolver: mover peso (hay ${cop(disponibleOtros(r))} disponibles en otros rubros), liberar saldo o aceptarlo con dos firmas` }];
  });
}

// Adición (PARAMETROS §2.4): cada rubro recibe monto × peso BASE. Si los pesos vigentes difieren de los base (la
// reserva absorbió un recorte), la adición los acerca: la reserva se recupera. Se emite REPROGRAMACION solo si cambian.
function adicionar(e: Estado, s: Presupuesto): Decision {
  const total = e.total + s.monto;
  const deseados = Object.fromEntries(Object.keys(e.pesos).map((r) => [r, tope(e, r) + (s.monto * (e.pesos_base[r] ?? 0)) / PPM]));
  const pesos = aPpm(deseados, total, e.pesos);
  const despues: Estado = { ...e, total, pesos };
  const eventos: Evento[] = [{ id: s.id, tipo: "ADICION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, motivo: s.motivo, actor_id: s.actor_id }];
  if (!iguales(pesos, e.pesos)) {
    const res = e.prm.rubro_reserva;
    eventos.push(reprogramacion(`${s.id}:rep`, s.usuario, pesos, e.pesos_base, `Adición de ${cop(s.monto)} repartida por pesos base` +
      (res in pesos ? `: ${res} pasa de ${pct(e.pesos[res])} a ${pct(pesos[res])} (base ${pct(e.pesos_base[res] ?? 0)})` : ""), { regla: "ADICION" }));
  }
  eventos.push(...desbloqueos(e, despues, s.id, "ADICION"));
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Reducción (PARAMETROS §2.3): la reserva absorbe primero con su disponible (consumo de reserva: baja su peso vigente,
// no su peso base); el resto se reparte entre los demás rubros en proporción a sus pesos vigentes. Se emite
// REPROGRAMACION con los pesos nuevos (Σ = 100 %) y un SOBREGIRO por cada rubro que queda con comprometido > tope.
// No se cancela nada, y el recorte no se corre a los rubros con saldo: eso cambiaría prioridades sin que nadie lo
// decida. Mover peso es la salida 1 del sobregiro, a cargo del coordinador (ADR 0005).
function reducir(e: Estado, s: Presupuesto): Decision {
  const total = e.total - s.monto;
  if (total <= 0) return rechazo(s, "TOTAL", `reducción ${cop(s.monto)} ≥ total vigente ${cop(e.total)}`);

  const rubros = Object.keys(e.pesos);
  const res = e.prm.rubro_reserva;
  const topes = Object.fromEntries(rubros.map((r) => [r, tope(e, r)]));
  // Con la regla activa, la reserva solo pierde su disponible (lo comprometido en ella no se toca) y el resto va a los
  // demás; con la regla apagada, la reserva es un rubro más en el reparto proporcional.
  const primero = !!e.prm.reserva_absorbe_reducciones_primero && res in topes;
  const absorbe = primero ? Math.min(s.monto, Math.max(0, topes[res] - (e.comprometido[res] ?? 0))) : 0;
  const resto = s.monto - absorbe;
  const reparten = rubros.filter((r) => !primero || r !== res);
  const pesoReparten = reparten.reduce((a, r) => a + e.pesos[r], 0);
  const deseados = Object.fromEntries(rubros.map((r) => [r, Math.max(0,
    primero && r === res ? topes[r] - absorbe : topes[r] - (pesoReparten ? (resto * e.pesos[r]) / pesoReparten : 0))]));
  const pesos = aPpm(deseados, total, e.pesos);

  const despues: Estado = { ...e, total, pesos };
  const eventos: Evento[] = [
    { id: s.id, tipo: "REDUCCION", rubro: "GLOBAL", monto: s.monto, usuario: s.usuario, motivo: s.motivo, actor_id: s.actor_id },
    reprogramacion(`${s.id}:rep`, s.usuario, pesos, e.pesos_base,
      `Reducción de ${cop(s.monto)}: la reserva absorbe ${cop(absorbe)} y ${cop(resto)} se reparte por pesos`, { regla: "RECORTE" }),
    ...sobregiros(e, despues, s.id, "RECORTE"),
  ];
  return { aceptado: true, regla: "", motivo: s.motivo, eventos };
}

// Reprogramación manual (SPEC §2, salida 1 del sobregiro). Rechaza si: cambia el conjunto de rubros, Σ ≠ 100 %, deja
// un rubro con tope < comprometido que no estaba así (o lo empeora) sin marcarlo, o baja el tope de la reserva sin
// las firmas de la reserva. Los pesos base se mueven por la misma diferencia: lo que no se tocó (p. ej. la reserva
// consumida por un recorte) sigue esperando recuperarse con la próxima adición.
function reprogramar(e: Estado, s: Extract<Solicitud, { tipo: "REPROGRAMACION" }>): Decision {
  const rubros = Object.keys(e.pesos);
  if (s.pesos_previos && !iguales(s.pesos_previos, e.pesos))
    return rechazo(s, "CONCURRENCIA", "los pesos cambiaron (otro recorte, adición o reprogramación) desde que se armó el pedido; volvé a calcularlo");
  const claves = Object.keys(s.pesos ?? {});
  if (claves.length !== rubros.length || !claves.every((r) => r in e.pesos))
    return rechazo(s, "PESOS", `la reprogramación debe traer exactamente los rubros ${rubros.join(", ")}; trae ${claves.join(", ") || "ninguno"}`);
  const malo = claves.find((r) => !Number.isSafeInteger(s.pesos[r]) || s.pesos[r] < 0);
  if (malo) return rechazo(s, "PESOS", s.pesos[malo] < 0
    ? `${malo} no tiene peso suficiente: quedaría en ${pct(s.pesos[malo])}`
    : `peso de ${malo} inválido: ${s.pesos[malo]} (ppm enteros ≥ 0)`);
  const suma = claves.reduce((a, r) => a + s.pesos[r], 0);
  if (suma !== PPM) return rechazo(s, "PESOS", `los pesos suman ${pct(suma)}; deben sumar 100 %`);
  if (iguales(s.pesos, e.pesos)) return rechazo(s, "PESOS", "la reprogramación no cambia ningún peso");

  const despues: Estado = { ...e, pesos: { ...s.pesos } };
  const marcados = new Set(s.marcar_sobregiro ?? []);
  for (const r of rubros) {
    const comp = e.comprometido[r] ?? 0, t = tope(despues, r);
    if (comp > t && t < tope(e, r) && !marcados.has(r))
      return rechazo(s, "SOBREGIRO", `${r} quedaría con tope ${cop(t)} < comprometido ${cop(comp)} (sobregiro ${cop(comp - t)}); ` +
        `para dejarlo SOBREGIRADO hay que marcarlo explícitamente`);
  }
  const res = e.prm.rubro_reserva;
  if (res in e.pesos && tope(despues, res) < tope(e, res) && firmas(s.usuario, s.aprobaciones) < e.prm.aprobaciones_reserva)
    return rechazo(s, "FIRMAS", `bajar el tope de la reserva ${res} de ${cop(tope(e, res))} a ${cop(tope(despues, res))} exige ` +
      `${e.prm.aprobaciones_reserva} firmas distintas, hay ${firmas(s.usuario, s.aprobaciones)}`);

  const base = ajustar(Object.fromEntries(rubros.map((r) => [r, Math.max(0, (e.pesos_base[r] ?? 0) + s.pesos[r] - e.pesos[r])])));
  despues.pesos_base = base;
  const cambios = rubros.filter((r) => s.pesos[r] !== e.pesos[r])
    .map((r) => `${r} ${pct(e.pesos[r])} → ${pct(s.pesos[r])} (tope ${cop(tope(despues, r))})`).join("; ");
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [
      reprogramacion(s.id, s.usuario, s.pesos, base, `${s.motivo} · ${cambios}`, { aprobaciones: s.aprobaciones ?? [], actor_id: s.actor_id }),
      ...sobregiros(e, despues, s.id, "REPROGRAMACION", [...marcados]),
      ...desbloqueos(e, despues, s.id, "REPROGRAMACION"),
    ],
  };
}

// Liberación (salida 2): devuelve al cupo saldo de una asignación que no se ha facturado. Nunca libera lo facturado:
// causado ≤ comprometido tiene que seguir valiendo por asignación (invariante 2).
function liberar(e: Estado, s: Extract<Solicitud, { tipo: "LIBERACION" }>): Decision {
  const a = e.asignaciones[s.asignacion_id];
  if (!a) return rechazo(s, "ASIGNACION", `la asignación ${s.asignacion_id || "(vacía)"} no existe en la emergencia`, { asignacion_id: s.asignacion_id });
  const extra = { rubro: a.rubro, asignacion_id: s.asignacion_id, proveedor_nit: a.proveedor_nit };
  const liberable = a.monto - a.facturado;
  if (s.monto > liberable)
    return rechazo(s, "LIBERACION", `solo se libera saldo no ejecutado: asignado ${cop(a.monto)}, facturado ${cop(a.facturado)}, ` +
      `liberable ${cop(liberable)}; se pidió ${cop(s.monto)}`, extra);
  const despues: Estado = { ...e, comprometido: { ...e.comprometido, [a.rubro]: (e.comprometido[a.rubro] ?? 0) - s.monto } };
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [
      { id: s.id, tipo: "LIBERACION", monto: s.monto, usuario: s.usuario, actor_id: s.actor_id, ...extra,
        motivo: `${s.motivo} · libera ${cop(s.monto)} de ${s.asignacion_id} (queda ${cop(a.monto - s.monto)} asignado)` },
      ...desbloqueos(e, despues, s.id, "LIBERACION"),
    ],
  };
}

// Aceptar el sobregiro (salida 3): justificación obligatoria y aprobaciones_sobregiro firmas distintas. No mueve cupo:
// el rubro sigue SOBREGIRADO y bloqueado para asignaciones nuevas, pero sale de la cola de reprogramación.
function aceptarSobregiro(e: Estado, s: Extract<Solicitud, { tipo: "ACEPTAR_SOBREGIRO" }>): Decision {
  if (!(s.rubro in e.pesos)) return rechazo(s, "RUBRO", `rubro ${s.rubro} no existe en la emergencia`);
  const sob = sobregiro(e, s.rubro);
  if (sob === 0) return rechazo(s, "SOBREGIRO", `${s.rubro} no está sobregirado: comprometido ${cop(e.comprometido[s.rubro] ?? 0)} ≤ tope ${cop(tope(e, s.rubro))}`);
  if (!pendienteDeResolver(e, s.rubro))
    return rechazo(s, "SOBREGIRO", `el sobregiro de ${cop(sob)} en ${s.rubro} ya fue aceptado (${cop(e.sobregiro_aceptado[s.rubro] ?? 0)})`);
  if (!s.motivo.trim()) return rechazo(s, "JUSTIFICACION", "aceptar un sobregiro exige una justificación escrita");
  const hay = firmas(s.usuario, s.aprobaciones);
  if (hay < e.prm.aprobaciones_sobregiro)
    return rechazo(s, "FIRMAS", `aceptar el sobregiro de ${cop(sob)} en ${s.rubro} exige ${e.prm.aprobaciones_sobregiro} firmas distintas, hay ${hay}`);
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    eventos: [{ id: s.id, tipo: "SOBREGIRO", rubro: s.rubro, monto: sob, usuario: s.usuario, regla: "ACEPTADO", actor_id: s.actor_id,
      aprobaciones: s.aprobaciones ?? [],
      motivo: `Sobregiro de ${cop(sob)} en ${s.rubro} aceptado (comprometido ${cop(e.comprometido[s.rubro] ?? 0)}, tope ${cop(tope(e, s.rubro))}): ${s.motivo}` }],
  };
}

// Aplica los eventos aceptados al estado en memoria (lo usan los tests; el estado real se relee del libro).
export function aplicar(e: Estado, eventos: Evento[]): Estado {
  const n: Estado = { ...e, pesos: { ...e.pesos }, pesos_base: { ...e.pesos_base }, comprometido: { ...e.comprometido },
    sobregiro_aceptado: { ...e.sobregiro_aceptado }, asignaciones: { ...e.asignaciones }, facturas: { ...e.facturas } };
  const asig = (id = "") => (n.asignaciones[id] = { ...n.asignaciones[id] });
  for (const v of eventos) {
    if (v.tipo === "ADICION") n.total += v.monto;
    if (v.tipo === "REDUCCION") n.total -= v.monto;
    if (v.tipo === "REPROGRAMACION" && v.pesos) {
      n.pesos = { ...v.pesos };
      n.pesos_base = v.detalle ? { ...JSON.parse(v.detalle).pesos_base } : { ...v.pesos };
    }
    if (v.tipo === "ASIGNACION") {
      n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) + v.monto;
      n.asignaciones[v.id] = { rubro: v.rubro, proveedor_nit: v.proveedor_nit ?? "", monto: v.monto, facturado: 0, causado: 0, pagado: 0 };
    }
    if (v.tipo === "LIBERACION") {
      n.comprometido[v.rubro] = (n.comprometido[v.rubro] ?? 0) - v.monto;
      asig(v.asignacion_id).monto -= v.monto;
    }
    if (v.tipo === "SOBREGIRO") {
      if (v.regla === "ACEPTADO") n.sobregiro_aceptado[v.rubro] = v.monto;
      else delete n.sobregiro_aceptado[v.rubro];
    }
    if (v.tipo === "FACTURA" && v.factura_id && v.detalle) {
      const c = JSON.parse(v.detalle) as { nit: string; numero: string; cufe: string; sha256: string };
      n.facturas[v.factura_id] = { asignacion_id: v.asignacion_id ?? "", nit: c.nit, numero: c.numero, cufe: c.cufe, sha256: c.sha256,
        total: v.monto, causado: 0, pagado: 0, receptores: [] };
      asig(v.asignacion_id).facturado += v.monto;
    }
    if ((v.tipo === "RECIBIDO" || v.tipo === "PAGO") && v.factura_id) {
      const f = (n.facturas[v.factura_id] = { ...n.facturas[v.factura_id] });
      const a = asig(v.asignacion_id);
      if (v.tipo === "RECIBIDO") { f.causado += v.monto; a.causado += v.monto; f.receptores = [...f.receptores, v.usuario]; }
      else { f.pagado += v.monto; a.pagado += v.monto; }
    }
  }
  return n;
}

// ── Ciclo factura → recibido → pago (PARAMETROS §2 invariantes 2–4, §3 D1–D3, §4 sobreprecio, §6 constancia) ────────

const subtotal = (l: Pick<Linea, "cantidad" | "precio_unitario">) => Math.round(l.cantidad * l.precio_unitario);
const norm = (x: string) => x.trim().toUpperCase().replace(/\s+/g, "");
const veces = (x: number) => `×${x.toLocaleString("es-CO", { maximumFractionDigits: 2 })}`;

// Sobreprecio contra el precio techo del catálogo (PARAMETROS §4, referencia 3: límite de política con responsable y
// vigencia, sin prima ni z; CONTROL_PRECIOS). La mediana local y SECOP siguen alertando por db/queries/08 sin retener
// en la compuerta hasta cumplir las condiciones de evidencia de §13.
export function sobreprecios(e: Estado, lineas: Linea[] = []) {
  return lineas.flatMap((l) => {
    if (!l.techo || l.techo <= 0) return [];
    const ratio = l.precio_unitario / l.techo;
    const nivel = ratio > e.prm.sobreprecio_bloqueo ? "BLOQUEA" : ratio > e.prm.sobreprecio_alerta ? "ALERTA" : null;
    if (!nivel) return [];
    const umbral = nivel === "BLOQUEA" ? e.prm.sobreprecio_bloqueo : e.prm.sobreprecio_alerta;
    const texto = `${l.nombre ?? l.item} a ${cop(l.precio_unitario)}; techo ${cop(l.techo)} (+${Math.round(100 * (ratio - 1))} %)`;
    return [{ l, ratio, nivel, umbral, texto } as const];
  });
}

const alertaFactura = (factura_id: string, regla: string, nivel: Alerta["nivel"], detalle: string, valor = 1, umbral = 0, unidad = "", evidencia?: object): Alerta =>
  ({ regla, nivel, entidad_tipo: "FACTURA", entidad_id: factura_id, valor, umbral, unidad, detalle, evidencia: evidencia && JSON.stringify(evidencia) });

// FACTURA: cuelga de una asignación existente del mismo proveedor (inv. 4), no repite CUFE, NIT+número ni archivo
// (D1–D3, decididos aquí, dentro del turno de la cola: dos cargas simultáneas de la misma factura no pasan las dos) y
// no lleva lo facturado de la asignación por encima de lo asignado (inv. 2). Un sobreprecio no rechaza la factura:
// queda como alerta y retiene el pago.
function facturar(e: Estado, s: Extract<Solicitud, { tipo: "FACTURA" }>): Decision {
  const total = (s.lineas ?? []).reduce((a, l) => a + subtotal(l), 0);
  const a = e.asignaciones[s.asignacion_id];
  const base = { monto: total, asignacion_id: s.asignacion_id, factura_id: s.factura_id, proveedor_nit: s.nit, rubro: a?.rubro ?? "GLOBAL" };
  const mala = (s.lineas ?? []).find((l) => !(l.cantidad > 0) || !Number.isSafeInteger(l.precio_unitario) || l.precio_unitario <= 0 || !l.item);
  if (!s.lineas?.length || mala)
    return rechazo(s, "FACTURA", mala ? `línea ${mala.linea} inválida: cantidad ${mala.cantidad}, precio ${mala.precio_unitario}` : "la factura no trae líneas", base);
  if (!s.numero.trim() || !s.cufe.trim()) return rechazo(s, "FACTURA", "la factura electrónica exige número y CUFE", base);
  if (!a) return rechazo(s, "I4", `la factura ${s.numero} no cuelga de ninguna asignación existente (${s.asignacion_id || "vacía"}): no hay factura sin reserva previa`, base);
  if (norm(s.nit) !== norm(a.proveedor_nit))
    return rechazo(s, "I4", `la factura es del NIT ${s.nit} y la asignación ${s.asignacion_id} es del proveedor ${a.proveedor_nit}`, base);

  const previas = Object.entries(e.facturas);
  const dup = (regla: string, f: [string, Factura] | undefined, que: string) => f && rechazo(s, regla,
    `${que}: la factura ${s.numero} repite ${regla === "D1" ? `el CUFE de la ${f[1].numero}` : regla === "D2" ? `NIT ${f[1].nit} + número ${f[1].numero}` : `el archivo de la ${f[1].numero}`} (${f[0]}), ya aceptada`,
    base, [alertaFactura(s.factura_id, regla, "BLOQUEA", `${que}: ${s.numero} repite ${f[1].numero} (${f[0]})`, 1, 0, "", { original: f[0] })]);
  const d = dup("D1", previas.find(([, f]) => norm(f.cufe) === norm(s.cufe)), "CUFE repetido")
    ?? dup("D2", previas.find(([, f]) => norm(f.nit) === norm(s.nit) && norm(f.numero) === norm(s.numero)), "Número + NIT repetido")
    ?? (s.sha256 ? dup("D3", previas.find(([, f]) => f.sha256 && f.sha256 === s.sha256), "Archivo idéntico") : undefined);
  if (d) return d;

  if (a.facturado + total > a.monto)
    return rechazo(s, "I2", `facturado ${cop(a.facturado)} + esta factura ${cop(total)} = ${cop(a.facturado + total)} > asignado ${cop(a.monto)} en ${s.asignacion_id}`, base);

  const sp = sobreprecios(e, s.lineas);
  const alertas = sp.map((x) => alertaFactura(s.factura_id, "SOBREPRECIO", x.nivel, x.texto, Number(x.ratio.toFixed(4)), x.umbral, "x techo",
    { linea: x.l.linea, item: x.l.item, precio: x.l.precio_unitario, techo: x.l.techo, fuente: x.l.techo_fuente }));
  const aviso = sp.length ? ` · ${sp.map((x) => `${x.nivel === "BLOQUEA" ? "pago retenido" : "alerta"}: ${x.texto}`).join("; ")}` : "";
  return {
    aceptado: true, regla: "", motivo: s.motivo, alertas,
    eventos: [{ id: s.id, tipo: "FACTURA", usuario: s.usuario, actor_id: s.actor_id, ...base,
      motivo: `Factura ${s.numero} de ${s.nit} por ${cop(total)} contra ${s.asignacion_id} (facturado ${cop(a.facturado + total)} de ${cop(a.monto)})${aviso}`,
      detalle: JSON.stringify({ nit: s.nit, numero: s.numero, cufe: s.cufe, sha256: s.sha256 ?? "" }) }],
  };
}

// RECIBIDO: constancia mínima de §6 (quién = usuario de la sesión, cuándo = la compuerta, dónde, cantidades por línea y
// foto o firma). Causa solo lo recibido (nunca más de lo facturado) y alerta la diferencia. Una constancia por factura.
function recibir(e: Estado, s: Extract<Solicitud, { tipo: "RECIBIDO" }>): Decision {
  const f = e.facturas[s.factura_id];
  if (!f) return rechazo(s, "FACTURA", `no hay una factura aceptada ${s.factura_id || "(vacía)"}: sin factura no hay recibido`);
  const a = e.asignaciones[f.asignacion_id];
  const base = { rubro: a?.rubro ?? "GLOBAL", asignacion_id: f.asignacion_id, factura_id: s.factura_id, proveedor_nit: f.nit };
  if (f.receptores.length) return rechazo(s, "RECIBIDO", `la factura ${f.numero} ya tiene constancia de recibido (de ${f.receptores.join(", ")})`, base);
  const lineas = s.lineas ?? [];
  const faltan = [
    !s.lugar?.trim() && "dónde",
    !s.evidencia?.trim() && "foto o firma",
    ...lineas.filter((l) => !Number.isFinite(s.cantidades?.[l.linea]) || s.cantidades[l.linea] < 0).map((l) => `cantidad recibida de la línea ${l.linea}`),
  ].filter(Boolean);
  if (!lineas.length || faltan.length)
    return rechazo(s, "CONSTANCIA", `constancia incompleta (PARAMETROS §6): falta ${faltan.join(", ") || "líneas de la factura"}`, base);

  const por = lineas.map((l) => {
    const recibida = s.cantidades[l.linea];
    return { l, recibida, causa: subtotal({ cantidad: Math.min(recibida, l.cantidad), precio_unitario: l.precio_unitario }) };
  });
  const causado = por.reduce((x, p) => x + p.causa, 0);
  if (causado <= 0) return rechazo(s, "CONSTANCIA", `no se recibió nada de la factura ${f.numero}: no hay causado`, base);
  if (a && a.causado + causado > a.monto)
    return rechazo(s, "I2", `causado ${cop(a.causado)} + ${cop(causado)} > asignado ${cop(a.monto)} en ${f.asignacion_id}`, base);

  const faltantes = por.filter((p) => p.recibida < p.l.cantidad * (1 - e.prm.tolerancia_cantidad));
  const alertas = faltantes.map((p) => alertaFactura(s.factura_id, "CANTIDAD", "ALERTA",
    `${p.l.nombre ?? p.l.item}: facturadas ${p.l.cantidad}, recibidas ${p.recibida}; se causa ${cop(p.causa)} de ${cop(subtotal(p.l))}`,
    p.recibida / p.l.cantidad, 1 - e.prm.tolerancia_cantidad, "ratio"));
  return {
    aceptado: true, regla: "", motivo: s.motivo, alertas,
    eventos: [{ id: s.id, tipo: "RECIBIDO", monto: causado, usuario: s.usuario, actor_id: s.actor_id, municipio_dane: s.municipio_dane, ...base,
      motivo: `Recibido de ${f.numero} en ${s.lugar}: causa ${cop(causado)} de ${cop(f.total)}` +
        (faltantes.length ? ` · faltan ${faltantes.map((p) => `${p.l.cantidad - p.recibida} ${p.l.nombre ?? p.l.item}`).join(", ")}` : ""),
      detalle: JSON.stringify({ lugar: s.lugar, evidencia: s.evidencia, cantidades: s.cantidades }) }],
  };
}

// PAGO: exige recibido (inv. 3), que quien registró el recibido no pague (separación de funciones, R1), que ninguna
// línea supere el techo × sobreprecio_bloqueo y que la factura no tenga alertas BLOQUEA abiertas (I6). Sobre
// sobreprecio_alerta paga, pero deja la alerta.
function pagar(e: Estado, s: Extract<Solicitud, { tipo: "PAGO" }>): Decision {
  const f = e.facturas[s.factura_id];
  if (!f) return rechazo(s, "FACTURA", `no hay una factura aceptada ${s.factura_id || "(vacía)"}: no se paga lo que no se facturó`);
  const a = e.asignaciones[f.asignacion_id];
  const base = { rubro: a?.rubro ?? "GLOBAL", asignacion_id: f.asignacion_id, factura_id: s.factura_id, proveedor_nit: f.nit };
  if (f.causado === 0)
    return rechazo(s, "I3", `la factura ${f.numero} no tiene constancia de recibido (PENDIENTE_SOPORTE): no hay pago sin factura con recibido`, base);
  for (const receptor of f.receptores) {
    const r1 = conflictoFunciones({ tipo: "PAGO", factura_id: f.numero, receptor, pagador: s.usuario });
    if (r1) return rechazo(s, "R1", r1, base);
  }
  const sp = sobreprecios(e, s.lineas);
  const retiene = sp.filter((x) => x.nivel === "BLOQUEA");
  if (retiene.length)
    return rechazo(s, "SOBREPRECIO", `${retiene.map((x) => x.texto).join("; ")} > límite ${veces(e.prm.sobreprecio_bloqueo)}: pago retenido hasta resolución autorizada`, base);
  const bloqueo = (s.bloqueos ?? [])[0];
  if (bloqueo) return rechazo(s, bloqueo.regla, `alerta ${bloqueo.regla} abierta sobre la factura ${f.numero}: ${bloqueo.detalle}`, base);
  const saldo = f.causado - f.pagado;
  if (s.monto > saldo)
    return rechazo(s, "I3", `pago ${cop(s.monto)} > causado sin pagar ${cop(saldo)} (causado ${cop(f.causado)}, pagado ${cop(f.pagado)})`, base);

  const avisos = sp.filter((x) => x.nivel === "ALERTA");
  return {
    aceptado: true, regla: "", motivo: s.motivo,
    alertas: avisos.map((x) => alertaFactura(s.factura_id, "SOBREPRECIO", "ALERTA", x.texto, Number(x.ratio.toFixed(4)), x.umbral, "x techo")),
    eventos: [{ id: s.id, tipo: "PAGO", monto: s.monto, usuario: s.usuario, actor_id: s.actor_id, ...base,
      motivo: `Giro de ${cop(s.monto)} por ${f.numero} (pagado ${cop(f.pagado + s.monto)} de ${cop(f.causado)} causado)` +
        (avisos.length ? ` · alerta: ${avisos.map((x) => x.texto).join("; ")}` : "") }],
  };
}
