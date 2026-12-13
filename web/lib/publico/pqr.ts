// Lectura pública de PQR a la Contraloría (ADR 0012): solo FIRMADA y RADICADA, con allowlist (SALIDA.pqr).
// Un BORRADOR todavía no lo revisó nadie y una DESCARTADA no se reportó: se ven en /pqr, no salen por la API.
import { leer } from "./ch.ts";
import { documentosPN, pagina } from "./datos.ts";
import { ocultarPN, persona, proyectar } from "./redaccion.ts";

export async function pqrPublicas(sp: URLSearchParams) {
  const pg = pagina(sp);
  const e = sp.get("emergencia")?.slice(0, 100) ?? "";
  const id = sp.get("id")?.slice(0, 100) ?? "";
  const [filas, roles, pn] = await Promise.all([
    leer(`SELECT id, emergencia_id, toString(estado) AS estado, toString(origen) AS origen, origen_id, regla, nivel, asunto, texto,
                 destinatario, canal, eventos_ids, toString(preparada_ts) AS preparada_ts,
                 if(isNull(firmada_ts), NULL, toString(firmada_ts)) AS firmada_ts, firmada_por, radicado,
                 if(isNull(radicado_fecha), NULL, toString(radicado_fecha)) AS radicado_fecha, toString(ts) AS ts
          FROM pqr_vigentes WHERE estado IN ('FIRMADA', 'RADICADA')
            AND ({e:String} = '' OR emergencia_id = {e:String}) AND ({id:String} = '' OR id = {id:String})
          ORDER BY ts DESC, id LIMIT {limite:UInt32} OFFSET {offset:UInt32}`, { e, id, limite: pg.limite + 1, offset: pg.offset }),
    leer<{ usuario_id: string; roles: string[] }>(
      `SELECT usuario_id, arraySort(groupUniqArray(toString(rol))) AS roles FROM roles_vigentes(a_fecha = now64(3)) GROUP BY usuario_id`),
    documentosPN(),
  ]);
  const r = new Map(roles.map((x) => [x.usuario_id, x.roles]));
  // El borrador para la Contraloría lleva NIT y razón social del proveedor (lo necesita para actuar). La copia pública no lleva
  // los de una persona natural efectiva (Ley 1581, ADR 0024).
  const datos = proyectar("pqr", filas.slice(0, pg.limite)).map((f) => ({
    ...f, asunto: ocultarPN(String(f.asunto ?? ""), pn), texto: ocultarPN(String(f.texto ?? ""), pn), firmada_por: persona(String(f.firmada_por ?? ""), r),
  }));
  return { pagina: pg.pagina, limite: pg.limite, hay_mas: filas.length > pg.limite, datos };
}
