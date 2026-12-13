"use server";
import { refresh } from "next/cache";
import { leerEstado, registrar, type Pedido } from "@/lib/libro.ts";
import { cliente } from "@/lib/ch.ts";
import { PPM } from "@/lib/compuerta.ts";
import { exigir, Rechazo, type Rol, type Usuario } from "@/lib/sesion.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { reenvioDe, segundaFirma } from "@/lib/firma.ts";

// pideFirma: la compuerta exige una firma más; la UI abre el modal de segunda firma y reenvía con aprobador + PIN.
// rechazo_id: el RECHAZO por falta de firma que ya quedó en el libro; el modal lo reenvía como `reenvio_de`.
export type Resultado = { aceptado: boolean; regla: string; motivo: string; pideFirma?: boolean; rechazo_id?: string } | null;

const entero = (v: FormDataEntryValue | null) => Number(String(v ?? "").replace(/\D/g, ""));
const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
const salida = (d: { aceptado: boolean; regla: string; motivo: string }): Resultado => ({ aceptado: d.aceptado, regla: d.regla, motivo: d.motivo });

// Permiso en CADA acción que escribe. El usuario del evento sale de la sesión, nunca del formulario.
// Si falta el rol, exigir() deja alerta R1 + RECHAZO R1 en el libro; acá solo se muestra el motivo.
async function operador(rol: Rol, e: string, accion: string, pedido: (usuario: string) => Pedido): Promise<Usuario | Resultado> {
  try {
    return await exigir(rol, e, accion, pedido);
  } catch (err) {
    if (!(err instanceof Rechazo)) throw err;
    refresh();
    return { aceptado: false, regla: err.regla, motivo: err.motivo };
  }
}
const esUsuario = (x: Usuario | Resultado): x is Usuario => !!x && "roles" in x;

export async function asignar(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const aprobador = texto(f.get("aprobador"));
  const pedido = (usuario: string, aprobaciones: string[] = aprobador ? [aprobador] : []): Pedido => ({
    emergencia_id: e, tipo: "ASIGNACION", id, rubro: texto(f.get("rubro")), monto: entero(f.get("monto")),
    proveedor_nit: texto(f.get("nit")), usuario, aprobaciones, motivo: texto(f.get("motivo")) || "Asignación desde la app", reenvio_de: reenvioDe(f),
  });
  const u = await operador(ACCION_ROL.asignar, e, "asignar", pedido);
  if (!esUsuario(u)) return u;

  const firma = await segundaFirma(f, e, u, pedido(u.id), "la asignación");
  if (firma) return firma;

  const d = await registrar(pedido(u.id));
  refresh();
  return salida(d);
}

const conEventos = (d: { aceptado: boolean; regla: string; motivo: string; eventos: { tipo: string; motivo: string }[] }): Resultado =>
  ({ aceptado: d.aceptado, regla: d.regla, motivo: [d.motivo, ...d.eventos.filter((v) => v.tipo !== "RECHAZO").slice(1).map((v) => v.motivo)].join(" · ") });

// ── Salidas del sobregiro (SPEC §2, PARAMETROS §2) ──────────────────────────────────────────────────────

