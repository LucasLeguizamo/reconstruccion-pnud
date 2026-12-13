// Estados de una PQR (append-only en `pqr`): BORRADOR → FIRMADA → RADICADA, o DESCARTADA desde BORRADOR o FIRMADA.
// Nada vuelve atrás ni se reescribe; reportar de nuevo una anomalía descartada = preparar otra PQR.
// Puro: test/pqr.test.ts. El rol (SUPERVISOR) lo exige la server action con exigir(); aquí van el estado, la
// separación de funciones (quien originó la anomalía no decide su PQR, regla R1) y los datos obligatorios.
import { conflictoFunciones } from "../permisos.ts";

export const ESTADOS = ["BORRADOR", "FIRMADA", "RADICADA", "DESCARTADA"] as const;
export type Estado = (typeof ESTADOS)[number];
export type Paso = "FIRMAR" | "RADICAR" | "DESCARTAR";
export const DESTINO: Record<Paso, Estado> = { FIRMAR: "FIRMADA", RADICAR: "RADICADA", DESCARTAR: "DESCARTADA" };
const DESDE: Record<Paso, Estado[]> = { FIRMAR: ["BORRADOR"], RADICAR: ["FIRMADA"], DESCARTAR: ["BORRADOR", "FIRMADA"] };

export type Datos = { motivo?: string; radicado?: string; radicado_fecha?: string };
export type Problema = { regla: "ESTADO" | "R1" | "MOTIVO" | "RADICADO"; motivo: string };

// Radicado: lo que devuelve el canal oficial; letras, dígitos y separadores comunes, sin texto libre.
const RADICADO = /^[A-Za-z0-9][A-Za-z0-9\-/._ ]{2,39}$/;

// `hoy` y `firmada` en AAAA-MM-DD (UTC). Devuelve el problema o null si la transición vale.
export function transicion(
  p: { id: string; estado: Estado; causantes: string[]; firmada_ts?: string | null },
  paso: Paso, quien: string, d: Datos, hoy: string,
): Problema | null {
  if (!DESDE[paso].includes(p.estado))
    return { regla: "ESTADO", motivo: `la PQR ${p.id} está ${p.estado}; ${paso.toLowerCase()} solo vale desde ${DESDE[paso].join(" o ")}` };
  const r1 = conflictoFunciones({ tipo: "PQR", pqr_id: p.id, causantes: p.causantes, firmante: quien });
  if (r1) return { regla: "R1", motivo: r1 };
  if (paso === "DESCARTAR" && !d.motivo?.trim()) return { regla: "MOTIVO", motivo: "descartar una PQR exige escribir la justificación" };
  if (paso === "RADICAR") {
    const n = d.radicado?.trim() ?? "";
    if (!RADICADO.test(n)) return { regla: "RADICADO", motivo: "el número de radicado tiene que ser el que devolvió el canal oficial (3 a 40 letras, dígitos, - / . _)" };
    const f = d.radicado_fecha?.trim() ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(new Date(`${f}T00:00:00Z`).getTime()) || new Date(`${f}T00:00:00Z`).toISOString().slice(0, 10) !== f)
      return { regla: "RADICADO", motivo: "la fecha de radicación tiene que ser AAAA-MM-DD" };
    if (f > hoy) return { regla: "RADICADO", motivo: `la fecha de radicación ${f} es futura (hoy ${hoy})` };
    const firmada = p.firmada_ts?.slice(0, 10);
    if (firmada && f < firmada) return { regla: "RADICADO", motivo: `la fecha de radicación ${f} es anterior a la firma (${firmada})` };
  }
  return null;
}
