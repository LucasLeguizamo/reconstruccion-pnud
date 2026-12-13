// Modo --prueba del vigía (ADR 0009): una ronda con los hechos REALES de la base de la app (solo lectura) que escribe las
// píldoras en OTRA base (por defecto pnud_prueba), para ensayar sin llenar la cola de la app.
//   - Lee eventos, señales de SECOP y resúmenes de PNUD_DB (pnud) con el cliente de solo lectura.
//   - Escribe y lee el historial de píldoras en la base de prueba: lo ya ensayado no se repite.
//   - Variedad: un evento por tipo y una señal por regla, para ver todos los formatos en una sola ronda.
//   - Textos: Claude si hay ANTHROPIC_API_KEY; si no, TEXTOS_FIJOS por tipo (pasan por el mismo verificador). Los fijos
//     no conocen la regla que actuó: sirven para ver el formato, no para publicar.
//   - Video: HTML en public/pildoras/prueba/ (sin FFmpeg). Voz: solo si hay ELEVENLABS_API_KEY.
// Crea la tabla `pildoras` y la vista `pildoras_vigentes` en la base de prueba si no existen (copiadas de db/schema.sql).
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente, q } from "../lib/ch.ts";
import { VIGIA } from "../lib/pildoras/config.ts";
import { candidatosVigia, existenteEn, fuentePublica, type LeerSql } from "../lib/pildoras/fuente.ts";
import { generar, type Deps } from "../lib/pildoras/generar.ts";
import { insertarEstado } from "../lib/pildoras/almacen.ts";
import { ronda, type Informe } from "../lib/pildoras/vigia.ts";
import type { EntradaClaude } from "../lib/pildoras/hechos.ts";
import type { Redactor } from "../lib/pildoras/claude.ts";
import type { TextoClaude } from "../lib/pildoras/verificar.ts";

type Texto = TextoClaude & { hooks: string[] };
const segun = (x: EntradaClaude, conCifra: string[], sinCifra: string[]) => (x.cifra_es === "monto" ? conCifra : sinCifra);

