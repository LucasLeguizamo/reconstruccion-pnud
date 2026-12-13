// Render HTML → MP4 con la CLI de HyperFrames (pnpm dlx hyperframes render), en un directorio temporal por píldora.
// ponytail: los MP4 van a web/public/pildoras/ (ignorado por git) y Next los sirve en /pildoras/<id>.mp4. Sirve en
// local y en un servidor con disco. Producción en Vercel (sin disco persistente ni Chrome): renderizar en el script
// o con `hyperframes cloud render`, subir el MP4 a Vercel Blob y guardar su URL en `pildoras.mp4` (la columna ya es
// una ruta servible, local o absoluta). PILDORAS_DIR / PILDORAS_URL cambian destino y prefijo sin tocar código.
import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const ejecutar = promisify(execFile);
const WEB = process.cwd(); // import.meta.dirname no existe dentro del bundle de Next; el servidor corre desde web/
export const DIR_MP4 = process.env.PILDORAS_DIR ?? join(WEB, "public", "pildoras");
const PREFIJO = process.env.PILDORAS_URL ?? "/pildoras";
// ponytail: versión fijada de la CLI (la misma con que se probó la plantilla) y tope de tiempo del proceso de render.
const HYPERFRAMES = "hyperframes@0.10.40";
const TOPE_MS = 5 * 60_000;

export type Renderizador = (html: string, id: string) => Promise<string>;

// En una función de Vercel no hay Chrome ni `pnpm dlx`, y el disco (salvo /tmp) es de solo lectura y no persiste:
// el render no puede correr ahí. Se avisa ANTES de gastar la llamada a Claude. Devuelve null si se puede renderizar.
export const renderNoDisponible = (env: Record<string, string | undefined> = process.env): string | null =>
  env.VERCEL ? "en Vercel no se renderizan MP4 (sin Chrome ni disco persistente): generá la píldora con `pnpm pildoras` en un equipo con disco y subí el MP4 (ADR 0031)" : null;

export const renderizarMp4: Renderizador = async (html, id) => {
  const no = renderNoDisponible();
  if (no) throw new Error(no);
  if (!/^[\w-]{1,80}$/.test(id)) throw new Error(`id de píldora inválido: ${id}`);
  const dir = await mkdtemp(join(tmpdir(), "pildora-"));
  try {
    await writeFile(join(dir, "index.html"), html);
    await writeFile(join(dir, "hyperframes.json"), JSON.stringify({ paths: { assets: "assets" } }));
    const salida = join(dir, "salida.mp4");
    await ejecutar("pnpm", ["dlx", "--allow-build=esbuild", HYPERFRAMES, "render", "--quality", "looks", "-o", salida], { cwd: dir, timeout: TOPE_MS, maxBuffer: 16 * 1024 * 1024 });
    if (!(await stat(salida)).size) throw new Error("HyperFrames produjo un MP4 vacío");
    await mkdir(DIR_MP4, { recursive: true });
    await copyFile(salida, join(DIR_MP4, `${id}.mp4`));
    return `${PREFIJO}/${id}.mp4`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};