// Salida 1: mover peso (COP) de un rubro a otro = REPROGRAMACION con los pesos completos. Los pesos se arman con los
// vigentes al momento de leer y viajan como `pesos_previos`: si otro movimiento los cambia antes del turno en la
// cola, la compuerta rechaza en vez de pisar el recorte.
export async function moverPeso(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const de = texto(f.get("de")), a = texto(f.get("a"));
  const monto = entero(f.get("monto"));
  const estado = await leerEstado(cliente(), e);
  const delta = estado.total > 0 ? Math.ceil((monto * PPM) / estado.total) : 0;
  const id = crypto.randomUUID();
  const pedido = (usuario: string, aprobaciones: string[] = texto(f.get("aprobador")) ? [texto(f.get("aprobador"))] : []): Pedido => ({
    emergencia_id: e, tipo: "REPROGRAMACION", id, usuario, aprobaciones,
    pesos: de === a ? { ...estado.pesos } : { ...estado.pesos, [de]: (estado.pesos[de] ?? 0) - delta, [a]: (estado.pesos[a] ?? 0) + delta },
    pesos_previos: estado.pesos, marcar_sobregiro: f.get("marcar") === "si" ? [de] : [], reenvio_de: reenvioDe(f),
    motivo: texto(f.get("motivo")) || `Mover ${"$" + monto.toLocaleString("es-CO")} de cupo de ${de} a ${a}`,
  });
  const u = await operador(ACCION_ROL.reprogramar, e, "reprogramar pesos", pedido);
  if (!esUsuario(u)) return u;
  const firma = await segundaFirma(f, e, u, pedido(u.id), "la reprogramación");
  if (firma) return firma;
  const d = await registrar(pedido(u.id));
  refresh();
  return conEventos(d);
}

// Salida 2: liberar saldo no facturado de una asignación.
export async function liberar(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "LIBERACION", id, usuario, asignacion_id: texto(f.get("asignacion")), monto: entero(f.get("monto")),
    motivo: texto(f.get("motivo")) || "Liberación de saldo no ejecutado",
  });
  const u = await operador(ACCION_ROL.resolver_sobregiro, e, "liberar saldo", pedido);
  if (!esUsuario(u)) return u;
  const d = await registrar(pedido(u.id));
  refresh();
  return conEventos(d);
}

// Salida 3: aceptar el sobregiro con justificación y segunda firma (aprobaciones_sobregiro).
export async function aceptarSobregiro(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const id = crypto.randomUUID();
  const aprobador = texto(f.get("aprobador"));
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo: "ACEPTAR_SOBREGIRO", id, usuario, rubro: texto(f.get("rubro")), aprobaciones: aprobador ? [aprobador] : [],
    motivo: texto(f.get("motivo")), reenvio_de: reenvioDe(f),
  });
  const u = await operador(ACCION_ROL.resolver_sobregiro, e, "aceptar sobregiro", pedido);
  if (!esUsuario(u)) return u;
  const firma = await segundaFirma(f, e, u, pedido(u.id), "la aceptación del sobregiro");
  if (firma) return firma;
  const d = await registrar(pedido(u.id));
  refresh();
  return salida(d);
}

export async function presupuesto(_: Resultado, f: FormData): Promise<Resultado> {
  const e = texto(f.get("e"));
  const tipo = f.get("tipo") === "REDUCCION" ? "REDUCCION" : "ADICION";
  const id = crypto.randomUUID();
  const aprobador = texto(f.get("aprobador"));
  const pedido = (usuario: string): Pedido => ({
    emergencia_id: e, tipo, id, monto: entero(f.get("monto")), usuario, actor_id: texto(f.get("actor")), aprobaciones: aprobador ? [aprobador] : [],
    motivo: texto(f.get("motivo")) || (tipo === "ADICION" ? "Adición" : "Recorte"), reenvio_de: reenvioDe(f),
  });
  const u = await operador(tipo === "ADICION" ? ACCION_ROL.adicion : ACCION_ROL.reduccion, e, tipo === "ADICION" ? "adición" : "reducción", pedido);
  if (!esUsuario(u)) return u;
  // Adición sobre adicion_monto_segunda_firma: la compuerta exige otra firma (PARAMETROS §8).
  const firma = await segundaFirma(f, e, u, pedido(u.id), tipo === "ADICION" ? "la adición" : "la reducción");
  if (firma) return firma;
  const d = await registrar(pedido(u.id));
  refresh();
  const extra = d.eventos.filter((v) => v.tipo === "REPROGRAMACION" || v.tipo === "SOBREGIRO" || v.tipo === "DESBLOQUEO").map((v) => v.motivo);
  return { aceptado: d.aceptado, regla: d.regla, motivo: [d.motivo, ...extra].join(" · ") };
}
