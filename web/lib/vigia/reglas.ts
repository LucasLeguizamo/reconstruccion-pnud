// Reglas puras del vigía de prensa (PARAMETROS §27): sin red ni base, para los tests.
import { PILDORA } from "../pildoras/config.ts";
import type { Hallazgo, Noticia } from "./prensa.ts";

export type Candidato = Hallazgo & { grave: boolean };

export const diaColombia = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: PILDORA.zona_horaria }).format(d);
export const horaColombia = (d = new Date()) =>
  Number(new Intl.DateTimeFormat("en-GB", { timeZone: PILDORA.zona_horaria, hour: "2-digit", hourCycle: "h23" }).format(d));

// Puro: el orden público de selección. Graves primero (rechazo, alerta que bloquea, reporte GRAVE), luego monto, luego el más reciente.
export function elegir(c: Candidato[], n: number): Candidato[] {
  return [...c].sort((a, b) => Number(b.grave) - Number(a.grave) || b.monto - a.monto || b.fecha.localeCompare(a.fecha)).slice(0, Math.max(0, n));
}

// Puro: el texto de la alerta PRENSA. Solo medio, fecha y título: el enlace va en la evidencia.
export function detallePrensa(h: Hallazgo, noticias: Noticia[]): string {
  const directas = noticias.filter((x) => x.relacion !== "CONTEXTO");
  const lista = directas.slice(0, 3).map((x) => `${x.medio || "medio"} (${x.fecha || "s. f."}): «${x.titulo}»`).join("; ");
  return `${directas.length} noticia(s) de prensa sobre ${h.contratista ? `el proveedor ${h.contratista}` : "el mismo hecho"} ` +
    `relacionadas con ${h.origen === "REPORTE" ? "un reporte ciudadano confirmado" : `la regla ${h.regla}`} en ${h.municipio || h.emergencia}: ${lista}`;
}
