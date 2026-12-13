"use server";
// Rubros, % y presupuesto (PARAMETROS §25). Definir o crear rubros es una REPROGRAMACION (con rubros_nuevos) y el
// presupuesto general una ADICION: las dos pasan por la compuerta. Como todo cambio de presupuesto: COORDINADOR,
// motivo y la firma con PIN de un APROBADOR de otra entidad. Ningún rubro puede quedar por debajo de lo comprometido.
import { leerEstado, registrar, registrarRechazo, type Pedido } from "@/lib/libro.ts";
import { cliente, q } from "@/lib/ch.ts";
import { ACCION_ROL, conflictoFunciones, tieneRol } from "@/lib/permisos.ts";
import { alertaR1, autenticar, type Usuario } from "@/lib/sesion.ts";
import { impacto, motivoComprometido } from "@/lib/presupuesto.ts";
import { aCH, entero, entidadDe, esUsuario, insertar, operador, texto, volver } from "@/lib/paneles.ts";
import { leerFilas, pesosDe, type FilaRubro } from "@/lib/rubros.ts";

const RUTA = "/tenant/rubros";

// Firma de otra entidad, verificada con PIN. Devuelve el aprobador o el motivo del rechazo (que queda como R1).
async function firmaOtraEntidad(f: FormData, e: string, u: Usuario, que: string): Promise<string | { motivo: string }> {
  const aprobador = texto(f.get("aprobador"));
  if (!aprobador) return { motivo: `${que} exige la firma de un APROBADOR de otra entidad` };
  const r1 = async (motivo: string) => {
    await alertaR1({ emergencia_id: e, usuario: aprobador, rol: ACCION_ROL.segunda_firma, accion: "segunda firma", detalle: `${que} de ${u.id}: ${motivo}`, extra: { solicitante: u.id } });
    return { motivo };
  };
  const propia = conflictoFunciones({ tipo: "FIRMA", solicitante: u.id, aprobadores: [aprobador] });
  if (propia) return r1(propia);
  const a = await autenticar(aprobador, texto(f.get("pin_aprobador")));
  if (!a) return r1(`PIN incorrecto para ${aprobador}`);
  if (!tieneRol(a.roles, ACCION_ROL.segunda_firma, e)) return r1(`${a.id} no tiene rol ${ACCION_ROL.segunda_firma} en ${e}`);
  const [es, ea] = await Promise.all([entidadDe(u.id), entidadDe(aprobador)]);
  const otra = conflictoFunciones({ tipo: "ENTIDAD", solicitante: u.id, aprobador, entidad_solicitante: es.entidad, entidad_aprobador: ea.entidad });
  return otra ? r1(otra) : aprobador;
}

const filaRubro = (e: string, f: FilaRubro, orden: number, version: number) =>
  ({ emergencia_id: e, codigo: f.codigo, nombre: f.nombre, subrubros: f.subrubros, asignable: 1, orden, version, ts: aCH() });

export async function definirRubros(f: FormData) {
  const e = texto(f.get("e"));
  const u = await operador(ACCION_ROL.reprogramar, e, "definir rubros y porcentajes");
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  const filas = leerFilas(texto(f.get("rubros")));
  if ("error" in filas) volver(RUTA, e, { ok: false, regla: "RUBROS", motivo: filas.error });
  const motivo = texto(f.get("motivo"));
  if (motivo.length < 15) volver(RUTA, e, { ok: false, regla: "JUSTIFICACION", motivo: "el motivo debe tener al menos 15 caracteres" });

  const estado = await leerEstado(cliente(), e);
  const quitados = Object.keys(estado.pesos).filter((r) => !filas.some((x) => x.codigo === r));
  if (quitados.length) volver(RUTA, e, { ok: false, regla: "RUBROS", motivo: `${quitados.join(", ")} no se puede quitar: el libro es append-only; dejalo en 0 %` });
  const pesos = pesosDe(filas);
  const nuevos = filas.map((x) => x.codigo).filter((r) => !(r in estado.pesos));
  const cambianPesos = nuevos.length > 0 || Object.keys(pesos).some((r) => pesos[r] !== estado.pesos[r]);

  const previos = await q<{ codigo: string; nombre: string; subrubros: string; orden: number; version: number }>(
    `SELECT codigo, nombre, subrubros, orden, version FROM rubros FINAL WHERE emergencia_id = {e:String}`, { e });
  const fichas = filas.flatMap((x, i) => {
    const p = previos.find((r) => r.codigo === x.codigo);
    return p && p.nombre === x.nombre && p.subrubros === x.subrubros && Number(p.orden) === i + 1 ? [] : [filaRubro(e, x, i + 1, Number(p?.version ?? 0) + 1)];
  });
  if (!cambianPesos && !fichas.length) volver(RUTA, e, { ok: false, regla: "RUBROS", motivo: "no cambiaste nada" });

  let resumen = "";
  if (cambianPesos) {
    const aprobador = await firmaOtraEntidad(f, e, u, "cambiar los % de los rubros");
    const pedido = { id: crypto.randomUUID(), emergencia_id: e, tipo: "REPROGRAMACION", pesos, pesos_previos: estado.pesos, rubros_nuevos: nuevos,
      marcar_sobregiro: [], usuario: u.id, motivo, aprobaciones: typeof aprobador === "string" ? [aprobador] : [] } as Pedido;
    if (typeof aprobador !== "string") {
      await registrarRechazo(pedido, "R1", aprobador.motivo);
      volver(RUTA, e, { ok: false, regla: "FIRMAS", motivo: aprobador.motivo });
    }
    const i = impacto({ ...estado, aprobadores: [...estado.aprobadores, aprobador] }, pedido);
    if (i.decision.aceptado && i.bajo_comprometido.length) {
      const m = motivoComprometido(i);
      await registrarRechazo(pedido, "COMPROMETIDO", m);
      volver(RUTA, e, { ok: false, regla: "COMPROMETIDO", motivo: m });
    }
    if (fichas.some((x) => nuevos.includes(x.codigo))) await insertar("rubros", fichas.filter((x) => nuevos.includes(x.codigo)));
    const d = await registrar(pedido);
    if (!d.aceptado) volver(RUTA, e, { ok: false, regla: d.regla, motivo: d.motivo });
    resumen = d.eventos.map((x) => x.motivo).join(" · ") + ` · firmas: ${u.id} + ${aprobador}`;
  }
  const resto = fichas.filter((x) => !nuevos.includes(x.codigo));
  if (resto.length) await insertar("rubros", resto);
  volver(RUTA, e, { ok: true, motivo: resumen || `Rubros actualizados (nombres, subrubros u orden): ${resto.map((x) => x.codigo).join(", ")}` });
}

