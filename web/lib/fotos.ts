// Foto de referencia de un proyecto o contrato: ilustra el tipo de gasto, no es evidencia de la obra.
const POR_TEXTO: [RegExp, string][] = [
  [/acueduct|tuber|alcantar|\btanques?\b|puente|\bv[ií]as?\b|\bobras?\b|reconstru|rehabilit|muro|placa/i, "/rubros/obra.jpg"],
  [/carrotanque|filtro|agua potable|potabiliz/i, "/rubros/agua.jpg"],
  [/mercado|alimento|kit alimentario|comida|raci[oó]n/i, "/rubros/alimentacion.jpg"],
  [/medicament|brigada|salud|m[eé]dic|vacun/i, "/rubros/salud.jpg"],
  [/carpa|colchonet|albergue|cobija|toldo/i, "/rubros/albergue.jpg"],
  [/transporte|log[ií]stic|bodega|cami[oó]n|flete/i, "/rubros/logistica.jpg"],
];

const POR_RUBRO: Record<string, string> = {
  AGUA: "/rubros/agua.jpg", ALB: "/rubros/albergue.jpg", ALI: "/rubros/alimentacion.jpg", SAL: "/rubros/salud.jpg", LOG: "/rubros/logistica.jpg",
};

export function fotoReferencia(rubro: string, texto = ""): string {
  return POR_TEXTO.find(([re]) => re.test(texto))?.[1] ?? POR_RUBRO[rubro] ?? "/relato-veeduria.jpg";
}
