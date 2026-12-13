// Compra similar (Caso 2, PARAMETROS §25): alerta sin bloqueo. Función pura y explicable: cada puntaje trae su desglose.
// Objeto: coseno del embedding del catálogo si las dos compras lo traen; si no, coseno de trigramas de caracteres
// (determinista, sin modelo). Todos los umbrales y pesos llegan en `prm`, ninguno vive aquí.

export type PrmSim = {
  sim_ventana_dias: number; sim_alerta_media: number; sim_alerta_alta: number;
  sim_peso_unspsc: number; sim_peso_objeto: number; sim_peso_items: number;
  sim_fracc_ventana_dias: number; sim_fracc_min_compras: number;
  fracc_umbral_cop: number; fracc_banda_debajo: number;
};

export type Compra = {
  id: string; entidad: string; municipio_dane: string; unspsc: string; objeto: string; items: string[];
  monto: number; fecha: string; // YYYY-MM-DD
  proveedor_nit: string; embedding?: number[];
  // Contrato SECOP de la misma entidad: SECOP registra la sede, no el lugar de ejecución, así que no se filtra por zona.
  fuente?: "SECOP"; url?: string;
};

// Cómo clasifica el validador una compra similar (Caso 2). Complementaria cierra la alerta; posible duplicidad la escala.
export const MARCAS_SIMILAR = { COMPLEMENTARIA: "compra complementaria justificada", POSIBLE_DUPLICIDAD: "posible duplicidad: queda abierta para revisión" } as const;
export type MarcaSimilar = keyof typeof MARCAS_SIMILAR;

export type Comparacion = {
  compra: Compra; puntaje: number; nivel: "MEDIA" | "ALTA";
  unspsc: number; objeto: number; items: number; metodo_objeto: "embedding" | "trigramas"; explicacion: string;
};

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");
export const normalizar = (t: string) => sinTildes(t.toLowerCase()).replace(/[^a-z0-9ñ ]+/g, " ").replace(/\s+/g, " ").trim();

export function trigramas(t: string): Map<string, number> {
  const s = ` ${normalizar(t)} `;
  const m = new Map<string, number>();
  for (let i = 0; i + 3 <= s.length; i++) m.set(s.slice(i, i + 3), (m.get(s.slice(i, i + 3)) ?? 0) + 1);
  return m;
}

export function cosenoTexto(a: string, b: string): number {
  const x = trigramas(a), y = trigramas(b);
  let dot = 0, nx = 0, ny = 0;
  for (const [k, v] of x) { nx += v * v; dot += v * (y.get(k) ?? 0); }
  for (const v of y.values()) ny += v * v;
  return nx && ny ? dot / Math.sqrt(nx * ny) : 0;
}

export function coseno(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return na && nb ? Math.max(0, dot / Math.sqrt(na * nb)) : 0;
}

// UNSPSC de 8 dígitos: misma clase (6) = 1, misma familia (4) = 0,5, otra cosa = 0.
export function unspscIgual(a: string, b: string): number {
  const x = a.replace(/\D/g, ""), y = b.replace(/\D/g, "");
  if (x.length < 4 || y.length < 4) return 0;
  if (x.slice(0, 6) === y.slice(0, 6) && x.length >= 6 && y.length >= 6) return 1;
  return x.slice(0, 4) === y.slice(0, 4) ? 0.5 : 0;
}

export function jaccard(a: string[], b: string[]): number {
  const x = new Set(a), y = new Set(b);
  if (!x.size && !y.size) return 0;
  let inter = 0;
  for (const v of x) if (y.has(v)) inter++;
  return inter / (x.size + y.size - inter);
}

