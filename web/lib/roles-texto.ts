// Nombres legibles de los roles para la interfaz; el código del rol sigue siendo el que valida el servidor.
export const NOMBRE_ROL: Record<string, string> = {
  COORDINADOR: "Coordinación",
  APROBADOR: "Aprobación",
  REVISOR_COMPRAS: "Revisión de compras",
  RECEPTOR: "Recepción",
  PAGADOR: "Pagos",
  SUPERVISOR: "Supervisión",
  COMUNICACIONES: "Comunicaciones",
  CONTRATISTA: "Contratista",
  PROVEEDOR: "Proveedor",
  CONTROL: "Contraloría",
};

export const nombreRol = (rol: string) => NOMBRE_ROL[rol] ?? rol;

export const nombrePersona = (n: string) => n.replace(/\s*\([^)]*sint[eé]tic[oa][^)]*\)/i, "").trim();

export type Operador = { id: string; nombre: string; roles: { codigo: string; nombre: string }[]; alcance: string; entidad?: string };

export function aOperador(u: { id: string; nombre: string; roles: { rol: string; emergencia_id: string }[] }, entidad?: string): Operador {
  const global = u.roles.some((r) => r.emergencia_id === "*");
  const n = new Set(u.roles.filter((r) => r.emergencia_id !== "*").map((r) => r.emergencia_id)).size;
  const alcance = global ? "Todas las emergencias" : `${n} ${n === 1 ? "emergencia" : "emergencias"}`;
  return {
    id: u.id,
    nombre: nombrePersona(u.nombre),
    roles: [...new Set(u.roles.map((r) => r.rol))].map((r) => ({ codigo: r, nombre: nombreRol(r) })),
    alcance, entidad,
  };
}

export const iniciales = (n: string) =>
  nombrePersona(n).split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
