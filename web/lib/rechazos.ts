// Guardas antes de que exigir() escriba un rechazo R1 (alerta + RECHAZO en el libro). Pura salvo por las dependencias
// que recibe: probada en test/rechazos.test.ts sin cookies ni ClickHouse.
// 1. Rechazo anónimo: límite por IP (PARAMETROS §17 `rechazos_anonimos_ip_por_minuto`). Pasado el límite se rechaza
//    igual, pero sin escribir: un bot sin sesión no puede llenar el libro ni las alertas.
// 2. Emergencia inexistente: se rechaza sin escribir. Un RECHAZO en una emergencia que no existe no tiene cuadre al
//    que pertenecer y abriría el libro a ids arbitrarios.
import type { Permiso } from "./publico/limites.ts";

export type Previo = { escribir: true } | { escribir: false; motivo: string };

export async function antesDeRechazar(
  a: { emergencia_id: string; usuario: string | null; ip: string },
  d: { existe: (e: string) => Promise<boolean>; permitirAnonimo: (ip: string) => Permiso },
): Promise<Previo> {
  if (!a.usuario) {
    const p = d.permitirAnonimo(a.ip);
    if (!p.ok)
      return { escribir: false, motivo: `demasiados intentos sin sesión desde esta IP: reintentá en ${p.reintentar_s} s (no se registró este intento)` };
  }
  if (!a.emergencia_id || !(await d.existe(a.emergencia_id)))
    return { escribir: false, motivo: `la emergencia «${a.emergencia_id}» no existe: no hay nada que autorizar (no se registró el intento)` };
  return { escribir: true };
}
