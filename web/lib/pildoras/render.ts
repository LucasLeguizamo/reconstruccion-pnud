// Render HTML → MP4 con la CLI de HyperFrames (npx hyperframes render), en un directorio temporal por píldora.
// ponytail: los MP4 van a web/public/pildoras/ (ignorado por git) y Next los sirve en /pildoras/<id>.mp4. Sirve en
// local y en un servidor con disco. Producción en Vercel (sin disco persistente ni Chrome): renderizar en el script
// o con `hyperframes cloud render`, subir el MP4 a Vercel Blob y guardar su URL en `pildoras.mp4` (la columna ya es
// una ruta servible, local o absoluta). PILDORAS_DIR / PILDORAS_URL cambian destino y prefijo sin tocar código.
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);
const WEB = process.cwd(); // import.meta.dirname no existe dentro del bundle de Next; el servidor corre desde web/
export const DIR_MP4 = process.env.PILDORAS_DIR ?? join(WEB, "public", "pildoras");
const PREFIJO = process.env.PILDORAS_URL ?? "/pildoras";
// ponytail: versión fijada de la CLI (la misma con que se probó la plantilla) y tope de tiempo del proceso de render.
const HYPERFRAMES = "hyperframes@0.10.40";
const TOPE_MS = 5 * 60_000;

// Adjuntos: archivos que la plantilla referencia en ./assets/ (la voz en off, ADR 0009).
export type Adjunto = { nombre: string; datos: Uint8Array };
export type Renderizador = (html: string, id: string, adjuntos?: Adjunto[]) => Promise<string>;

export const renderizarMp4: Renderizador = async (html, id, adjuntos = []) => {
  if (!/^[\w-]{1,80}$/.test(id)) throw new Error(`id de píldora inválido: ${id}`);
  await mp4DesdeHtml(html, join(DIR_MP4, `${id}.mp4`), adjuntos);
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
    // Windows: npx es npx.cmd y Node solo lo lanza con shell (los argumentos son fijos y la ruta es un temporal propio).
    const win = process.platform === "win32";
    await ejecutar(win ? "npx.cmd" : "npx", ["--yes", HYPERFRAMES, "render", "--quality", "looks", "-o", win ? `"${salida}"` : salida],
      { cwd: dir, timeout: TOPE_MS, maxBuffer: 16 * 1024 * 1024, shell: win });
    if (!(await stat(salida)).size) throw new Error("HyperFrames produjo un MP4 vacío");
    await mkdir(dirname(destino), { recursive: true });
    await copyFile(salida, destino);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {}); // Windows: Chrome puede tardar en soltar la carpeta
  }
}
