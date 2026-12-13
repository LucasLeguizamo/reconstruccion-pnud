// Lecturas de empresas_registro para «Mi empresa» y el módulo de empresas de las entidades revisoras. Solo servidor.
import { q } from "../ch.ts";
import type { EstadoEmpresa } from "./registro.ts";

export type TerceroGuardado = { rol: string; nombre: string; tipo_documento: string; documento: string; estado: string; hallazgos: string[]; simulada?: boolean };

export type Empresa = {
  id: string; tipo: "PROVEEDOR" | "CONTRATISTA"; nit: string; dv: string; razon_social: string; fecha_constitucion: string;
  antiguedad_dias: number; ciiu: string; actividad: string; municipio: string; direccion: string; estado_matricula: string;
  estado: EstadoEmpresa; motivos: string[]; terceros: TerceroGuardado[]; empresa: { estado: string; hallazgos: string[] } | null;
  fuente_fecha: string; metodo: string; rut_sha256: string; camara_sha256: string; usuario_id: string; revisor: string;
  justificacion: string; ts: string; registrado: string;
};

type Fila = Omit<Empresa, "terceros" | "empresa" | "fuente_fecha" | "metodo"> & { terceros: string; antecedentes: string; extraccion: string };

const COLUMNAS = `id, toString(tipo) AS tipo, nit, dv, razon_social, ifNull(toString(fecha_constitucion), '') AS fecha_constitucion, antiguedad_dias,
  ciiu, actividad, municipio, direccion, estado_matricula, toString(estado) AS estado, motivos, terceros, antecedentes, extraccion,
  rut_sha256, camara_sha256, usuario_id, revisor, justificacion, toString(ts) AS ts`;

function json<T>(s: string, d: T): T {
  try { return s ? (JSON.parse(s) as T) : d; } catch { return d; }
}

function aEmpresa(f: Fila & { registrado?: string }): Empresa {
  const a = json<{ estado: string; bloquea: { texto: string }[]; alertas: { texto: string }[] } | null>(f.antecedentes, null);
  const x = json<{ metodo?: string; fuente_fecha?: string }>(f.extraccion, {});
  return {
    ...f, antiguedad_dias: Number(f.antiguedad_dias), terceros: json<TerceroGuardado[]>(f.terceros, []),
    empresa: a && { estado: a.estado, hallazgos: [...(a.bloquea ?? []), ...(a.alertas ?? [])].map((h) => h.texto) },
    fuente_fecha: x.fuente_fecha ?? "", metodo: x.metodo ?? "", registrado: f.registrado ?? f.ts,
  };
}

export async function empresaPorNit(nit: string): Promise<Empresa | null> {
  const [f] = await q<Fila & { registrado: string }>(
    `SELECT ${COLUMNAS}, (SELECT toString(min(ts)) FROM empresas_registro WHERE id = {n:String}) AS registrado
     FROM empresas_registro FINAL WHERE id = {n:String}`, { n: nit });
  return f ? aEmpresa(f) : null;
}

export async function empresas(): Promise<Empresa[]> {
  const f = await q<Fila>(`SELECT ${COLUMNAS} FROM empresas_registro FINAL ORDER BY ts DESC LIMIT 500`);
  return f.map(aEmpresa);
}

export const ROLES_REVISORES = ["COORDINADOR", "APROBADOR", "REVISOR_COMPRAS", "RECEPTOR", "PAGADOR", "SUPERVISOR", "COMUNICACIONES", "CONTROL"] as const;
// Deciden sobre una empresa (habilitar o rechazar): revisión de compras y coordinación. CONTROL solo lee.
export const ROLES_DECIDEN = ["REVISOR_COMPRAS", "COORDINADOR"] as const;
