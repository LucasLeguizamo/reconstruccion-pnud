"use server";
// Donaciones (ADR 0009, PARAMETROS §8 y §20): anunciada → recibida → conciliada. Cada paso es una versión nueva. Solo
// conciliar suma al total, y lo hace con una ADICION por la compuerta: el actor pasa a VERIFICADO con su compromiso
// y la compuerta decide (segunda firma sobre adicion_monto_segunda_firma). Si la compuerta rechaza, el actor vuelve a
// ANUNCIADO con otra versión (append-only).
import { q } from "@/lib/ch.ts";
import { registrar, type Pedido } from "@/lib/libro.ts";
import { segundaFirma } from "@/lib/firma.ts";
import { ACCION_ROL } from "@/lib/permisos.ts";
import { decidirAntecedentes, type DecisionAntecedentes } from "@/lib/antecedentes.ts";
import { antecedentesDe } from "@/lib/croma/externos.ts";
import { montoCop, transicionDonacion, validarAnuncio, type Donacion } from "@/lib/donaciones.ts";
import { aCH, entero, esUsuario, insertar, nuevaVersion, operador, sha256Archivo, texto, volver } from "@/lib/paneles.ts";

const RUTA = "/tenant/donaciones";

async function quien(e: string, accion: string) {
  const u = await operador(ACCION_ROL.registrar_donacion, e, accion);
  if (!esUsuario(u)) volver(RUTA, e, { ok: false, regla: "R1", motivo: u.motivo });
  return u;
}

async function donacion(id: string): Promise<Donacion & { emergencia_id: string; antecedentes: string; monto_cop: string }> {
  const [d] = await q<Donacion & { emergencia_id: string; antecedentes: string; monto_cop: string }>(
    `SELECT *, toString(estado) AS estado FROM donaciones_vigentes WHERE id = {id:String}`, { id });
  if (!d) throw new Error(`donación ${id} no existe`);
  return { ...d, monto: Number(d.monto), tasa_cop: Number(d.tasa_cop) };
}

export async function anunciar(f: FormData) {
  const e = texto(f.get("e"));
  const u = await quien(e, "anunciar donación");
  const d = { donante: texto(f.get("donante")), monto: entero(f.get("monto")), moneda: texto(f.get("moneda")).toUpperCase() || "COP",
    tasa_cop: Number(texto(f.get("tasa")).replace(",", ".")) || 0 };
  const err = validarAnuncio(d);
  if (err.length) volver(RUTA, e, { ok: false, regla: "DONACION", motivo: err.join("; ") });
  const id = `${e}:don-${crypto.randomUUID().slice(0, 8)}`, actor_id = `${id}:actor`;
  const cop = montoCop(d.monto, d.moneda, d.moneda === "COP" ? 1 : d.tasa_cop);
  await insertar("actores", [{ id: actor_id, emergencia_id: e, nombre: d.donante, tipo: texto(f.get("tipo")) || "PRIVADO", nit: texto(f.get("nit")), rol: "donante",
    compromiso_monto: cop, estado: "ANUNCIADO", version: 1 }]);
  await insertar("donaciones", [{ id, emergencia_id: e, version: 1, estado: "ANUNCIADA", actor_id, donante: d.donante, donante_nit: texto(f.get("nit")),
    monto: d.monto, moneda: d.moneda, tasa_cop: d.moneda === "COP" ? 1 : d.tasa_cop, monto_cop: cop, destino_rubro: texto(f.get("destino")), usuario: u.id,
    motivo: texto(f.get("motivo")) || "Anuncio de donación" }]);
  volver(RUTA, e, { ok: true, motivo: `Donación de ${d.donante} anunciada por $${cop.toLocaleString("es-CO")} COP: todavía no suma al total` });
}

