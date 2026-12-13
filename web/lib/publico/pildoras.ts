// Lectura pública de píldoras: solo las APROBADAS, con allowlist (SALIDA.pildoras y SALIDA.pildora_datos).
// Los borradores y rechazos se ven en /pildoras/cola (transparencia), pero no salen por la API para difusión.
import { leer } from "./ch.ts";
import { pagina } from "./datos.ts";
import { persona, proyectar } from "./redaccion.ts";
import { NO_SIMULADA } from "../emergencias.ts";

export async function pildorasAprobadas(sp: URLSearchParams) {
  const pg = pagina(sp);
  const e = sp.get("emergencia")?.slice(0, 100) ?? "";
  const [filas, roles] = await Promise.all([
    leer(`SELECT id, emergencia_id, toString(ts) AS aprobada_ts, toString(origen) AS origen, evento_id, fecha_resumen, titular, frase,
                 regla_en_claro, datos, modelo, mp4, usuario AS aprobada_por, generada_por
          FROM pildoras_vigentes WHERE estado = 'APROBADA' AND (emergencia_id = {e:String} OR ({e:String} = '' AND ${NO_SIMULADA}))
          ORDER BY ts DESC, id LIMIT {limite:UInt32} OFFSET {offset:UInt32}`, { e, limite: pg.limite + 1, offset: pg.offset }),
    leer<{ usuario_id: string; roles: string[] }>(
      `SELECT usuario_id, arraySort(groupUniqArray(toString(rol))) AS roles FROM roles_vigentes(a_fecha = now64(3)) GROUP BY usuario_id`),
  ]);
  const r = new Map(roles.map((x) => [x.usuario_id, x.roles]));
  const datos = proyectar("pildoras", filas.slice(0, pg.limite)).map((f) => {
    let d: Record<string, unknown> = {};
    try { d = JSON.parse(String(f.datos ?? "{}")); } catch {}
    return { ...f, datos: proyectar("pildora_datos", [d])[0], aprobada_por: persona(String(f.aprobada_por ?? ""), r),
      generada_por: persona(String(f.generada_por ?? ""), r) };
  });
  return { pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos };
}