// Sin cifras ni nombres (los pone el código) y sin palabras que acusen: el verificador los revisa como a los de Claude.
export const TEXTOS_FIJOS: Record<string, (x: EntradaClaude) => Texto> = {
  RECHAZO: (x) => ({ titular: "El sistema frenó una compra antes de firmar",
    frase: "La compra no cumplía una de las reglas y se detuvo antes de que saliera la plata.",
    regla_en_claro: "Toda compra pasa por las reglas antes de firmarse, no después.",
    hooks: segun(x, ["{CIFRA} que no salieron: el control los frenó", "¿Qué pasa si una compra no cumple?"], ["¿Qué pasa si una compra no cumple?"]) }),
  SOBREGIRO: (x) => ({ titular: "Un rubro quedó por encima de su tope",
    frase: "Al bajar el presupuesto total, este rubro quedó pasado. Se bloquea hasta que vuelva a cuadrar.",
    regla_en_claro: "Si el total baja, cada rubro se recalcula y el que se pasa se bloquea.",
    hooks: segun(x, ["{CIFRA} por encima del tope de un rubro", "Bajó el presupuesto y un rubro quedó pasado"], ["Bajó el presupuesto y un rubro quedó pasado"]) }),
  DESBLOQUEO: (x) => ({ titular: "Un rubro bloqueado vuelve a tener cupo",
    frase: "Entró presupuesto y el rubro volvió a quedar dentro de su tope: ya puede comprar otra vez.",
    regla_en_claro: "Un rubro bloqueado se abre solo cuando vuelve a quedar bajo su tope.",
    hooks: segun(x, ["{CIFRA} de cupo para un rubro que estaba bloqueado", "Un rubro bloqueado vuelve a comprar"], ["Un rubro bloqueado vuelve a comprar"]) }),
  ADICION: (x) => ({ titular: "Entró más presupuesto a la emergencia",
    frase: "Con la nueva plata, los topes de cada rubro se recalculan al instante.",
    regla_en_claro: "Cada tope es una parte del total: si el total sube, los topes suben.",
    hooks: segun(x, ["{CIFRA} más para atender la emergencia", "¿Qué pasa cuando llega más plata?"], ["¿Qué pasa cuando llega más plata?"]) }),
  REDUCCION: (x) => ({ titular: "Salió presupuesto de la emergencia",
    frase: "Con menos plata, los topes de cada rubro se recalculan y alguno puede quedar bloqueado.",
    regla_en_claro: "Cada tope es una parte del total: si el total baja, los topes bajan.",
    hooks: segun(x, ["{CIFRA} menos para la emergencia", "¿Qué pasa cuando sale plata?"], ["¿Qué pasa cuando sale plata?"]) }),
  RESUMEN: (x) => ({ titular: "Así se movió el gasto de la emergencia hoy",
    frase: "Cada compra pasó por las reglas antes de firmarse. Aquí está el resumen del día.",
    regla_en_claro: "Todo gasto se valida antes de asignarse y queda en un libro que no se borra.",
    hooks: segun(x, ["{CIFRA} validados hoy antes de gastarse", "El gasto de hoy, regla por regla"], ["El gasto de hoy, regla por regla"]) }),
  "SECOP:Monto fuera de lo común": () => ({ titular: "Un contrato de urgencia se sale de lo común",
    frase: "Es mucho más grande que los contratos parecidos. No es una prueba: es una razón para mirar el expediente.",
    regla_en_claro: "Un contrato mucho más grande que los de su mismo tipo se revisa.",
    hooks: ["{CIFRA} en un solo contrato de urgencia", "¿Por qué este contrato es tan grande?"] }),
  "SECOP:Ejecución por encima de lo contratado": () => ({ titular: "Se pagó más de lo contratado",
    frase: "Puede ser una adición sin publicar. Vale la pena revisar el expediente.",
    regla_en_claro: "Nadie debería facturar ni cobrar más de lo que dice su contrato.",
    hooks: ["{CIFRA} por encima de lo que decía el contrato", "¿Se puede cobrar más de lo contratado?"] }),
  "SECOP:Posible contrato repetido": () => ({ titular: "Contratos de urgencia casi iguales",
    frase: "Mismo objeto, mismo proveedor y fechas cercanas. Puede ser normal, pero conviene revisarlo.",
    regla_en_claro: "Contratos casi iguales y seguidos pueden ser la misma compra pagada otra vez.",
    hooks: ["{CIFRA} en un contrato que se parece a otro", "¿Se contrató lo mismo otra vez?"] }),
  "SECOP:Posible compra partida": () => ({ titular: "Contratos seguidos con el mismo proveedor",
    frase: "Varios contratos pequeños seguidos pueden esconder una compra grande. Hay que mirarlos juntos.",
    regla_en_claro: "Partir una compra en pedazos evita los controles de una compra grande.",
    hooks: ["{CIFRA} repartidos en contratos seguidos", "¿Una compra grande partida en pedazos?"] }),
  "SECOP:Proveedor concentrado": () => ({ titular: "Un proveedor concentra los contratos de urgencia",
    frase: "Una parte grande de lo contratado fue a un solo proveedor. Puede tener explicación, pero se revisa.",
    regla_en_claro: "Cuando un solo proveedor se lleva casi todo, se revisa por qué.",
    hooks: ["{CIFRA} para un solo proveedor", "¿Por qué casi todo va al mismo proveedor?"] }),
  PANORAMA: () => ({ titular: "Así se contrató por urgencia el último mes",
    frase: "Cada contrato queda en SECOP: cualquiera puede ver quién compró, qué y por cuánto.",
    regla_en_claro: "En una emergencia se puede contratar sin licitación, pero todo se publica.",
    hooks: ["{CIFRA} contratados sin licitación en un mes", "¿En qué se gasta la plata de las urgencias?"] }),
};

export const claveTexto = (x: EntradaClaude) => (x.tipo_hecho === "SECOP" ? `SECOP:${x.nombre_regla}` : x.tipo_hecho);

export const redactorFijo: Redactor = {
  modelo: "textos fijos (prueba)",
  redactar: async (x) => {
    const f = TEXTOS_FIJOS[claveTexto(x)];
    if (!f) throw new Error(`no hay texto fijo para ${claveTexto(x)}`);
    return f(x);
  },
};

/** Crea `pildoras` y `pildoras_vigentes` en la base de prueba, tal como están en db/schema.sql. */
async function prepararBase(c: ClickHouseClient) {
  const schema = await readFile(resolve(import.meta.dirname, "../../db/schema.sql"), "utf8");
  const bloque = (inicio: RegExp, fin: RegExp) => {
    const i = schema.search(inicio);
    if (i < 0) throw new Error(`db/schema.sql no tiene ${inicio}`);
    const resto = schema.slice(i);
    return resto.slice(0, resto.search(fin) + 1).replace(/^\s*--.*$/gm, "").replace(/;\s*$/, "");
  };
  await c.command({ query: bloque(/^CREATE TABLE IF NOT EXISTS pildoras$/m, /;\s*$/m) });
  await c.command({ query: bloque(/^CREATE OR REPLACE VIEW pildoras_vigentes AS$/m, /;\s*$/m) });
}

