// Traduce los datos de SECOP de Bogotá a lenguaje de todos los días (ADR 0038, PARAMETROS §28). Funciones puras: las cifras
// y los textos salen de SECOP; aquí solo se cambia cómo se dicen, nunca cuánto ni qué.
export const TEMAS = ["Ayuda social", "Salud", "Educación", "Vías y transporte", "Barrios y localidades", "Cultura, deporte y parques",
  "Ambiente, aseo y alumbrado", "Vivienda", "Seguridad y emergencias", "Empleo y negocios", "Administración de la ciudad"] as const;

export const LOCALIDADES = ["Antonio Nariño", "Barrios Unidos", "Bosa", "Chapinero", "Ciudad Bolívar", "Engativá", "Fontibón", "Kennedy",
  "La Candelaria", "Los Mártires", "Puente Aranda", "Rafael Uribe Uribe", "San Cristóbal", "Santa Fe", "Suba", "Sumapaz", "Teusaquillo",
  "Tunjuelito", "Usaquén", "Usme"] as const;

const num = (n: number, dec = 0) => n.toLocaleString("es-CO", { maximumFractionDigits: dec });

/** Pesos como se dicen en voz alta: $3,9 billones · $45 mil millones · $17,5 millones · $850.000. Un billón es un millón de millones. */
export function plata(cop: number): string {
  // El corte va un poco antes de la unidad para que el redondeo a un decimal no dé «$1.000 mil millones».
  const [divisor, singular, plural] = cop >= 999.95e9 ? [1e12, "billón", "billones"] : cop >= 999.95e6 ? [1e9, "mil millones", "mil millones"]
    : cop >= 1e6 ? [1e6, "millón", "millones"] : [1, "", ""];
  const n = num(cop / divisor, divisor === 1 ? 0 : 1);
  return `$${n} ${n === "1" ? singular : plural}`.trim();
}

const mayusculas = (s: string) => {
  const letras = s.replace(/[^\p{L}]/gu, "");
  return letras.length > 0 && letras.replace(/[^\p{Lu}]/gu, "").length / letras.length > 0.7;
};

/** Objeto del contrato legible: SECOP lo publica a menudo TODO EN MAYÚSCULAS y con «;» donde iba «,». No cambia las palabras. */
export function legible(texto: string): string {
  let t = texto.replace(/\s+/g, " ").replace(/;(?=\s|$)/g, ",").trim();
  if (mayusculas(t)) t = t.toLowerCase().replace(/\bbogot[aá](?!\p{L})/gu, "Bogotá").replace(/\bd\.\s?c\b/g, "D.C");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

const MENORES = new Set(["de", "del", "la", "las", "el", "los", "y", "e", "en", "para", "por", "a"]);
const SIGLAS = /^(idrd|idiger|idipron|ied|ese|esp|sas|sa|s\.a\.?|s\.a\.s\.?|e\.s\.e\.?|e\.s\.p\.?|i\.e\.d\.?|uaecd|idep|ut|jac|d\.c\.?|[ivx]+)$/i;
/** Nombre de entidad o empresa sin gritar: «ALCALDIA LOCAL DE SUBA» → «Alcaldia Local de Suba». */
export function nombre(texto: string): string {
  const t = texto.replace(/;/g, ",").replace(/\s+/g, " ").replace(/(?<=\p{L}{3})[\s.-]+$/u, "").trim();
  if (!mayusculas(t)) return t;
  return t.split(" ").map((p, i) => SIGLAS.test(p) ? p.toUpperCase() : i > 0 && MENORES.has(p.toLowerCase()) ? p.toLowerCase()
    : p.charAt(0) + p.slice(1).toLowerCase()).join(" ");
}

export type Eleccion = { corto: string; explica: string };
/** Cómo se eligió al contratista, sin jerga. Describe la modalidad; no dice que esté bien ni mal. */
export function comoSeEligio(modalidad: string): Eleccion {
  const m = modalidad.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase();
  if (m.startsWith("licitacion")) return { corto: "Concurso abierto", explica: "Cualquier empresa que cumpliera los requisitos podía presentarse y se compararon las ofertas." };
  if (m.startsWith("seleccion abreviada")) return { corto: "Concurso corto", explica: "Hubo competencia entre ofertas, con un trámite más rápido que la licitación." };
  if (m.startsWith("concurso de meritos")) return { corto: "Concurso por experiencia", explica: "Se escogió por experiencia y conocimiento, no por precio. Se usa para estudios e interventorías." };
  if (m.startsWith("minima cuantia")) return { corto: "Compra pequeña", explica: "Compra de poco valor con invitación pública. Suele ganar el precio más bajo." };
  if (m.startsWith("contratacion directa")) return { corto: "Sin concurso", explica: "La entidad escogió directamente al contratista. La ley lo permite en ciertos casos, como servicios de personas y convenios entre entidades." };
  if (m.startsWith("contratacion regimen especial")) return { corto: "Reglas propias", explica: "La entidad contrata con su propio manual y no con la ley general. Es el caso de los hospitales públicos." };
  return { corto: "No informado", explica: "La entidad no publicó en SECOP cómo escogió al contratista." };
}

/** A quién se contrató. El nombre de una persona no se publica (Ley 1581). */
export function aQuien(c: { persona_natural: number; tipo_de_contrato: string; proveedor: string }): string {
  if (!c.persona_natural) return nombre(c.proveedor) || "Contratista sin nombre en SECOP";
  return c.tipo_de_contrato === "Prestación de servicios" ? "Una persona (nombre protegido por ley)" : "Contratista sin NIT de empresa en SECOP (nombre protegido por ley)";
}

export function fecha(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Palabras de búsqueda sin tildes ni mayúsculas; todas tienen que aparecer. */
export const palabras = (q: string) => q.normalize("NFD").replace(/\p{Mn}/gu, "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 8);

export const PERIODOS = [["30", "Último mes"], ["90", "Últimos 3 meses"], ["180", "Últimos 6 meses"]] as const;
export type Filtros = { q: string; localidad: string; tema: string; dias: number; orden: "recientes" | "valor"; pagina: number };
type SP = Record<string, string | string[] | undefined>;
/** Filtros de la URL: lo que no está en las listas vuelve al valor por defecto. */
export function filtros(sp: SP): Filtros {
  const uno = (k: string) => { const v = sp[k]; return (Array.isArray(v) ? v[0] : v) ?? ""; };
  const de = (lista: readonly string[], v: string) => lista.includes(v) ? v : "";
  return {
    q: uno("q").trim().slice(0, 100), localidad: de(LOCALIDADES, uno("localidad")), tema: de(TEMAS, uno("tema")),
    dias: Number(de(PERIODOS.map(([d]) => d), uno("dias")) || 30), orden: uno("orden") === "valor" ? "valor" : "recientes",
    pagina: Math.min(500, Math.max(1, Math.trunc(Number(uno("pagina"))) || 1)),
  };
}
export function enlace(f: Filtros, cambios: Partial<Filtros> = {}): string {
  const x = { ...f, pagina: 1, ...cambios };
  const u = new URLSearchParams();
  if (x.q) u.set("q", x.q);
  if (x.localidad) u.set("localidad", x.localidad);
  if (x.tema) u.set("tema", x.tema);
  if (x.dias !== 30) u.set("dias", String(x.dias));
  if (x.orden !== "recientes") u.set("orden", x.orden);
  if (x.pagina > 1) u.set("pagina", String(x.pagina));
  const s = u.toString();
  return s ? `/bogota?${s}` : "/bogota";
}