export async function recibir(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("donacion"));
  const u = await quien(e, "marcar donación recibida");
  const ev = await sha256Archivo(f.get("evidencia"));
  const d = await donacion(id);
  const t = transicionDonacion(d, "RECIBIDA", { evidencia_sha256: ev.sha256 });
  if (!t.ok) volver(RUTA, e, { ok: false, regla: t.regla, motivo: t.motivo });
  await nuevaVersion("donaciones", "donaciones_vigentes", id, { estado: "RECIBIDA", evidencia_nombre: ev.nombre, evidencia_sha256: ev.sha256, usuario: u.id,
    motivo: `Recibida con soporte ${ev.nombre}` });
  volver(RUTA, e, { ok: true, motivo: `Donación ${id} recibida (soporte ${ev.nombre}, sha256 ${ev.sha256.slice(0, 12)}…). Falta validar al donante y conciliar.` });
}

export async function validarDonante(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("donacion"));
  const u = await quien(e, "validar donante");
  const d = await donacion(id);
  const r = decidirAntecedentes(await antecedentesDe(e, d.donante_nit, d.donante));
  await nuevaVersion("donaciones", "donaciones_vigentes", id, { antecedentes: JSON.stringify(r), usuario: u.id, motivo: `Antecedentes del donante: ${r.estado}` });
  const sim = [...r.bloquea, ...r.alertas].some((h) => h.simulada) ? " (fuentes SIMULADAS)" : "";
  volver(RUTA, e, { ok: r.estado !== "BLOQUEA", regla: r.estado === "BLOQUEA" ? "DONANTE" : undefined,
    motivo: r.estado === "BLOQUEA" ? `${d.donante}: ${r.bloquea.map((b) => b.texto).join("; ")}${sim}: no se puede conciliar`
      : `${d.donante}: sin bloqueos${r.faltan.length ? ` · sin consultar: ${r.faltan.join(", ")}` : ""}${sim}` });
}

export async function conciliar(f: FormData) {
  const e = texto(f.get("e")), id = texto(f.get("donacion"));
  const u = await quien(e, "conciliar donación");
  const d = await donacion(id);
  const antecedentes = d.antecedentes ? (JSON.parse(d.antecedentes) as DecisionAntecedentes) : undefined;
  const t = transicionDonacion(d, "CONCILIADA", { antecedentes });
  if (!t.ok) volver(RUTA, e, { ok: false, regla: t.regla, motivo: t.motivo });
  const aprobador = texto(f.get("aprobador"));
  const pedido = { emergencia_id: e, tipo: "ADICION", id: `${id}:adicion`, monto: Number(d.monto_cop), actor_id: d.actor_id, usuario: u.id,
    aprobaciones: aprobador ? [aprobador] : [], motivo: `Donación conciliada de ${d.donante} (destino ${d.destino_rubro || "sin destino"}; soporte sha256 ${d.evidencia_sha256.slice(0, 12)}…)` } as Pedido;
  const [actor] = await q<Record<string, unknown>>(`SELECT * FROM actores FINAL WHERE emergencia_id = {e:String} AND id = {a:String}`, { e, a: d.actor_id });
  // La compuerta solo suma un actor VERIFICADO: primero la versión verificada, después la adición.
  await insertar("actores", [{ ...actor, estado: "VERIFICADO", soporte_url: d.evidencia_nombre, soporte_tipo: "SOPORTE_BANCARIO", version: Date.now(), ts: aCH() }]);
  const firma = await segundaFirma(f, e, u, pedido, "la adición de la donación");
  const r = firma ? { aceptado: false, regla: firma.regla, motivo: firma.pideFirma ? `${firma.motivo}: elegí un aprobador y su PIN` : firma.motivo, eventos: [] } : await registrar(pedido);
  if (!r.aceptado) {
    await insertar("actores", [{ ...actor, estado: "ANUNCIADO", version: Date.now() + 1, ts: aCH() }]);
    volver(RUTA, e, { ok: false, regla: r.regla, motivo: r.motivo });
  }
  await nuevaVersion("donaciones", "donaciones_vigentes", id, { estado: "CONCILIADA", usuario: u.id, motivo: `Conciliada: ADICION ${pedido.id}` });
  volver(RUTA, e, { ok: true, motivo: `${r.eventos.map((x) => x.motivo).join(" · ")}. El destino ${d.destino_rubro || "—"} queda registrado; la plata se reparte por pesos base (ADR 0005).` });
}