const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]!);

/**
 * public/pildoras/prueba/index.html: todos los BORRADOR de la base de prueba como un feed de celulares que se reproducen
 * en el navegador (?play de la plantilla). Clic en un teléfono: vuelve a empezar. Sin FFmpeg: es la vista previa, no el MP4.
 */
export async function escribirFeed(c: ClickHouseClient, dir: string) {
  const filas = await q<{ id: string; titular: string; mp4: string; datos: string; tipo: string }>(
    `SELECT id, titular, mp4, datos FROM pildoras_vigentes WHERE estado = 'BORRADOR' AND mp4 LIKE '/pildoras/prueba/%' ORDER BY ts DESC`, {}, c);
  const tarjetas = filas.map((f) => {
    const d = JSON.parse(f.datos || "{}") as { tipo?: string; hook?: string; cifra?: string };
    const src = f.mp4.replace("/pildoras/prueba/", "");
    return `<figure><div class="tel" title="Clic para repetir"><iframe src="${esc(src)}?play" loading="lazy" title="${esc(f.titular)}"></iframe></div>
      <figcaption><b>${esc(d.tipo ?? "")}</b> ${esc(d.hook || f.titular)}</figcaption></figure>`;
  }).join("\n");
  await writeFile(resolve(dir, "index.html"), `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Píldoras de prueba</title>
<style>
  body { margin: 0; padding: 24px; background: #1d1b18; color: #f3ecdf; font: 15px/1.4 system-ui, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { margin: 0 0 20px; color: #b9ae9c; }
  main { display: flex; flex-wrap: wrap; gap: 24px; }
  figure { margin: 0; width: 270px; }
  .tel { width: 270px; height: 480px; overflow: hidden; border-radius: 22px; border: 6px solid #000; background: #000; cursor: pointer; position: relative; }
  iframe { width: 1080px; height: 1920px; border: 0; transform: scale(.25); transform-origin: 0 0; pointer-events: none; }
  figcaption { margin-top: 8px; font-size: 13px; } figcaption b { display: block; font-size: 11px; letter-spacing: .08em; color: #e3b341; }
</style></head><body>
<h1>Píldoras de prueba · ${filas.length} en borrador</h1>
<p>Datos reales de la base de la app, guardadas en la base de prueba. Vista previa animada (sin voz); clic en un teléfono para repetir.</p>
<main>${tarjetas}</main>
<script>
  for (const t of document.querySelectorAll(".tel")) t.addEventListener("click", () => {
    const tl = t.querySelector("iframe").contentWindow.__timelines?.main; if (tl) tl.play(0);
  });
</script>
</body></html>`);
}

export async function prueba(db: string, redactor: Redactor, extra: Partial<Deps> = {}): Promise<Informe> {
  const app = process.env.PNUD_DB ?? "pnud";
  if (db === app) throw new Error(`--prueba escribe en una base distinta de la de la app (${app})`);
  const c = cliente(db);
  try {
    await prepararBase(c);
    const leerPrueba: LeerSql = (query, params = {}) => q(query, params, c);
    const dir = resolve(import.meta.dirname, "../public/pildoras/prueba");
    await mkdir(dir, { recursive: true });
    const deps: Deps = {
      fuente: { ...fuentePublica, existente: existenteEn(leerPrueba) },
      redactor,
      insertar: (f) => insertarEstado(f, c),
      renderizar: async (html, id) => { await writeFile(resolve(dir, `${id}.html`), html); return `/pildoras/prueba/${id}.html`; },
      ...extra,
    };
    const leer = async () => {
      const k = await candidatosVigia(new Date(), leerPrueba);
      const unoPor = <T,>(xs: T[], clave: (x: T) => string) => [...new Map(xs.filter((x) => !(x as { previas?: unknown }).previas).map((x) => [clave(x), x])).values()];
      return { ...k, eventos: unoPor(k.eventos, (x) => x.tipo), senales: unoPor(k.senales, (x) => x.regla), resumenes: k.resumenes.slice(0, 1) };
    };
    // Una píldora por formato: hasta cinco tipos de evento, cinco reglas de SECOP, un resumen y el panorama.
    const inf = await ronda(leer, (p) => generar(p, deps), { ...VIGIA, max_por_ronda: 12, max_secop_por_ronda: 5 });
    await escribirFeed(c, dir);
    return inf;
  } finally {
    await c.close();
  }
}
