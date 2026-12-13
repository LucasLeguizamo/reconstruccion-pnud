// Hash encadenado del libro y huella diaria (ADR 0037 §8). Función pura: recibe los eventos ya ordenados por (ts, id).
// hash_i = SHA-256(hash_{i-1} | JSON canónico del evento). La huella de un día (UTC) es el último hash de ese día:
// publicada en /transparencia, cualquier reescritura posterior del libro cambia la huella de ese día y de los siguientes.
import { createHash } from "node:crypto";

export const GENESIS = "0".repeat(64);

// JSON con claves ordenadas: el mismo evento da siempre el mismo texto, sin importar el orden de las columnas.
export function canonico(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonico).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonico(o[k])}`).join(",")}}`;
}

export const sha256 = (t: string | Uint8Array) => createHash("sha256").update(t).digest("hex");

export type Eslabon = { id: string; ts: string; hash: string; hash_anterior: string };

export function encadenar<T extends { id: string; ts: string }>(eventos: T[], anterior = GENESIS): Eslabon[] {
  const out: Eslabon[] = [];
  for (const e of eventos) {
    const hash = sha256(`${anterior}|${canonico(e)}`);
    out.push({ id: e.id, ts: e.ts, hash, hash_anterior: anterior });
    anterior = hash;
  }
  return out;
}

export type Huella = { dia: string; eventos: number; ultimo_id: string; hash: string };

export function huellasDiarias(cadena: Eslabon[]): Huella[] {
  const m = new Map<string, Huella>();
  for (const x of cadena) {
    const dia = x.ts.slice(0, 10);
    const h = m.get(dia);
    m.set(dia, { dia, eventos: (h?.eventos ?? 0) + 1, ultimo_id: x.id, hash: x.hash });
  }
  return [...m.values()].sort((a, b) => a.dia.localeCompare(b.dia));
}

// Compara las huellas recalculadas con las publicadas: el primer día que no coincide es donde se tocó el libro.
export function verificarHuellas(recalculadas: Huella[], publicadas: Huella[]): { ok: boolean; dia_roto?: string; motivo: string } {
  const r = new Map(recalculadas.map((h) => [h.dia, h]));
  for (const p of [...publicadas].sort((a, b) => a.dia.localeCompare(b.dia))) {
    const x = r.get(p.dia);
    if (!x) return { ok: false, dia_roto: p.dia, motivo: `la huella publicada del ${p.dia} no tiene eventos en el libro actual` };
    if (x.hash !== p.hash)
      return { ok: false, dia_roto: p.dia, motivo: `huella del ${p.dia}: publicada ${p.hash.slice(0, 12)}…, recalculada ${x.hash.slice(0, 12)}… (el libro cambió)` };
  }
  return { ok: true, motivo: `${publicadas.length} huellas publicadas coinciden con el libro` };
}
