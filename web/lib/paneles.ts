// Utilidades de servidor de los paneles por actor (ADR 0029). Solo servidor: lee ClickHouse y la sesión.
// Las decisiones sobre plata siguen en la compuerta (libro.ts); aquí solo hay lecturas y el patrón de las acciones.
import { redirect } from "next/navigation";
import { cliente, q } from "./ch.ts";
import { exigir, Rechazo, type Rol, type Usuario } from "./sesion.ts";

export const aCH = (d: Date = new Date()) => d.toISOString().replace("T", " ").replace("Z", "");
export const cop = (n: number | string) => "$" + Math.round(Number(n)).toLocaleString("es-CO");
export const mill = (n: number | string) => "$" + (Number(n) / 1e6).toLocaleString("es-CO", { maximumFractionDigits: 1 }) + " M";
export const texto = (v: FormDataEntryValue | null) => String(v ?? "").trim();
export const entero = (v: FormDataEntryValue | null) => Number(texto(v).replace(/\D/g, ""));
export type SP = Record<string, string | string[] | undefined>;
export const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

// Emergencia por defecto de los paneles nuevos: la escena R01–R08 más reciente; si no hay, la de demo original.
export async function emergencia(sp: SP): Promise<string> {
  const e = uno(sp.e);
  if (e) return e;
  const r = await q<{ id: string }>(`SELECT id FROM emergencias FINAL ORDER BY startsWith(id, 'r08-') DESC, ts DESC LIMIT 1`);
  return r[0]?.id ?? "sismo-demo";
}

// Parámetros vigentes de la emergencia (única fuente de números, PARAMETROS.md). Falla cerrado si falta alguno.
export async function prm<K extends string>(e: string, claves: readonly K[]): Promise<Record<K, number>> {
  const r = await q<{ clave: string; v: number }>(
    `SELECT clave, toFloat64(valor_num) AS v FROM parametros_vigentes(emergencia_id = {e:String}, a_fecha = now64(3)) WHERE clave IN {k:Array(String)}`,
    { e, k: [...claves] });
  const m = Object.fromEntries(r.map((x) => [x.clave, Number(x.v)]));
  const falta = claves.filter((k) => m[k] === undefined);
  if (falta.length) throw new Error(`faltan parámetros: ${falta.join(", ")} (aplicá db/schema.sql)`);
  return m as Record<K, number>;
}

export async function entidadDe(usuario: string): Promise<{ entidad: string; nit: string }> {
  const r = await q<{ entidad: string; nit: string }>(`SELECT entidad, nit FROM usuarios_entidad_vigente WHERE usuario_id = {u:String}`, { u: usuario });
  return r[0] ?? { entidad: "", nit: "" };
}

export async function insertar(table: string, values: Record<string, unknown>[]) {
  await cliente().insert({ table, values, format: "JSONEachRow", clickhouse_settings: { async_insert: 0 } });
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

// Alerta explicable (tabla `alertas`): regla, nivel, entidad, el número y el umbral, y si la fuente fue simulada.
export async function alerta(e: string, a: { regla: string; nivel: "INFO" | "ALERTA" | "BLOQUEA"; entidad_tipo: string; entidad_id: string;
  detalle: string; valor?: number; umbral?: number; unidad?: string; evidencia?: unknown; simulada?: boolean; id?: string }) {
  await insertar("alertas", [{ id: a.id ?? crypto.randomUUID(), emergencia_id: e, regla: a.regla, nivel: a.nivel, entidad_tipo: a.entidad_tipo,
    entidad_id: a.entidad_id, valor: a.valor ?? 0, umbral: a.umbral ?? 0, unidad: a.unidad ?? "", detalle: a.detalle,
    evidencia: a.evidencia === undefined ? "" : JSON.stringify(a.evidencia), fuente_simulada: a.simulada ? 1 : 0, estado: "ABIERTA",
    resuelta_por: "", version: Date.now(), ts: aCH() }]);
}

export async function sha256Archivo(v: FormDataEntryValue | null): Promise<{ nombre: string; sha256: string; bytes: Uint8Array | null; tipo: string }> {
  if (!(v instanceof File) || v.size === 0) return { nombre: "", sha256: "", bytes: null, tipo: "" };
  const { createHash } = await import("node:crypto");
  const bytes = new Uint8Array(await v.arrayBuffer());
  return { nombre: v.name, sha256: createHash("sha256").update(bytes).digest("hex"), bytes, tipo: v.type };
}
