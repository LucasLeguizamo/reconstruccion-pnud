// Render HTML → MP4 con la CLI de HyperFrames (pnpm dlx hyperframes render), en un directorio temporal por píldora.
// ponytail: los MP4 van a web/public/pildoras/ (ignorado por git) y Next los sirve en /pildoras/<id>.mp4. Sirve en
// local y en un servidor con disco. Producción en Vercel (sin disco persistente ni Chrome): renderizar en el script
// o con `hyperframes cloud render`, subir el MP4 a Vercel Blob y guardar su URL en `pildoras.mp4` (la columna ya es
// una ruta servible, local o absoluta). PILDORAS_DIR / PILDORAS_URL cambian destino y prefijo sin tocar código.
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);
const WEB = process.cwd(); // import.meta.dirname no existe dentro del bundle de Next; el servidor corre desde web/
// turbopackIgnore: es un destino de escritura; sin esto el trazado mete public/ (≈300 MB de MP4) en cada función.
export const DIR_MP4 = process.env.PILDORAS_DIR ?? join(/*turbopackIgnore: true*/ WEB, "public", "pildoras");
const PREFIJO = process.env.PILDORAS_URL ?? "/pildoras";
// ponytail: versión fijada de la CLI (la misma con que se probó la plantilla) y tope de tiempo del proceso de render.
const HYPERFRAMES = "hyperframes@0.10.40";
const TOPE_MS = 5 * 60_000;

// Adjuntos: archivos que la plantilla referencia en ./assets/ (la voz en off, ADR 0036).
export type Adjunto = { nombre: string; datos: Uint8Array };
export type Renderizador = (html: string, id: string, adjuntos?: Adjunto[]) => Promise<string>;

// En una función de Vercel no hay Chrome ni `pnpm dlx`, y el disco (salvo /tmp) es de solo lectura y no persiste:
// el render no puede correr ahí. Se avisa ANTES de gastar la llamada a Claude. Devuelve null si se puede renderizar.
export const renderNoDisponible = (env: Record<string, string | undefined> = process.env): string | null =>
  env.VERCEL ? "en Vercel no se renderizan MP4 (sin Chrome ni disco persistente): generá la píldora con `pnpm pildoras` en un equipo con disco y subí el MP4 (ADR 0031)" : null;

export const renderizarMp4: Renderizador = async (html, id, adjuntos = []) => {
  const no = renderNoDisponible();
  if (no) throw new Error(no);
  if (!/^[\w-]{1,80}$/.test(id)) throw new Error(`id de píldora inválido: ${id}`);
  await mp4DesdeHtml(html, join(/*turbopackIgnore: true*/ DIR_MP4, `${id}.mp4`), adjuntos);
  return `${PREFIJO}/${id}.mp4`;
};

/** Graba la página de una píldora como MP4 en `destino` (ruta absoluta). Lo usan renderizarMp4 y el modo --prueba. */
export async function mp4DesdeHtml(html: string, destino: string, adjuntos: Adjunto[] = []) {
  const dir = await mkdtemp(join(tmpdir(), "pildora-"));
  try {
    await writeFile(join(dir, "index.html"), html);
    if (adjuntos.length) await mkdir(join(dir, "assets"), { recursive: true });
    for (const a of adjuntos) {
      if (!/^[\w.-]{1,80}$/.test(a.nombre) || a.nombre.startsWith(".")) throw new Error(`nombre de adjunto inválido: ${a.nombre}`);
      await writeFile(join(dir, "assets", a.nombre), a.datos);
    }
    await writeFile(join(dir, "hyperframes.json"), JSON.stringify({ paths: { assets: "assets" } }));
    const salida = join(dir, "salida.mp4");
    await ejecutar("pnpm", ["dlx", "--allow-build=esbuild", HYPERFRAMES, "render", "--quality", "looks", "-o", salida], { cwd: dir, timeout: TOPE_MS, maxBuffer: 16 * 1024 * 1024 });
    if (!(await stat(salida)).size) throw new Error("HyperFrames produjo un MP4 vacío");
    await mkdir(dirname(destino), { recursive: true });
    await copyFile(salida, destino);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {}); // Windows: Chrome puede tardar en soltar la carpeta
  }
}
