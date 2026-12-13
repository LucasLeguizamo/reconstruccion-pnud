// Utilidades de servidor de los paneles por actor (ADR 0029). Solo servidor: lee ClickHouse y la sesión.
// Las decisiones sobre plata siguen en la compuerta (libro.ts); aquí solo hay lecturas y el patrón de las acciones.
import { redirect } from "next/navigation";
import { q } from "./ch.ts";
import { VISIBLES } from "./emergencias.ts";
export { VISIBLES };
import { aCH, alerta, cop, insertar, prm } from "./escritura.ts";
export { aCH, alerta, cop, insertar, prm };
import { exigir, Rechazo, type Rol, type Usuario } from "./sesion.ts";

export const mill = (n: number | string) => "$" + (Number(n) / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M";
export const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
export const entero = (v: FormDataEntryValue | null) => Number(texto(v).replace(/\D/g, ""));
export type SP = Record<string, string | string[] | undefined>;
export const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Emergencia por defecto: la real más reciente (no una escena de ensayo).
export async function emergencia(sp: SP): Promise<string> {
  const e = uno(sp.e);
  if (e) return e;
  const r = await q<{ id: string }>(`SELECT id FROM emergencias FINAL WHERE ${VISIBLES} ORDER BY ts DESC LIMIT 1`);
  return r[0]?.id ?? "sismo-demo";
}

export async function entidadDe(usuario: string): Promise<{ entidad: string; nit: string }> {
  const r = await q<{ entidad: string; nit: string }>(`SELECT entidad, nit FROM usuarios_entidad_vigente WHERE usuario_id = {u:String}`, { u: usuario });
  return r[0] ?? { entidad: "", nit: "" };
}

// Volver a la página con el veredicto en la URL (las páginas lo muestran con <Veredicto>). redirect() lanza: se llama
// fuera de cualquier try/catch.
export function volver(ruta: string, e: string, r: { ok: boolean; regla?: string; motivo: string }): never {
  const u = new URLSearchParams({ e, [r.ok ? "ok" : "err"]: r.regla ? `${r.regla}: ${r.motivo}` : r.motivo });
  redirect(`${ruta}?${u.toString()}`);
}

// exigir() sin lanzar: devuelve el usuario o el motivo del rechazo (que exigir() ya dejó en el libro como R1).
export async function operador(rol: Rol, e: string, accion: string): Promise<Usuario | { motivo: string }> {
  try {
    return await exigir(rol, e, accion);
  } catch (err) {
    if (err instanceof Rechazo) return { motivo: err.motivo };
    throw err;
  }
}
export const esUsuario = (x: Usuario | { motivo: string }): x is Usuario => "roles" in x;

// Versión nueva de una fila versionada (append-only): copia la última y cambia lo indicado.
export async function nuevaVersion(tabla: string, vista: string, id: string, cambios: Record<string, unknown>) {
  const [u] = await q<Record<string, unknown> & { version: number }>(`SELECT * FROM ${vista} WHERE id = {id:String}`, { id });
  if (!u) throw new Error(`${id} no existe en ${vista}`);
  await insertar(tabla, [{ ...u, ...cambios, version: Number(u.version) + 1, ts: aCH() }]);
  return u;
}

// ── Lecturas compartidas ─────────────────────────────────────────────────────────────────────────────────
export type FilaCuadre = { rubro: string; nombre: string; total_vigente: string; tope: string; comprometido: string; causado: string; pagado: string;
  disponible: string; sobregiro: string; uso_pct: number; estado: string };

export async function cuadre(e: string): Promise<FilaCuadre[]> {
  const { leer, sql } = await import("./publico/ch.ts");
  return leer<FilaCuadre>(sql("01_cuadre_actual.sql"), { emergencia_id: e });
}

// Libro en el orden de la cadena (ts, id) con las columnas que entran al hash (insertado_ts no: es del motor).
export async function cadenaLibro(e: string) {
  const { encadenar, huellasDiarias } = await import("./huella.ts");
  const ev = await q<{ id: string; ts: string }>(
    `SELECT id, toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, usuario, actor_id, motivo, regla, toString(tipo_intentado) AS tipo_intentado,
            proveedor_nit, asignacion_id, factura_id, aprobaciones, pesos, id_secop, detalle
     FROM eventos_libro WHERE emergencia_id = {e:String} ORDER BY ts, id`, { e });
  const cadena = encadenar(ev);
  return { eventos: ev.length, cadena, huellas: huellasDiarias(cadena) };
}

// Tras comprometer cupo: si al ritmo de los últimos proyeccion_ventana_dias el rubro se agota en proyeccion_alerta_dias o
// menos, alerta AGOTAMIENTO (una por rubro y día; nunca bloquea).
export async function avisarAgotamiento(e: string, rubro: string) {
  const { proyectar, agotaPronto } = await import("./proyeccion.ts");
  const [filas, asign, p] = await Promise.all([
    cuadre(e),
    q<{ monto: string; fecha: string }>(`SELECT monto, toString(toDate(ts)) AS fecha FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND rubro = {r:String}`, { e, r: rubro }),
    prm(e, ["proyeccion_ventana_dias", "proyeccion_alerta_dias"] as const),
  ]);
  const fila = filas.find((r) => r.rubro === rubro);
  if (!fila) return null;
  const hoy = new Date().toISOString().slice(0, 10);
  const pr = proyectar(rubro, Number(fila.disponible), asign.map((a) => ({ monto: Number(a.monto), fecha: a.fecha })), hoy, p.proyeccion_ventana_dias);
  if (agotaPronto(pr, p.proyeccion_alerta_dias))
    await alerta(e, { id: `${e}:AGOTAMIENTO:${rubro}:${hoy}`, regla: "AGOTAMIENTO", nivel: "ALERTA", entidad_tipo: "RUBRO", entidad_id: rubro,
      valor: Math.ceil(pr.dias_para_agotar ?? 0), umbral: p.proyeccion_alerta_dias, unidad: "dias", detalle: `${pr.texto} ≤ ${p.proyeccion_alerta_dias} días` });
  return pr;
}

// NIT con que cada entidad validadora contrata en SECOP (para comparar con sus propios contratos públicos, Caso 2).
// PNUD contrata con sus propias reglas y no publica en SECOP.
export const NIT_SECOP: Record<string, string> = { UNGRD: "900478966" };

// Contratos SECOP de la entidad firmados dentro de sim_ventana_dias, como compras comparables.
export async function comprasSecop(entidad: string, ventana_dias: number) {
  const nit = NIT_SECOP[entidad];
  if (!nit) return [];
  const r = await q<{ id: string; objeto: string; unspsc: string; valor: string; fecha: string; proveedor: string; url: string }>(
    `SELECT id_contrato AS id, objeto, unspsc, toString(valor) AS valor, toString(toDate(fecha_firma)) AS fecha, proveedor_nit_std AS proveedor, url
     FROM v_contratos_std WHERE nit_entidad_std = {n:String} AND fecha_firma >= now() - toIntervalDay({d:UInt32}) AND valor > 0`, { n: nit, d: ventana_dias });
  return r.map((x) => ({ id: x.id, entidad, municipio_dane: "", unspsc: x.unspsc, objeto: x.objeto, items: [] as string[], monto: Number(x.valor), fecha: x.fecha,
    proveedor_nit: x.proveedor, fuente: "SECOP" as const, url: x.url }));
}

// Marca del validador sobre las alertas de compra similar de una solicitud o proyecto: versión nueva de cada alerta
// (append-only). Complementaria la cierra (RESUELTA); posible duplicidad la deja abierta, marcada para revisión. Nunca bloquea.
export async function marcarSimilar(e: string, entidad_tipo: string, entidad_id: string, marca: "COMPLEMENTARIA" | "POSIBLE_DUPLICIDAD", usuario: string, justificacion: string) {
  const filas = await q<Record<string, unknown> & { detalle: string; evidencia: string }>(
    `SELECT * FROM alertas FINAL WHERE emergencia_id = {e:String} AND entidad_tipo = {t:String} AND entidad_id = {id:String}
       AND regla IN ('SIMILAR', 'SIMILAR_FRACC') AND estado = 'ABIERTA'`, { e, t: entidad_tipo, id: entidad_id });
  if (!filas.length) return 0;
  const texto = marca === "COMPLEMENTARIA" ? "complementaria" : "posible duplicidad";
  await insertar("alertas", filas.map((f) => {
    let ev: Record<string, unknown> = {};
    try { ev = f.evidencia ? JSON.parse(f.evidencia) : {}; } catch { ev = { previa: f.evidencia }; }
    return { ...f, estado: marca === "COMPLEMENTARIA" ? "RESUELTA" : "ABIERTA", resuelta_por: usuario,
      detalle: `${f.detalle} · Validador ${usuario}: ${texto} — ${justificacion}`, evidencia: JSON.stringify({ ...ev, marca, justificacion }), version: Date.now(), ts: aCH() };
  }));
  return filas.length;
}

export async function sha256Archivo(v: FormDataEntryValue | null): Promise<{ nombre: string; sha256: string; bytes: Uint8Array | null; tipo: string }> {
  if (!(v instanceof File) || v.size === 0) return { nombre: "", sha256: "", bytes: null, tipo: "" };
  const { createHash } = await import("node:crypto");
  const bytes = new Uint8Array(await v.arrayBuffer());
  return { nombre: v.name, sha256: createHash("sha256").update(bytes).digest("hex"), bytes, tipo: v.type };
}
