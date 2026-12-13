// Búsqueda de prensa sobre un hallazgo (PARAMETROS §27): Claude con la herramienta de búsqueda web lee medios y
// devuelve noticias clasificadas. Solo se aceptan URLs que aparecieron en los resultados de la búsqueda (no las que
// el modelo «recuerde»); lo demás se descarta. El Buscador es una interfaz para que los tests no usen red.
import Anthropic from "@anthropic-ai/sdk";
import { SinCredencial } from "../pildoras/claude.ts";
import { PILDORA } from "../pildoras/config.ts";

export const RELACIONES = ["MISMO_HECHO", "MISMO_CONTRATISTA", "CONTEXTO"] as const;
export type RelacionNoticia = (typeof RELACIONES)[number];
export type Noticia = { titulo: string; url: string; medio: string; fecha: string; resumen: string; relacion: RelacionNoticia };
export type Resultado = { noticias: Noticia[]; conclusion: string; relacion: "RESPALDA" | "CONTEXTO" | "SIN_NOTICIAS"; descartadas: number };

// Lo que se le cuenta al buscador: hechos públicos del libro, sin personas naturales ni texto libre de ciudadanos.
export type Hallazgo = {
  origen: "RECHAZO" | "ALERTA" | "REPORTE"; origen_id: string; emergencia: string; municipio: string; rubro: string;
  que_paso: string; regla: string; contratista: string; nit: string; fecha: string; monto: number;
};

export type Buscador = { modelo: string; buscar(h: Hallazgo, p: { busquedas_max: number; noticias_dias: number }): Promise<Resultado> };

const url = (u: string) => {
  try {
    const x = new URL(u);
    return /^https?:$/.test(x.protocol) && x.hostname ? `${x.hostname.replace(/^www\./, "")}${x.pathname.replace(/\/$/, "")}` : "";
  } catch { return ""; }
};

// Puro: deja solo noticias con URL vista en la búsqueda y relación válida, sin repetir, y decide si respaldan el hallazgo.
export function depurar(propuestas: unknown, vistas: string[], conclusion: string): Resultado {
  const vistos = new Set(vistas.map(url).filter(Boolean));
  const lista = Array.isArray(propuestas) ? propuestas : [];
  const noticias: Noticia[] = [];
  const ya = new Set<string>();
  for (const x of lista as Partial<Noticia>[]) {
    const u = url(String(x?.url ?? ""));
    if (!u || !vistos.has(u) || ya.has(u) || !RELACIONES.includes(x.relacion as RelacionNoticia)) continue;
    ya.add(u);
    noticias.push({ titulo: String(x.titulo ?? "").slice(0, 200), url: String(x.url), medio: String(x.medio ?? "").slice(0, 80),
      fecha: String(x.fecha ?? "").slice(0, 10), resumen: String(x.resumen ?? "").slice(0, 400), relacion: x.relacion as RelacionNoticia });
  }
  const relacion = noticias.some((n) => n.relacion !== "CONTEXTO") ? "RESPALDA" : noticias.length ? "CONTEXTO" : "SIN_NOTICIAS";
  return { noticias, conclusion: conclusion.slice(0, 600), relacion, descartadas: lista.length - noticias.length };
}

const SISTEMA = `Eres un documentalista de una veeduría del gasto de emergencias en Colombia. Te dan un hallazgo objetivo del control previo (un control detuvo o marcó algo). Busca en la web noticias de medios de comunicación colombianos (prensa nacional o regional, no redes sociales ni blogs) que hablen del mismo contratista, del mismo contrato u obra, o de irregularidades en el gasto de la misma emergencia en el mismo municipio.

Clasifica cada noticia:
- MISMO_HECHO: habla de este contrato, obra o factura, o de una irregularidad compatible con el hallazgo y con el mismo contratista.
- MISMO_CONTRATISTA: habla del mismo contratista (por nombre o NIT) por otra irregularidad, sanción o investigación.
- CONTEXTO: habla de la emergencia o del gasto en el municipio, sin relación directa con el contratista.

Reglas:
- Solo noticias que encontraste con la herramienta de búsqueda, con su URL exacta. Nunca inventes ni completes URLs.
- Lenguaje neutral y de hechos: «la noticia informa que…». Nunca «corrupto», «ladrón» ni conclusiones de culpa.
- No incluyas datos personales de personas naturales sin cargo público.
- Si no hay noticias relevantes, devuelve la lista vacía. Es mejor vacía que forzada.`;

const ESQUEMA = {
  type: "object",
  properties: {
    noticias: {
      type: "array",
      items: {
        type: "object",
        properties: {
          titulo: { type: "string" }, url: { type: "string" }, medio: { type: "string" },
          fecha: { type: "string", description: "AAAA-MM-DD de publicación, o vacío" },
          resumen: { type: "string", description: "Qué informa la noticia, en una o dos frases neutrales" },
          relacion: { type: "string", enum: [...RELACIONES] },
        },
        required: ["titulo", "url", "medio", "fecha", "resumen", "relacion"],
        additionalProperties: false,
      },
    },
    conclusion: { type: "string", description: "Una frase: qué dice la prensa sobre este hallazgo, o que no hay noticias" },
  },
  required: ["noticias", "conclusion"],
  additionalProperties: false,
} as const;

export function buscadorClaude(cliente?: Anthropic): Buscador {
  if (!cliente && !process.env.ANTHROPIC_API_KEY)
    throw new SinCredencial("Falta ANTHROPIC_API_KEY en el .env de la raíz: el vigía de prensa busca noticias con Claude. Agregala y reiniciá el servidor.");
  const c = cliente ?? new Anthropic();
  return {
    modelo: PILDORA.modelo,
    async buscar(h, p) {
      const desde = new Date(Date.now() - p.noticias_dias * 86_400_000).toISOString().slice(0, 10);
      const mensajes: Anthropic.Beta.BetaMessageParam[] = [{ role: "user",
        content: `Hallazgo (JSON). Busca noticias publicadas desde ${desde}:\n${JSON.stringify(h, null, 2)}` }];
      const vistas: string[] = [];
      let texto = "";
      // La búsqueda puede pausar el turno (pause_turn): se reenvía tal cual hasta que termine.
      for (let vuelta = 0; vuelta < 4; vuelta++) {
        const r = await c.beta.messages.create({
          model: PILDORA.modelo,
          max_tokens: 4096,
          system: SISTEMA,
          messages: mensajes,
          tools: [{ type: "web_search_20260209", name: "web_search", max_uses: p.busquedas_max, user_location: { type: "approximate", country: "CO" } }],
          output_config: { effort: "low", format: { type: "json_schema", schema: ESQUEMA } },
        });
        for (const b of r.content) {
          if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const x of b.content) vistas.push(x.url);
          if (b.type === "text") texto += b.text;
        }
        if (r.stop_reason === "refusal") throw new Error("Claude declinó la búsqueda");
        if (r.stop_reason !== "pause_turn") break;
        mensajes.push({ role: "assistant", content: r.content as Anthropic.Beta.BetaContentBlockParam[] });
        texto = "";
      }
      let json: { noticias?: unknown; conclusion?: string };
      try { json = JSON.parse(texto.slice(texto.indexOf("{"), texto.lastIndexOf("}") + 1)); } catch { throw new Error("el buscador no devolvió el JSON esperado"); }
      return depurar(json.noticias, vistas, String(json.conclusion ?? ""));
    },
  };
}
