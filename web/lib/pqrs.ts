// PQRS ciudadanas (Ley 1755 de 2015, PARAMETROS §25): lecturas compartidas por la página pública y el panel de entidades.
import { q } from "./ch.ts";

// Entidades que reciben PQRS: las que tienen un COORDINADOR que puede responderlas.
export async function entidadesPqrs(): Promise<string[]> {
  return (await q<{ entidad: string }>(
    `SELECT DISTINCT entidad FROM usuarios_entidad_vigente
     WHERE entidad != '' AND usuario_id IN (SELECT usuario_id FROM roles_vigentes(a_fecha = now64(3)) WHERE toString(rol) = 'COORDINADOR')
     ORDER BY entidad`)).map((x) => x.entidad);
}

export type FilaPqrs = { id: string; radicado: string; emergencia_id: string; tipo: string; entidad: string; objetivo: string; asunto: string; descripcion: string;
  anonima: number; estado: string; vence: string; respuesta: string; responde: string; traslado_a: string; hash: string; radicada_ts: string; contacto_pii_id: string };

export const COLUMNAS_PQRS = `id, radicado, emergencia_id, toString(tipo) AS tipo, entidad, objetivo, asunto, descripcion, anonima, toString(estado) AS estado,
  toString(vence) AS vence, respuesta, responde, traslado_a, hash, toString(radicada_ts) AS radicada_ts, contacto_pii_id`;
