// Fuente real de los hechos: las mismas lecturas que la API pública (/api/v1), con el cliente de solo lectura y la
// allowlist de redaccion.ts. Lo que llega a hechos.ts (y de ahí a Claude) ya pasó por la redacción de PII.
import { leer } from "../publico/ch.ts";
import { cuadre } from "../publico/datos.ts";
import { proyectar } from "../publico/redaccion.ts";
import { PILDORA } from "./config.ts";
import type { Fuente } from "./generar.ts";
import type { Pildora } from "./almacen.ts";

export const fuentePublica: Fuente = {
  async evento(e, id) {
    const f = await leer(
      `SELECT id, toString(ts) AS ts, toString(tipo) AS tipo, rubro, monto, regla, tipo_intentado, proveedor_nit, usuario, motivo
       FROM eventos_libro WHERE emergencia_id = {e:String} AND id = {id:String} LIMIT 1`, { e, id });
    // proyectar = allowlist del libro público; luego solo los campos que necesita la píldora (sin NIT, usuario ni motivo).
    const p = proyectar("libro", f)[0];
    return p && { id: String(p.id), ts: String(p.ts), tipo: String(p.tipo), rubro: String(p.rubro), monto: Number(p.monto),
      regla: String(p.regla ?? ""), tipo_intentado: String(p.tipo_intentado ?? "") };
  },
  async rechazosConRegla(e, regla) {
    const r = await leer<{ n: number }>(
      `SELECT count() AS n FROM eventos_libro WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND regla = {r:String}`, { e, r: regla });
    return Number(r[0]?.n ?? 0);
  },
  async disponibleDespues(e, rubro, ts) {
    const c = await cuadre(e, ts);
    return Number(c.rubros.find((r) => r.rubro === rubro)?.disponible ?? 0);
  },
  async dia(e, fecha) {
    const p = { e, f: fecha, z: PILDORA.zona_horaria };
    const [a, r] = await Promise.all([
      leer<{ asignado: number; n: number }>(
        `SELECT sum(monto) AS asignado, count() AS n FROM eventos_libro
         WHERE emergencia_id = {e:String} AND tipo = 'ASIGNACION' AND toDate(ts, {z:String}) = toDate({f:String})`, p),
      leer<{ regla: string; n: number }>(
        `SELECT regla, count() AS n FROM eventos_libro
         WHERE emergencia_id = {e:String} AND tipo = 'RECHAZO' AND toDate(ts, {z:String}) = toDate({f:String})
         GROUP BY regla ORDER BY n DESC, regla`, p),
    ]);
    return { asignado: Number(a[0]?.asignado ?? 0), asignaciones: Number(a[0]?.n ?? 0), detenidos: r.map((x) => ({ regla: x.regla, n: Number(x.n) })) };
  },
  async proveedores(e) {
    return leer<{ nit: string; razon_social: string }>(`SELECT nit, razon_social FROM proveedores FINAL WHERE emergencia_id = {e:String}`, { e });
  },
  async existente(e, clave) {
    const r = await leer<Pildora>(
      `SELECT id, toString(estado) AS estado, mp4 FROM pildoras_vigentes
       WHERE emergencia_id = {e:String} AND evento_id = {ev:String} AND fecha_resumen = {f:String}
       ORDER BY ts DESC LIMIT 1`, { e, ev: clave.evento_id ?? "", f: clave.fecha_resumen ?? "" });
    return r[0];
  },
};