const dias = (desde: string, hasta: string) => (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
const pct = (x: number) => `${Math.round(100 * x)} %`;
const cop = (n: number) => "$" + Math.round(n).toLocaleString("es-CO");

export function puntaje(a: Compra, b: Compra, prm: PrmSim) {
  const u = unspscIgual(a.unspsc, b.unspsc);
  const conEmb = !!a.embedding?.length && a.embedding.length === b.embedding?.length;
  const o = conEmb ? coseno(a.embedding!, b.embedding!) : cosenoTexto(a.objeto, b.objeto);
  const i = jaccard(a.items, b.items);
  // Un criterio que alguna de las dos compras no trae (p. ej. un proyecto sin UNSPSC ni ítems) no cuenta como 0:
  // su peso se reparte entre los criterios presentes.
  const conU = !!a.unspsc && !!b.unspsc, conI = a.items.length > 0 && b.items.length > 0;
  const pu = conU ? prm.sim_peso_unspsc : 0, pi = conI ? prm.sim_peso_items : 0, suma = pu + prm.sim_peso_objeto + pi;
  const total = Math.round((100 * (pu * u + prm.sim_peso_objeto * o + pi * i)) / suma);
  const partes = [
    conU && `UNSPSC ${u === 1 ? "misma clase" : u === 0.5 ? "misma familia" : "distinto"} (${pct(u)} × ${prm.sim_peso_unspsc})`,
    `objeto ${pct(o)} por ${conEmb ? "embedding" : "trigramas"} (× ${prm.sim_peso_objeto})`,
    conI && `ítems iguales ${pct(i)} (× ${prm.sim_peso_items})`,
  ].filter(Boolean);
  return {
    puntaje: Math.min(100, Math.max(0, total)), unspsc: u, objeto: o, items: i,
    metodo_objeto: conEmb ? "embedding" as const : "trigramas" as const,
    explicacion: `${partes.join(" · ")}${suma < 0.999 || suma > 1.001 ? ` ÷ ${suma.toLocaleString("es-CO", { maximumFractionDigits: 2 })}` : ""} = ${total}/100`,
  };
}

// Compras de la misma entidad y zona dentro de la ventana con puntaje ≥ sim_alerta_media, de mayor a menor.
export function comprasSimilares(nueva: Compra, historial: Compra[], prm: PrmSim): Comparacion[] {
  return historial
    .filter((c) => c.id !== nueva.id && c.entidad === nueva.entidad && (c.fuente === "SECOP" || c.municipio_dane === nueva.municipio_dane))
    .filter((c) => { const d = dias(c.fecha, nueva.fecha); return d >= 0 && d <= prm.sim_ventana_dias; })
    .map((c) => ({ compra: c, ...puntaje(nueva, c, prm) }))
    .filter((r) => r.puntaje >= prm.sim_alerta_media)
    .map((r) => ({ ...r, nivel: r.puntaje >= prm.sim_alerta_alta ? "ALTA" as const : "MEDIA" as const }))
    .sort((a, b) => b.puntaje - a.puntaje || a.compra.id.localeCompare(b.compra.id));
}

// Fraccionamiento: ≥ sim_fracc_min_compras compras similares del mismo proveedor (la nueva incluida) en
// sim_fracc_ventana_dias, cada una justo por debajo de fracc_umbral_cop y con suma por encima.
export function fraccionamiento(nueva: Compra, historial: Compra[], prm: PrmSim): { compras: Compra[]; suma: number; detalle: string } | null {
  const piso = prm.fracc_umbral_cop * (1 - prm.fracc_banda_debajo);
  const enBanda = (c: Compra) => c.monto >= piso && c.monto < prm.fracc_umbral_cop;
  if (!enBanda(nueva)) return null;
  const grupo = [nueva, ...historial.filter((c) => c.id !== nueva.id && c.proveedor_nit === nueva.proveedor_nit && enBanda(c)
    && dias(c.fecha, nueva.fecha) >= 0 && dias(c.fecha, nueva.fecha) <= prm.sim_fracc_ventana_dias
    && puntaje(nueva, c, prm).puntaje >= prm.sim_alerta_media)];
  const suma = grupo.reduce((a, c) => a + c.monto, 0);
  if (grupo.length < prm.sim_fracc_min_compras || suma <= prm.fracc_umbral_cop) return null;
  return {
    compras: grupo, suma,
    detalle: `${grupo.length} compras similares a ${nueva.proveedor_nit} en ${prm.sim_fracc_ventana_dias} días, cada una entre ` +
      `${cop(piso)} y ${cop(prm.fracc_umbral_cop)}; suman ${cop(suma)} > ${cop(prm.fracc_umbral_cop)} (posible fraccionamiento)`,
  };
}
