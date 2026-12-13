"use server";
// Cambio de presupuesto (ADR 0029, PARAMETROS §17 y §25): COORDINADOR + segunda firma de un APROBADOR de OTRA entidad,
// motivo y evidencia obligatorios, y ningún rubro por debajo de lo comprometido. La decisión final es de la compuerta.
import { registrar, leerEstado, registrarRechazo, type Pedido } from "@/lib/libro.ts";
import { cliente } from "@/lib/ch.ts";
import { segundaFirma } from "@/lib/firma.ts";
import { ACCION_ROL, conflictoFunciones } from "@/lib/permisos.ts";
import { alertaR1 } from "@/lib/sesion.ts";
import { impacto, motivoComprometido, pedidoDe, type Cambio } from "@/lib/presupuesto.ts";
import { entidadDe, entero, esUsuario, operador, prm, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/tenant/presupuesto";

export async function cambioDe(f: FormData | URLSearchParams): Promise<Cambio> {
  const g = (k: string) => f.get(k) as string | null;
  const tipo = texto(g("tipo"));
  if (tipo === "TRASLADO") return { tipo, monto: entero(g("monto")), de: texto(g("de")), a: texto(g("a")) };
  if (tipo === "PORCENTAJE") return { tipo, rubro: texto(g("rubro")), pct: Number(texto(g("pct")).replace(",", ".")), contrapartida: texto(g("contrapartida")) };
  return { tipo: tipo === "REDUCCION" ? "REDUCCION" : "ADICION", monto: entero(g("monto")), actor_id: texto(g("actor")) };
}

export async function registrarCambio(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.cambio_presupuesto, e, "cambio de presupuesto");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const motivo = texto(f.get("motivo"));
  const arch = await sha256Archivo(f.get("evidencia_archivo"));
  const evidencia = [texto(f.get("evidencia")), arch.sha256 ? `${arch.nombre} sha256:${arch.sha256}` : ""].filter(Boolean).join(" · ");
  if (!motivo || !evidencia) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: "todo cambio de presupuesto exige motivo y evidencia" });
  const aprobador = texto(f.get("aprobador"));
  const estado = await leerEstado(cliente(), e);
  const s = pedidoDe(estado, await cambioDe(f), { id: crypto.randomUUID(), usuario: u.id, motivo: `${motivo} · evidencia: ${evidencia}`, aprobaciones: aprobador ? [aprobador] : [] });
  if ("error" in s) volver(RUTA, e, { ok: false, regla: "PEDIDO", motivo: s.error });
  const pedido = { ...s, emergencia_id: e } as Pedido;

  // Doble aprobación de OTRA entidad: siempre, aunque la compuerta no la pidiera.
  const { aprobaciones_cambio_presupuesto: n } = await prm(e, ["aprobaciones_cambio_presupuesto"] as const);
  if (!aprobador) volver(RUTA, e, { ok: false, regla: "FIRMAS", motivo: `un cambio de presupuesto exige ${n} firmas: la tuya y la de un APROBADOR de otra entidad` });
  if (n > 2) volver(RUTA, e, { ok: false, regla: "FIRMAS", motivo: `aprobaciones_cambio_presupuesto = ${n}: esta pantalla solo recoge una segunda firma` });
  const firma = await segundaFirma(f, e, u, pedido, "el cambio de presupuesto");
  if (firma) volver(RUTA, e, { ok: firma.aceptado, regla: firma.regla, motivo: firma.motivo });
  const [es, ea] = await Promise.all([entidadDe(u.id), entidadDe(aprobador)]);
  const conflicto = conflictoFunciones({ tipo: "ENTIDAD", solicitante: u.id, aprobador, entidad_solicitante: es.entidad, entidad_aprobador: ea.entidad });
  if (conflicto) {
    await alertaR1({ emergencia_id: e, usuario: aprobador, accion: "segunda firma de otra entidad", detalle: conflicto, extra: { solicitante: u.id } });
    await registrarRechazo(pedido, "R1", conflicto);
    volver(RUTA, e, { ok: false, regla: "R1", motivo: conflicto });
  }
  // Ningún rubro puede quedar por debajo de lo ya comprometido (spec v2): se decide con la vista previa antes de la cola.
  const i = impacto(estado, pedido);
  if (i.decision.aceptado && i.bajo_comprometido.length) {
    const m = motivoComprometido(i);
    await registrarRechazo(pedido, "COMPROMETIDO", m);
    volver(RUTA, e, { ok: false, regla: "COMPROMETIDO", motivo: m });
  }
  const d = await registrar(pedido);
  volver(RUTA, e, { ok: d.aceptado, regla: d.regla || undefined,
    motivo: d.aceptado ? `${d.eventos.map((x) => x.motivo).join(" · ")} · firmas: ${u.id} (${es.entidad}) + ${aprobador} (${ea.entidad})` : d.motivo });
}