export async function crearEmergencia(f: FormData) {
  const u = await operador(ACCION_ROL.adicion, "*", "crear una emergencia con presupuesto");
  if (!esUsuario(u)) volver(RUTA, "", { ok: false, regla: "R1", motivo: u.motivo });
  const nombre = texto(f.get("nombre")), monto = entero(f.get("monto")), financiador = texto(f.get("financiador"));
  const soporte = texto(f.get("soporte")), soporteTipo = texto(f.get("soporte_tipo")) || "CDP", nit = texto(f.get("nit")).replace(/\D/g, "");
  const tipoActor = ["PUBLICO", "COOPERANTE", "ONG", "PRIVADO"].includes(texto(f.get("tipo_actor"))) ? texto(f.get("tipo_actor")) : "PUBLICO";
  const filas = leerFilas(texto(f.get("rubros")));
  const falla = (motivo: string, regla = "EMERGENCIA"): never => volver(RUTA, "", { ok: false, regla, motivo });
  if (nombre.length < 8) falla("el nombre de la emergencia debe tener al menos 8 caracteres");
  if (!Number.isSafeInteger(monto) || monto <= 0) falla("el presupuesto general debe ser un monto en COP mayor que 0");
  if (!financiador || !soporte) falla("indicá el financiador y el soporte del compromiso (CDP, convenio o acto)");
  if ("error" in filas) falla(filas.error, "RUBROS");
  const filasOk = filas as FilaRubro[];

  const d0 = new Date(), pad = (n: number) => String(n).padStart(2, "0");
  const e = `emg-${d0.getFullYear()}${pad(d0.getMonth() + 1)}${pad(d0.getDate())}-${pad(d0.getHours())}${pad(d0.getMinutes())}${pad(d0.getSeconds())}`;
  const aprobador = await firmaOtraEntidad(f, e, u, "crear la emergencia y su presupuesto");
  if (typeof aprobador !== "string") falla(aprobador.motivo, "FIRMAS");

  const ahora = Date.now(), ts = (ms: number) => aCH(new Date(ms));
  await insertar("emergencias", [{ id: e, nombre, declaratoria_ts: ts(ahora - 1000), version: 1 }]);
  await insertar("rubros", filasOk.map((x, i) => filaRubro(e, x, i + 1, 1)));
  const [v] = await q<{ v: number }>(`SELECT max(version) AS v FROM parametros WHERE clave = 'rubro_reserva'`);
  await insertar("parametros", [{ emergencia_id: e, clave: "rubro_reserva", valor_num: 0, valor_txt: "", unidad: "", version: Number(v?.v ?? 1) + 1,
    vigente_desde: ts(ahora - 2000), usuario: u.id, motivo: "Emergencia con rubros definidos por la entidad validadora, sin rubro de reserva (PARAMETROS §25)", fuente: "PARAMETROS.md §25" }]);
  const actor = `act-${crypto.randomUUID().slice(0, 8)}`;
  await insertar("actores", [{ id: actor, emergencia_id: e, nombre: financiador, tipo: tipoActor, nit, rol: "financiador", compromiso_monto: monto,
    soporte_url: soporte, soporte_tipo: soporteTipo, estado: "VERIFICADO", version: 1 }]);

  const pesos = pesosDe(filasOk);
  const rep = await registrar({ id: crypto.randomUUID(), emergencia_id: e, tipo: "REPROGRAMACION", pesos, rubros_nuevos: Object.keys(pesos), marcar_sobregiro: [],
    usuario: u.id, motivo: `Distribución inicial de rubros · ${texto(f.get("motivo")) || nombre}`, aprobaciones: [aprobador] } as Pedido);
  if (!rep.aceptado) volver(RUTA, e, { ok: false, regla: rep.regla, motivo: `emergencia creada, pero la distribución fue rechazada: ${rep.motivo}` });
  const ad = await registrar({ id: crypto.randomUUID(), emergencia_id: e, tipo: "ADICION", monto, actor_id: actor, usuario: u.id,
    motivo: `Presupuesto general · ${soporteTipo} ${soporte}`, aprobaciones: [aprobador] } as Pedido);
  volver(RUTA, e, { ok: ad.aceptado, regla: ad.regla || undefined,
    motivo: ad.aceptado ? `Emergencia ${e} creada con ${filasOk.length} rubros y presupuesto general registrado por la compuerta · firmas: ${u.id} + ${aprobador}`
      : `emergencia creada con rubros, pero la adición fue rechazada: ${ad.motivo}` });
}
