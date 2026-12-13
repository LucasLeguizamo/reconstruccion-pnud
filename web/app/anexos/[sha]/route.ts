// Anexos del registro de empresas (RUT y Cámara de Comercio) y documentos de proyectos: los ve la empresa dueña y las
// entidades revisoras. Evidencia de reportes ciudadanos: solo las entidades revisoras (el público ve el hallazgo, no el archivo).
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { q } from "@/lib/ch.ts";
import { usuarioActual } from "@/lib/sesion.ts";
import { ROLES_REVISORES } from "@/lib/empresas/lectura.ts";

const SEGUROS = /^(image\/(jpeg|png|webp|heic|heif)|video\/(mp4|quicktime|webm)|application\/pdf)$/;

export async function GET(_: Request, { params }: { params: Promise<{ sha: string }> }) {
  const { sha } = await params;
  if (!/^[a-f0-9]{64}$/.test(sha)) return new Response("No encontrado", { status: 404 });
  const u = await usuarioActual();
  if (!u) return new Response("Ingresa para ver este anexo", { status: 401 });
  const revisor = u.roles.some((r) => (ROLES_REVISORES as readonly string[]).includes(r.rol));
  const [d] = await q<{ usuario_id: string }>(
    `SELECT usuario_id FROM empresas_registro FINAL WHERE rut_sha256 = {s:String} OR camara_sha256 = {s:String}
     UNION ALL SELECT contratista AS usuario_id FROM proyectos FINAL WHERE documento_sha256 = {s:String} LIMIT 1`, { s: sha });
  if (!d) {
    const [r] = await q<{ tipo: string }>(`SELECT evidencia_tipo AS tipo FROM reportes_ciudadanos WHERE evidencia_sha256 = {s:String} LIMIT 1`, { s: sha });
    if (!r) return new Response("No encontrado", { status: 404 });
    if (!revisor) return new Response("No tienes acceso a esta evidencia", { status: 403 });
    try {
      const archivo = await readFile(join(process.cwd(), "..", ".anexos", `${sha}.evidencia`));
      const seguro = SEGUROS.test(r.tipo);
      return new Response(archivo, { headers: { "Content-Type": seguro ? r.tipo : "application/octet-stream", "Content-Disposition": seguro ? "inline" : "attachment",
        "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
    } catch {
      return new Response("El archivo no está disponible", { status: 404 });
    }
  }
  if (!revisor && d.usuario_id !== u.id) return new Response("No tienes acceso a este anexo", { status: 403 });
  try {
    const pdf = await readFile(join(process.cwd(), "..", ".anexos", `${sha}.pdf`));
    return new Response(pdf, { headers: { "Content-Type": "application/pdf", "Content-Disposition": "inline", "Cache-Control": "private, no-store" } });
  } catch {
    return new Response("El archivo no está disponible", { status: 404 });
  }
}
