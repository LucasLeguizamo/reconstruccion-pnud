// Proyección de agotamiento del cupo (PARAMETROS §25). Pura y explicable: ritmo = Σ asignado del rubro en los últimos
// `proyeccion_ventana_dias` / días; días para agotar = disponible / ritmo. Es un aviso, nunca un bloqueo.

export type Proyeccion = { rubro: string; ritmo_diario: number; dias_para_agotar: number | null; fecha_agotamiento: string | null; texto: string };

const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

export function proyectar(rubro: string, disponible: number, asignaciones: { monto: number; fecha: string }[], hoy: string,
  proyeccion_ventana_dias: number): Proyeccion {
  const desde = Date.parse(hoy) - proyeccion_ventana_dias * 86_400_000;
  const suma = asignaciones.filter((a) => Date.parse(a.fecha) > desde && Date.parse(a.fecha) <= Date.parse(hoy)).reduce((s, a) => s + a.monto, 0);
  const ritmo = suma / proyeccion_ventana_dias;
  if (disponible <= 0) return { rubro, ritmo_diario: ritmo, dias_para_agotar: 0, fecha_agotamiento: hoy, texto: `${rubro} ya no tiene disponible` };
  if (ritmo <= 0) return { rubro, ritmo_diario: 0, dias_para_agotar: null, fecha_agotamiento: null,
    texto: `${rubro}: sin asignaciones en ${proyeccion_ventana_dias} días, no hay ritmo para proyectar` };
  const d = disponible / ritmo;
  const fecha = new Date(Date.parse(hoy) + Math.ceil(d) * 86_400_000).toISOString().slice(0, 10);
  return { rubro, ritmo_diario: ritmo, dias_para_agotar: d, fecha_agotamiento: fecha,
    texto: `${rubro}: al ritmo de ${cop(ritmo)}/día (últimos ${proyeccion_ventana_dias} días) el disponible de ${cop(disponible)} se agota en ~${Math.ceil(d)} días (${fecha})` };
}

// Alerta de agotamiento (PARAMETROS §25): avisa cuando al ritmo actual el rubro se agota en proyeccion_alerta_dias o menos.
export const agotaPronto = (p: Proyeccion, proyeccion_alerta_dias: number) => p.dias_para_agotar !== null && p.dias_para_agotar <= proyeccion_alerta_dias;
