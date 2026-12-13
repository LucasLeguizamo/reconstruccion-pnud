// Rubros con subrubros y % (PARAMETROS §25). Puras: plantilla R01–R08, validación de las filas que define la entidad
// validadora y conversión de % a ppm con suma exacta de 1.000.000 (mayor resto), que es lo que exige la compuerta.
import { PPM } from "./compuerta.ts";

export type FilaRubro = { codigo: string; nombre: string; subrubros: string; pct: number };

// PARAMETROS §25 «Plantilla de rubros R01–R08». La tabla del md es la fuente; esta es su copia.
export const PLANTILLA_RUBROS: FilaRubro[] = [
  { codigo: "R01", nombre: "Protección", subrubros: "Violencia basada en género, niñez, acción contra minas", pct: 31 },
  { codigo: "R02", nombre: "Alimentación", subrubros: "Asistencia alimentaria en especie y bonos/efectivo, medios de vida, nutrición", pct: 18 },
  { codigo: "R03", nombre: "Salud", subrubros: "Restablecimiento de servicios esenciales de salud", pct: 17 },
  { codigo: "R04", nombre: "Agua y saneamiento (WASH)", subrubros: "Agua segura, saneamiento, residuos, insumos de higiene", pct: 13 },
  { codigo: "R05", nombre: "Educación", subrubros: "Acceso a la escuela, adecuación de aulas, mobiliario y recursos pedagógicos", pct: 9 },
  { codigo: "R06", nombre: "Albergues", subrubros: "Albergues temporales, apoyo a la renta, kits no alimentarios o de construcción", pct: 6 },
  { codigo: "R07", nombre: "Coordinación", subrubros: "Acceso y movimiento seguro, calidad de la respuesta, actores locales", pct: 4 },
  { codigo: "R08", nombre: "Asistencia monetaria", subrubros: "Efectivo multipropósito, transferencias sectoriales y cupones", pct: 2 },
];

export function leerFilas(json: string): FilaRubro[] | { error: string } {
  let crudo: unknown;
  try { crudo = JSON.parse(json || "[]"); } catch { return { error: "las filas de rubros no son válidas" }; }
  if (!Array.isArray(crudo) || !crudo.length) return { error: "definí al menos un rubro" };
  const filas = crudo.map((x) => ({
    codigo: String(x?.codigo ?? "").trim().toUpperCase(), nombre: String(x?.nombre ?? "").trim(),
    subrubros: String(x?.subrubros ?? "").trim(), pct: Number(String(x?.pct ?? "").replace(",", ".")),
  }));
  const vistos = new Set<string>();
  for (const f of filas) {
    if (!/^[A-Z0-9_]{2,12}$/.test(f.codigo) || f.codigo === "GLOBAL") return { error: `código de rubro inválido: «${f.codigo}» (A–Z, 0–9, _; 2 a 12)` };
    if (vistos.has(f.codigo)) return { error: `el código ${f.codigo} está repetido` };
    vistos.add(f.codigo);
    if (!f.nombre) return { error: `${f.codigo} no tiene nombre` };
    if (!(f.pct >= 0 && f.pct <= 100)) return { error: `${f.codigo}: porcentaje inválido` };
  }
  const suma = filas.reduce((a, f) => a + f.pct, 0);
  if (Math.abs(suma - 100) > 1e-6) return { error: `los porcentajes suman ${suma.toLocaleString("es-CO", { maximumFractionDigits: 4 })} %; deben sumar 100 %` };
  return filas;
}

export function pesosDe(filas: FilaRubro[]): Record<string, number> {
  const crudos = filas.map((f) => ({ k: f.codigo, v: (f.pct / 100) * PPM }));
  const p = Object.fromEntries(crudos.map((c) => [c.k, Math.floor(c.v)]));
  let falta = PPM - Object.values(p).reduce((a, b) => a + b, 0);
  for (const c of [...crudos].sort((a, b) => (b.v % 1) - (a.v % 1)))
    if (falta-- > 0) p[c.k]++;
  return p;
}
