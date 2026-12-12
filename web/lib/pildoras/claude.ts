// Claude redacta, no calcula. Recibe solo `EntradaClaude` (sin cifras ni nombres; ver hechos.ts) y devuelve JSON con
// titular, frase y regla_en_claro por salida estructurada. Las cifras las pone la plantilla; verificar.ts rechaza
// cualquier número o nombre que Claude agregue.
// El Redactor es una interfaz para que los tests inyecten un cliente falso (sin red ni credenciales).
import Anthropic from "@anthropic-ai/sdk";
import { PILDORA } from "./config.ts";
import type { EntradaClaude } from "./hechos.ts";
import { leerTexto, type TextoClaude } from "./verificar.ts";

export type Redactor = { modelo: string; redactar(e: EntradaClaude): Promise<TextoClaude> };

export class SinCredencial extends Error {}

const SISTEMA = `Escribes el texto de videos verticales de ${PILDORA.duracion_s} segundos, sin sonido, que informan a la población afectada por una emergencia en Colombia y a las veedurías ciudadanas sobre cómo se usa el dinero de la emergencia. Los datos salen de un libro público donde ningún peso sale sin pasar controles.

Te dan un hecho ya verificado. Devuelve tres textos en español de Colombia, claros, respetuosos y sin jerga contable ni técnica (nada de "rubro", "asignación", "compromiso", "CUFE", "regla D1"):
- titular: lo que pasó, en una frase corta y concreta (máximo ${PILDORA.max_caracteres.titular} caracteres).
- frase: por qué le importa a la gente (máximo ${PILDORA.max_caracteres.frase} caracteres).
- regla_en_claro: la regla que actuó, explicada en una línea (máximo ${PILDORA.max_caracteres.regla_en_claro} caracteres).

Prohibido, sin excepción:
- Escribir números, cifras, montos, porcentajes o fechas, ni con dígitos ni con letras ("dos", "millones", "$"). El video ya muestra la cifra exacta al lado de tu texto; refiérete a ella como "este dinero" o "estos intentos".
- Nombrar empresas, proveedores, NIT o personas. Di "una factura", "un proveedor", "una solicitud".
- Acusar o insinuar delito: un control detuvo algo, eso es todo lo que se sabe.
- Inventar hechos que no estén en los datos.`;

const ESQUEMA = {
  type: "object",
  properties: {
    titular: { type: "string", description: "Qué pasó, sin números ni nombres" },
    frase: { type: "string", description: "Por qué importa, sin números ni nombres" },
    regla_en_claro: { type: "string", description: "La regla que actuó, en una línea" },
  },
  required: ["titular", "frase", "regla_en_claro"],
  additionalProperties: false,
} as const;

export function redactorClaude(cliente?: Anthropic): Redactor {
  if (!cliente && !process.env.ANTHROPIC_API_KEY)
    throw new SinCredencial(
      "Falta ANTHROPIC_API_KEY en el entorno: las píldoras las redacta Claude. Agregala al .env de la raíz " +
      "(ANTHROPIC_API_KEY=sk-ant-...) y reiniciá el servidor o el script. Ver README, sección «Píldoras».",
    );
  const c = cliente ?? new Anthropic();
  return {
    modelo: PILDORA.modelo,
    async redactar(entrada) {
      const r = await c.beta.messages.create({
        model: PILDORA.modelo,
        max_tokens: PILDORA.max_tokens,
        system: SISTEMA,
        messages: [{ role: "user", content: `Hecho verificado (JSON):\n${JSON.stringify(entrada, null, 2)}` }],
        output_config: { effort: PILDORA.esfuerzo, format: { type: "json_schema", schema: ESQUEMA } },
        // Si un clasificador de seguridad declina, el API reintenta con el modelo de respaldo por defecto.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      });
      if (r.stop_reason === "refusal") throw new Error(`Claude declinó redactar la píldora (${r.stop_details?.category ?? "sin categoría"})`);
      if (r.stop_reason === "max_tokens") throw new Error("la respuesta de Claude quedó cortada (max_tokens)");
      const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      try {
        return leerTexto(JSON.parse(texto));
      } catch {
        throw new Error("Claude no devolvió el JSON esperado");
      }
    },
  };
}
