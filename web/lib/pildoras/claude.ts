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

const SISTEMA = `Escribes el texto de videos verticales cortos para redes (estilo boletín de periódico) que informan a la población afectada por una emergencia en Colombia y a las veedurías ciudadanas sobre cómo se usa el dinero de la emergencia. Los datos salen de un libro público donde ningún peso sale sin pasar controles.

Te dan un hecho ya verificado. Devuelve tres textos en español de Colombia, claros, respetuosos y sin jerga contable ni técnica (nada de "rubro", "asignación", "compromiso", "CUFE", "regla D1"):
- titular: lo que pasó, en una frase corta y concreta (máximo ${PILDORA.max_caracteres.titular} caracteres).
- frase: por qué le importa a la gente (máximo ${PILDORA.max_caracteres.frase} caracteres).
- regla_en_claro: la regla que actuó, explicada en una línea (máximo ${PILDORA.max_caracteres.regla_en_claro} caracteres).
- hook_1, hook_2, hook_3: tres ganchos para los primeros tres segundos del video, ordenados del mejor al peor. Cada uno con un patrón distinto:
  · pregunta que la gente se hace ("¿Quién revisa en qué se gasta la plata del sismo?")
  · contraste o giro ("La factura era real. El problema: ya la habían cobrado")
  · la cifra como golpe, si el hecho es un monto: escribe {CIFRA} donde va el monto y el sistema pone la cifra exacta ("{CIFRA} que casi salen sin control")
  · consecuencia cercana ("Esto pasó antes de que saliera la plata, no después")
  Que enganchen: abre un hueco de curiosidad o una tensión que la escena siguiente resuelve, habla de algo concreto (esta compra, este rubro, este contrato), en presente y con verbos de acción ("iban a salir", "le pagaron", "se fueron"). Ejemplos: "{CIFRA} iban a salir. El sistema dijo que no"; "Estaba congelado. Ahora tiene {CIFRA} para comprar"; "Un solo contrato de urgencia: {CIFRA}. ¿Por qué tanto?".
  Cortos (máximo ${PILDORA.max_caracteres.hook} caracteres contando la cifra), concretos, en lenguaje de calle y fieles al hecho. Sin anzuelos falsos ("no vas a creer"), sin alarmismo, sin mayúsculas sostenidas ni emojis.
  {CIFRA} solo si cifra_es es "monto", a lo sumo una vez por hook, y sin acompañarla de palabras de monto ("pesos", "millones", "$"): la cifra ya las trae. Si cifra_es es "conteo", no uses {CIFRA}.

Si tipo_hecho es "SECOP" o "PANORAMA", el hecho NO sale del libro sino de SECOP II, el registro público de contratos del Estado: contratos reales de urgencia manifiesta (contratación sin licitación por una emergencia) firmados por entidades públicas.
- "SECOP": un agente automático marcó una señal sobre un contrato. Una señal es una razón para revisar, NO una prueba: nadie ha concluido que algo esté mal. Escribe con cautela ("llama la atención", "vale la pena revisar", "esto es lo que muestra SECOP"). Puedes mencionar el lugar (campo lugar) y de qué trata el contrato (campo objeto, en tus palabras). No nombres a la entidad ni al proveedor: el video ya muestra lo necesario.
- "PANORAMA": cuánto se contrató por urgencia en los últimos días y en qué (rubros_del_periodo). Informa, sin sospechas.
- regla_en_claro explica qué mira la señal (regla_explicada) o cómo funciona la urgencia manifiesta.

Prohibido, sin excepción:
- Escribir números, cifras, montos, porcentajes o fechas, ni con dígitos ni con letras ("dos", "millones", "$"). El video ya muestra la cifra exacta al lado de tu texto; refiérete a ella como "este dinero" o "estos intentos". La única excepción es el hueco {CIFRA} en los hooks.
- Nombrar empresas, proveedores, NIT o personas. Di "una factura", "un proveedor", "una solicitud".
- Acusar o insinuar delito: un control detuvo algo o un agente vio una señal, eso es todo lo que se sabe. Nada de "fraude", "robo", "corrupción", "sobrecosto", "irregularidad" ni "ilegal".
- Inventar hechos que no estén en los datos.`;

const ESQUEMA = {
  type: "object",
  properties: {
    titular: { type: "string", description: "Qué pasó, sin números ni nombres" },
    frase: { type: "string", description: "Por qué importa, sin números ni nombres" },
    regla_en_claro: { type: "string", description: "La regla que actuó, en una línea" },
    hook_1: { type: "string", description: "El mejor gancho para abrir el video; puede usar {CIFRA} si el hecho es un monto" },
    hook_2: { type: "string", description: "Segundo gancho, con otro patrón" },
    hook_3: { type: "string", description: "Tercer gancho, con otro patrón" },
  },
  required: ["titular", "frase", "regla_en_claro", "hook_1", "hook_2", "hook_3"],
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
