// Estados de una píldora (append-only en `pildoras`): BORRADOR → APROBADA | RECHAZADA. Nada vuelve atrás ni se
// reescribe; publicar de nuevo un tema = generar otra píldora. Pura: test/pildoras.test.ts.
import { conflictoFunciones } from "../permisos.ts";

export const ESTADOS = ["BORRADOR", "APROBADA", "RECHAZADA"] as const;
export type Estado = (typeof ESTADOS)[number];
export type Decision = "APROBADA" | "RECHAZADA";

// Devuelve el motivo por el que la transición no vale (regla + texto), o null si vale.
export function transicion(
  p: { id: string; estado: Estado; generada_por: string },
  nuevo: Decision,
  quien: string,
  motivo: string,
): { regla: "ESTADO" | "R1" | "MOTIVO"; motivo: string } | null {
  if (p.estado !== "BORRADOR") return { regla: "ESTADO", motivo: `la píldora ${p.id} ya está ${p.estado}; solo un BORRADOR se aprueba o se rechaza` };
  const conflicto = conflictoFunciones({ tipo: "PILDORA", pildora_id: p.id, generador: p.generada_por, aprobador: quien });
  if (conflicto) return { regla: "R1", motivo: conflicto };
  if (nuevo === "RECHAZADA" && !motivo.trim()) return { regla: "MOTIVO", motivo: "rechazar una píldora exige escribir el motivo" };
  return null;
}
