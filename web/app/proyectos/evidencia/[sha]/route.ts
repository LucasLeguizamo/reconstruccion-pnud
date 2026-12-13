// Foto de evidencia de un hallazgo ciudadano CONFIRMADO, para la ficha pública del proyecto. Se recodifica sin
// metadatos (EXIF, GPS, dispositivo): la foto muestra la obra, no dónde estaba ni con qué teléfono la tomó quien
// reportó. Videos y PDF no se publican; el archivo original lo ven solo las entidades revisoras en /anexos.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import { q } from "@/lib/ch.ts";

export async function GET(_: Request, { params }: { params: Promise<{ sha: string }> }) {
  const { sha } = await params;
  if (!/^[a-f0-9]{64}$/.test(sha)) return new Response("No encontrado", { status: 404 });
  const [r] = await q<{ tipo: string }>(
    `SELECT evidencia_tipo AS tipo FROM reportes_vigentes WHERE evidencia_sha256 = {s:String} AND estado = 'CONFIRMADO' LIMIT 1`, { s: sha });
  if (!r || !r.tipo.startsWith("image/")) return new Response("No encontrado", { status: 404 });
  try {
    const original = await readFile(join(process.cwd(), "..", ".anexos", `${sha}.evidencia`));
    const limpia = await sharp(original).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    return new Response(new Uint8Array(limpia), { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=3600" } });
  } catch {
    return new Response("El archivo no está disponible", { status: 404 });
  }
}
