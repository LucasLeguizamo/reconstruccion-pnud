// Segunda lectura con Claude de RUT y Cámara de Comercio. Solo corre si hay ANTHROPIC_API_KEY y nunca reemplaza lo que
// las reglas ya leyeron: completa campos descriptivos vacíos y agrega terceros cuyo documento aparece literal en el texto.
// NIT y fechas de Claude se descartan si no están escritos tal cual en los anexos (PARAMETROS §10).
import Anthropic from "@anthropic-ai/sdk";
import { PILDORA } from "../pildoras/config.ts";
import { faltantes, leerFecha, soloDigitos, type Ficha, type Tercero } from "./extraccion.ts";

const ESQUEMA = {
  type: "object",
  properties: {
    razon_social: { type: "string" },
    nit: { type: "string", description: "Solo dígitos, sin dígito de verificación" },
    fecha_constitucion: { type: "string", description: "Tal como aparece escrita en el documento" },
    actividad: { type: "string" },
    municipio: { type: "string" },
    direccion: { type: "string" },
    terceros: {
      type: "array",
      items: {
        type: "object",
        properties: {
          rol: { type: "string", description: "Representante legal, Representante legal suplente, Socio, Junta directiva, Revisor fiscal u otro cargo" },
          nombre: { type: "string" },
          tipo_documento: { type: "string", enum: ["CC", "CE", "PA", "NIT"] },
          documento: { type: "string", description: "Número tal como aparece" },
        },
        required: ["rol", "nombre", "tipo_documento", "documento"],
        additionalProperties: false,
      },
    },
  },
  required: ["razon_social", "nit", "fecha_constitucion", "actividad", "municipio", "direccion", "terceros"],
  additionalProperties: false,
} as const;

type Lectura = { razon_social: string; nit: string; fecha_constitucion: string; actividad: string; municipio: string; direccion: string; terceros: Tercero[] };

export const claudeDisponible = () => !!process.env.ANTHROPIC_API_KEY;

export async function completarConClaude(f: Ficha, textoRut: string, textoCamara: string): Promise<Ficha> {
  if (!claudeDisponible() || (!textoRut && !textoCamara)) return f;
  const c = new Anthropic();
  const r = await c.beta.messages.create({
    model: PILDORA.modelo,
    max_tokens: 2048,
    system: "Lees el RUT (DIAN) y el certificado de existencia y representación legal (Cámara de Comercio) de una empresa colombiana. Devuelve solo lo que está escrito en los documentos; si un dato no aparece, deja el texto vacío. Incluye en terceros a todas las personas naturales o jurídicas vinculadas: representantes legales y suplentes, socios o accionistas, miembros de junta directiva y revisor fiscal.",
    messages: [{ role: "user", content: `RUT:\n${textoRut.slice(0, 20000)}\n\nCÁMARA DE COMERCIO:\n${textoCamara.slice(0, 40000)}` }],
    output_config: { format: { type: "json_schema", schema: ESQUEMA } },
  });
  const texto = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  let l: Lectura;
  try { l = JSON.parse(texto) as Lectura; } catch { return f; }

  const fuente = soloDigitos(`${textoRut}\n${textoCamara}`);
  const literal = (digitos: string) => digitos.length >= 5 && fuente.includes(digitos);
  const n: Ficha = { ...f, metodo: "REGLAS+CLAUDE", terceros: [...f.terceros] };
  if (!n.razon_social && l.razon_social) n.razon_social = l.razon_social.trim();
  if (!n.actividad && l.actividad) n.actividad = l.actividad.trim();
  if (!n.municipio && l.municipio) n.municipio = l.municipio.trim();
  if (!n.direccion && l.direccion) n.direccion = l.direccion.trim();
  if (!n.nit && literal(soloDigitos(l.nit))) n.nit = soloDigitos(l.nit);
  const fecha = leerFecha(l.fecha_constitucion);
  if (!n.fecha_constitucion && fecha && `${textoRut}\n${textoCamara}`.includes(l.fecha_constitucion.trim())) {
    n.fecha_constitucion = fecha;
    n.fuente_fecha = "Constitución (lectura asistida)";
  }
  const ya = new Set(n.terceros.map((t) => t.documento));
  for (const t of l.terceros) {
    const d = soloDigitos(t.documento);
    if (!ya.has(d) && literal(d)) { n.terceros.push({ ...t, documento: d }); ya.add(d); }
  }
  n.faltan = faltantes(n);
  return n;
}
