// Modo --prueba del vigía (ADR 0036): una ronda con los hechos REALES de la base de la app (solo lectura) que escribe las
// píldoras en OTRA base (por defecto pnud_prueba), para ensayar sin llenar la cola de la app.
//   - Lee eventos, señales de SECOP y resúmenes de PNUD_DB (pnud) con el cliente de solo lectura.
//   - Escribe y lee el historial de píldoras en la base de prueba: lo ya ensayado no se repite.
//   - Variedad: un evento por tipo y una señal por regla, para ver todos los formatos en una sola ronda.
//   - Textos: Claude si hay ANTHROPIC_API_KEY; si no, TEXTOS_FIJOS por tipo (pasan por el mismo verificador). Los fijos
//     no conocen la regla que actuó: sirven para ver el formato, no para publicar.
//   - Video: HTML en public/pildoras/prueba/ (sin FFmpeg). Voz: solo si hay ELEVENLABS_API_KEY.
// Crea la tabla `pildoras` y la vista `pildoras_vigentes` en la base de prueba si no existen (copiadas de db/schema.sql).
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { ClickHouseClient } from "@clickhouse/client";
import { cliente, q } from "../lib/ch.ts";
import { VIGIA } from "../lib/pildoras/config.ts";
import { candidatosVigia, existenteEn, fuentePublica, type LeerSql } from "../lib/pildoras/fuente.ts";
import { generar, type Deps } from "../lib/pildoras/generar.ts";
import { insertarEstado, leerPildora } from "../lib/pildoras/almacen.ts";
import { mp4DesdeHtml } from "../lib/pildoras/render.ts";
import { adjuntosSonido } from "../lib/pildoras/sonido.ts";
import { htmlPapel, type VozPapel } from "../lib/pildoras/plantilla-papel.ts";
import { bocaDesdeAstats, type Boca } from "../lib/pildoras/tigre.ts";
import { guionNarrado } from "../lib/pildoras/guion.ts";
import type { Locutor } from "../lib/pildoras/voz.ts";
import { ronda, type Informe } from "../lib/pildoras/vigia.ts";
import { numerosDe, type Datos, type EntradaClaude } from "../lib/pildoras/hechos.ts";
import { elegirHook } from "../lib/pildoras/hooks.ts";
import { objetoPantalla } from "../lib/pildoras/secop.ts";
import { leer } from "../lib/publico/ch.ts";
import { verificarTexto } from "../lib/pildoras/verificar.ts";
import type { Redactor } from "../lib/pildoras/claude.ts";
import type { TextoClaude } from "../lib/pildoras/verificar.ts";

type Texto = TextoClaude & { hooks: string[] };
const segun = (x: EntradaClaude, conCifra: string[], sinCifra: string[]) => (x.cifra_es === "monto" ? conCifra : sinCifra);

// Sin cifras ni nombres (los pone el código) y sin palabras que acusen: el verificador los revisa como a los de Claude.
// Rechazos: un texto por regla (nombre_regla), para que la ficha diga la regla que de verdad frenó la compra.
type Fijo = { titular: string; frase: string; regla: string; gancho: string };
const RECHAZO_POR_REGLA: Record<string, Fijo> = {
  "Cupo del rubro": { titular: "Una compra pedía más plata de la que le quedaba al rubro",
    frase: "El rubro ya no tenía cupo para esa compra. Se frenó antes de que saliera la plata.",
    regla: "Ningún rubro puede gastar más de lo que tiene asignado.", gancho: "Este rubro ya no tenía plata para esa compra" },
  "Máximo por solicitud": { titular: "Una compra superaba el máximo permitido",
    frase: "Pedía más de lo que se puede pedir de una vez. Se frenó antes de pagarse.",
    regla: "Ninguna compra puede superar el máximo permitido por solicitud.", gancho: "Pidieron más de lo permitido de una sola vez" },
  "Proveedor verificado": { titular: "Una compra a un proveedor sin verificar",
    frase: "El proveedor no había pasado la verificación. Sin eso, no se le puede pagar.",
    regla: "Solo se contrata con proveedores verificados.", gancho: "¿Le pagarías a alguien que nadie ha verificado?" },
  "Segunda firma": { titular: "Una compra de riesgo sin segunda firma",
    frase: "Los gastos de riesgo necesitan que otra persona los revise. Faltaba esa firma.",
    regla: "Los gastos de riesgo necesitan la firma de una segunda persona.", gancho: "Faltaba una firma. La compra no salió" },
  "Rol y separación de funciones": { titular: "Alguien intentó aprobar su propia compra",
    frase: "Quien pide una compra no puede ser quien la aprueba. El sistema lo detectó.",
    regla: "Cada acción la hace solo quien tiene el rol, y nadie se aprueba a sí mismo.", gancho: "Pidió la compra y quiso aprobarla él mismo" },
  "Factura repetida": { titular: "Llegó una factura que ya se había cobrado",
    frase: "La misma factura ya estaba registrada. Pagarla otra vez sería pagar doble.",
    regla: "Una misma factura no se puede cobrar otra vez.", gancho: "Esta factura ya se había cobrado. Intentaron cobrarla otra vez" },
  "Casi duplicado": { titular: "Una factura casi igual a otra",
    frase: "Se parece demasiado a una factura anterior. Antes de pagar, alguien tiene que revisarla.",
    regla: "Una factura casi igual a otra se revisa antes de pagar.", gancho: "Esta factura es casi idéntica a otra. ¿Coincidencia?" },
  "Compra fraccionada": { titular: "Una compra partida en facturas pequeñas",
    frase: "Varias facturas pequeñas seguidas pueden esconder una compra grande. El sistema las sumó.",
    regla: "Partir una compra en facturas pequeñas para saltarse controles se detecta.", gancho: "La partieron en pedacitos. El sistema la armó de nuevo" },
  "Sobreprecio": { titular: "Una compra por encima del precio de referencia",
    frase: "El precio estaba bastante por encima de lo que cuesta en el mercado. Se frenó antes de pagar.",
    regla: "Lo que se compra se compara con el precio de referencia.", gancho: "Lo cobraban mucho más caro de lo normal" },
  "Valor válido": { titular: "Una solicitud sin un valor válido",
    frase: "La solicitud no tenía un valor que se pudiera revisar. Así no se puede pagar.",
    regla: "Toda solicitud debe tener un valor válido.", gancho: "Pidieron plata sin decir bien cuánta" },
  "Rubro existente": { titular: "Una compra para un rubro que no existe",
    frase: "La plata solo se gasta en rubros aprobados. Este no estaba en la lista.",
    regla: "Solo se gasta en rubros que existen.", gancho: "Pidieron plata para un rubro que no existe" },
  "Recorte posible": { titular: "Un recorte mayor que la plata disponible",
    frase: "Se intentó quitar más dinero del que había. El sistema no lo dejó.",
    regla: "No se puede recortar más dinero del que existe.", gancho: "Quisieron quitar más plata de la que había" },
  "Cambio de regla controlado": { titular: "Un cambio de regla fuera de lo permitido",
    frase: "Las reglas de control solo cambian dentro de rangos seguros y con motivo.",
    regla: "Las reglas de control solo cambian dentro de rangos seguros y con motivo.", gancho: "Intentaron cambiar una regla del control" },
};

export const TEXTOS_FIJOS: Record<string, (x: EntradaClaude) => Texto> = {
  ...Object.fromEntries(Object.entries(RECHAZO_POR_REGLA).map(([nombre, f]) => [`RECHAZO:${nombre}`, (x: EntradaClaude) => ({
    titular: f.titular, frase: f.frase, regla_en_claro: f.regla,
    hooks: segun(x, ["{CIFRA} iban a salir. El sistema dijo que no", f.gancho], [f.gancho]) })])),
  RECHAZO: (x) => ({ titular: "El sistema frenó una compra antes de firmar",
    frase: "La compra no cumplía una de las reglas y se detuvo antes de que saliera la plata.",
    regla_en_claro: "Toda compra pasa por las reglas antes de firmarse, no después.",
    hooks: segun(x, ["{CIFRA} iban a salir. El sistema dijo que no", "Iban a pagar esta compra. Alguien la frenó a tiempo", "¿Qué pasa si una compra no cumple?"], ["Iban a pagar esta compra. Alguien la frenó a tiempo", "¿Qué pasa si una compra no cumple?"]) }),
  SOBREGIRO: (x) => ({ titular: "Un rubro quedó por encima de su tope",
    frase: "Al bajar el presupuesto total, este rubro quedó pasado. Se bloquea hasta que vuelva a cuadrar.",
    regla_en_claro: "Si el total baja, cada rubro se recalcula y el que se pasa se bloquea.",
    hooks: segun(x, ["Bajó la plata y este rubro quedó pasado por {CIFRA}", "Este rubro gastó más de lo que ahora le toca"], ["Este rubro gastó más de lo que ahora le toca"]) }),
  DESBLOQUEO: (x) => ({ titular: "Un rubro bloqueado vuelve a tener cupo",
    frase: "Entró presupuesto y el rubro volvió a quedar dentro de su tope: ya puede comprar otra vez.",
    regla_en_claro: "Un rubro bloqueado se abre solo cuando vuelve a quedar bajo su tope.",
    hooks: segun(x, ["Estaba congelado. Ahora tiene {CIFRA} para comprar", "Este rubro no podía comprar nada. Hasta hoy"], ["Este rubro no podía comprar nada. Hasta hoy"]) }),
  ADICION: (x) => ({ titular: "Entró más presupuesto a la emergencia",
    frase: "Con la nueva plata, los topes de cada rubro se recalculan al instante.",
    regla_en_claro: "Cada tope es una parte del total: si el total sube, los topes suben.",
    hooks: segun(x, ["Llegaron {CIFRA} más. Así se reparten", "Llegó más plata. ¿Quién decide a dónde va?"], ["Llegó más plata. ¿Quién decide a dónde va?"]) }),
  REDUCCION: (x) => ({ titular: "Salió presupuesto de la emergencia",
    frase: "Con menos plata, los topes de cada rubro se recalculan y alguno puede quedar bloqueado.",
    regla_en_claro: "Cada tope es una parte del total: si el total baja, los topes bajan.",
    hooks: segun(x, ["Se fueron {CIFRA}. Esto le pasa a cada rubro", "Salió plata de la emergencia. ¿Qué se frena?"], ["Salió plata de la emergencia. ¿Qué se frena?"]) }),
  RESUMEN: (x) => ({ titular: "Así se movió el gasto de la emergencia hoy",
    frase: "Cada compra pasó por las reglas antes de firmarse. Aquí está el resumen del día.",
    regla_en_claro: "Todo gasto se valida antes de asignarse y queda en un libro que no se borra.",
    hooks: segun(x, ["{CIFRA} pasaron hoy por el control. Esto encontró", "¿Qué se frenó hoy antes de pagarse?"], ["¿Qué se frenó hoy antes de pagarse?"]) }),
  "SECOP:Monto fuera de lo común": () => ({ titular: "Un contrato de urgencia se sale de lo común",
    frase: "Es mucho más grande que los contratos parecidos. No es una prueba: es una razón para mirar el expediente.",
    regla_en_claro: "Un contrato mucho más grande que los de su mismo tipo se revisa.",
    hooks: ["Un solo contrato de urgencia: {CIFRA}. ¿Por qué tanto?", "Este contrato es mucho más grande que los de su tipo"] }),
  "SECOP:Ejecución por encima de lo contratado": () => ({ titular: "Se pagó más de lo contratado",
    frase: "Puede ser una adición sin publicar. Vale la pena revisar el expediente.",
    regla_en_claro: "Nadie debería facturar ni cobrar más de lo que dice su contrato.",
    hooks: ["El contrato decía una cifra. Le pagaron {CIFRA} más", "¿Se puede cobrar más de lo que dice un contrato?"] }),
  "SECOP:Posible contrato repetido": () => ({ titular: "Contratos de urgencia casi iguales",
    frase: "Mismo objeto, mismo proveedor y fechas cercanas. Puede ser normal, pero conviene revisarlo.",
    regla_en_claro: "Contratos casi iguales y seguidos pueden ser la misma compra pagada otra vez.",
    hooks: ["Contratos gemelos: mismo objeto, mismo proveedor", "{CIFRA} en un contrato que se parece mucho a otro"] }),
  "SECOP:Posible compra partida": () => ({ titular: "Contratos seguidos con el mismo proveedor",
    frase: "Varios contratos pequeños seguidos pueden esconder una compra grande. Hay que mirarlos juntos.",
    regla_en_claro: "Partir una compra en pedazos evita los controles de una compra grande.",
    hooks: ["{CIFRA} en contratos seguidos. ¿Una compra partida?", "Una compra grande, ¿partida en pedacitos?"] }),
  "SECOP:Proveedor concentrado": () => ({ titular: "Un proveedor concentra los contratos de urgencia",
    frase: "Una parte grande de lo contratado fue a un solo proveedor. Puede tener explicación, pero se revisa.",
    regla_en_claro: "Cuando un solo proveedor se lleva casi todo, se revisa por qué.",
    hooks: ["Un solo proveedor se llevó {CIFRA} en urgencias", "¿Por qué casi todo va al mismo proveedor?"] }),
  PANORAMA: () => ({ titular: "Así se contrató por urgencia el último mes",
    frase: "Cada contrato queda en SECOP: cualquiera puede ver quién compró, qué y por cuánto.",
    regla_en_claro: "En una emergencia se puede contratar sin licitación, pero todo se publica.",
    hooks: ["{CIFRA} sin licitación en un mes. ¿En qué se fueron?", "¿En qué se gasta la plata de las urgencias?"] }),
};

export const claveTexto = (x: EntradaClaude) =>
  x.tipo_hecho === "SECOP" ? `SECOP:${x.nombre_regla}` : x.tipo_hecho === "RECHAZO" && RECHAZO_POR_REGLA[x.nombre_regla] ? `RECHAZO:${x.nombre_regla}` : x.tipo_hecho;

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
    const pantalla = src.endsWith(".mp4")
      ? `<video src="${esc(src)}" controls playsinline preload="metadata" title="${esc(f.titular)}"></video>`
      : `<iframe src="${esc(src)}?play" loading="lazy" title="${esc(f.titular)}"></iframe>`;
    return `<figure><div class="tel" title="Clic para repetir">${pantalla}</div>
      <figcaption><b>${esc(d.tipo ?? "")}</b> ${esc(d.hook || f.titular)}</figcaption></figure>`;
  }).join("\n");
  await writeFile(resolve(dir, "index.html"), `<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Píldoras de prueba</title>
<style>
  body { margin: 0; padding: 24px; background: #1d1b18; color: #f3ecdf; font: 15px/1.4 system-ui, sans-serif; }
  h1 { font-size: 20px; margin: 0 0 4px; } p { margin: 0 0 20px; color: #b9ae9c; }
  main { display: flex; flex-wrap: wrap; gap: 24px; }
  figure { margin: 0; width: 270px; }
  .tel { width: 270px; height: 480px; overflow: hidden; border-radius: 22px; border: 6px solid #000; background: #000; cursor: pointer; position: relative; }
  video { width: 100%; height: 100%; display: block; background: #000; }
  iframe { width: 1080px; height: 1920px; border: 0; transform: scale(.25); transform-origin: 0 0; pointer-events: none; }
  figcaption { margin-top: 8px; font-size: 13px; } figcaption b { display: block; font-size: 11px; letter-spacing: .08em; color: #e3b341; }
</style></head><body>
<h1>Píldoras de prueba · ${filas.length} en borrador</h1>
<p>Datos reales de la base de la app, guardadas en la base de prueba. Las que ya tienen MP4 se ven con controles de video; las demás, como vista previa animada (clic para repetir).</p>
<main>${tarjetas}</main>
<script>
  for (const t of document.querySelectorAll(".tel")) t.addEventListener("click", () => {
    const f = t.querySelector("iframe"); const tl = f?.contentWindow.__timelines?.main; if (tl) tl.play(0);
  });
</script>
</body></html>`);
}

/**
 * Graba como MP4 (HyperFrames + FFmpeg) los BORRADOR de la base de prueba y registra una fila nueva del mismo BORRADOR
 * con la ruta del MP4 (append-only: la versión anterior queda en el historial). El HTML se rearma desde los datos y el
 * texto guardados, con la plantilla y los sonidos de hoy. Con `locutor`, narra el guion (ElevenLabs) y mezcla la voz.
 *   todos: también los que ya tenían MP4 (tras cambiar la plantilla, los sonidos o para ponerles voz).
 *   max:   cuántos grabar como mucho (cada voz gasta créditos); primero uno de cada tipo, para ver variedad.
 */
export async function grabarMp4(c: ClickHouseClient, dir: string, o: { todos?: boolean; locutor?: Locutor; max?: number; textosFijos?: boolean; tipo?: string; ids?: string[] } = {}) {
  // Una por tipo y señal primero (así --max N da variedad), luego el resto. --tipo SECOP deja solo esas.
  const filas = await q<{ id: string; tipo: string }>(
    `SELECT id, concat(JSONExtractString(datos, 'tipo'), ':', JSONExtractString(datos, 'regla')) AS tipo FROM pildoras_vigentes
     WHERE estado = 'BORRADOR' AND mp4 LIKE {patron:String} AND ({t:String} = '' OR JSONExtractString(datos, 'tipo') = {t:String}) ORDER BY ts DESC`,
    { patron: o.todos ? "/pildoras/prueba/%" : "/pildoras/prueba/%.html", t: o.tipo ?? "" }, c);
  const vistos = new Set<string>();
  const orden = [...filas.filter((f) => !vistos.has(f.tipo) && vistos.add(f.tipo)), ...filas.filter((f) => !vistos.has(`${f.tipo}|${f.id}`) && vistos.add(`${f.tipo}|${f.id}`))];
  const lista = [...new Map(orden.map((f) => [f.id, f])).values()].filter((f) => !o.ids?.length || o.ids.includes(f.id)).slice(0, o.max ?? Infinity);
  const sonidos = adjuntosSonido();
  let n = 0;
  for (const f of lista) {
    const p = await leerPildora(f.id, c);
    if (!p) continue;
    let datos: Datos = JSON.parse(p.datos);
    // SECOP grabada antes del «qué se compró»: se completa con el objeto del contrato (pnud, solo lectura).
    const contrato = datos.filas?.find(([k]) => k === "Contrato")?.[1];
    if (datos.tipo === "SECOP" && !datos.objeto && contrato) {
      const [k] = await leer<{ objeto: string; pn: number }>(
        `SELECT objeto, toUInt8(persona_natural) AS pn FROM v_contratos WHERE id_contrato = {id:String} LIMIT 1`, { id: contrato });
      const objeto = k && !Number(k.pn) ? objetoPantalla(k.objeto) : "";
      if (objeto) datos = { ...datos, objeto };
    }
    let texto: TextoClaude = { titular: p.titular, frase: p.frase, regla_en_claro: p.regla_en_claro };
    // Textos fijos: se renuevan con los de hoy (hooks incluidos) y pasan otra vez por el verificador; si no pasan, quedan los de antes.
    if (o.textosFijos) {
      const nuevo = await redactorFijo.redactar({ tipo_hecho: datos.tipo, nombre_regla: datos.nombre_regla, cifra_es: datos.cifra.trim().startsWith("$") ? "monto" : "conteo",
        que_paso: "", regla_explicada: "", rubro: "" });
      const permitido = { numeros: numerosDe(datos), proveedores: [] };
      if (!verificarTexto(nuevo, permitido).length) {
        const { hooks: _h, ...t } = nuevo; // eslint-disable-line @typescript-eslint/no-unused-vars
        texto = t;
        datos = { ...datos, ...elegirHook(nuevo.hooks, datos, permitido) };
      }
    }
    const t0 = Date.now();
    try {
      let voz: VozPapel | undefined, adjuntos = sonidos;
      if (o.locutor) {
        const ruta = join(dir, f.id, "assets", "voz.mp3");
        try {
          const r = await o.locutor.narrar(guionNarrado(datos, texto));
          await mkdir(join(dir, f.id, "assets"), { recursive: true });
          await writeFile(ruta, r.mp3);
          await writeFile(join(dir, f.id, "assets", "voz.json"), JSON.stringify({ duracion_s: r.duracion_s, tiempos: r.tiempos }));
          voz = { src: "./assets/voz.mp3", duracion_s: r.duracion_s, tiempos: r.tiempos };
          adjuntos = [...sonidos, { nombre: "voz.mp3", datos: r.mp3 }];
        } catch (err) {
          // Sin créditos de voz: se reusa la voz ya grabada de esta píldora (mismo guion); sin tiempos guardados, sin subtítulos.
          if (!existsSync(ruta)) throw err;
          const mp3 = await readFile(ruta);
          const guardado = existsSync(ruta.replace(/mp3$/, "json")) ? JSON.parse(await readFile(ruta.replace(/mp3$/, "json"), "utf8")) : undefined;
          const { execFileSync } = await import("node:child_process");
          const duracion_s = guardado?.duracion_s ?? Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", ruta]).toString().trim());
          voz = { src: "./assets/voz.mp3", duracion_s, tiempos: guardado?.tiempos };
          adjuntos = [...sonidos, { nombre: "voz.mp3", datos: mp3 }];
          console.log(`  ↺ ${f.id}: voz reusada (${(err as Error).message.slice(0, 60)}…)`);
        }
      }
      if (voz) voz.boca = await bocaDeLaVoz(join(dir, f.id, "assets", "voz.mp3"));
      const html = htmlPapel(datos, texto, voz, sonidos.length > 0);
      await mkdir(join(dir, f.id), { recursive: true });
      await writeFile(join(dir, f.id, "index.html"), html); // la vista previa en el navegador, con la misma voz
      await mp4DesdeHtml(html, resolve(dir, `${f.id}.mp4`), adjuntos);
      const { ts: _ts, creada_ts: _c, ...fila } = p; // eslint-disable-line @typescript-eslint/no-unused-vars
      const modelo = voz && o.locutor && !p.modelo.includes(o.locutor.modelo) ? `${p.modelo} + ${o.locutor.modelo}` : p.modelo;
      await insertarEstado({ ...fila, ...texto, datos: JSON.stringify(datos), modelo, mp4: `/pildoras/prueba/${f.id}.mp4` }, c);
      console.log(`  🎬 ${++n}/${lista.length} ${f.tipo} ${f.id}.mp4${voz ? " con voz" : ""} (${Math.round((Date.now() - t0) / 1000)} s)`);
    } catch (err) {
      console.error(`  ✗ ${f.id}: no se pudo grabar: ${(err as Error).message.split("\n").slice(-3).join(" ")}`);
    }
  }
}

export async function prueba(db: string, redactor: Redactor, extra: Partial<Deps> = {}, opciones: { mp4?: boolean; regrabar?: boolean; max?: number; soloGrabar?: boolean; tipo?: string; ids?: string[] } = {}): Promise<Informe> {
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
      sonidos: adjuntosSonido(),
      insertar: (f) => insertarEstado(f, c),
      // Una carpeta por píldora: index.html y assets/ (la voz), así el navegador y el MP4 encuentran ./assets/voz.mp3.
      renderizar: async (html, id, adjuntos = []) => {
        await mkdir(resolve(dir, id, "assets"), { recursive: true });
        await writeFile(resolve(dir, id, "index.html"), html);
        for (const a of adjuntos) await writeFile(resolve(dir, id, "assets", basename(a.nombre)), a.datos);
        return `/pildoras/prueba/${id}/index.html`;
      },
      ...extra,
    };
    const leer = async () => {
      const k = await candidatosVigia(new Date(), leerPrueba);
      const unoPor = <T,>(xs: T[], clave: (x: T) => string) => [...new Map(xs.filter((x) => !(x as { previas?: unknown }).previas).map((x) => [clave(x), x])).values()];
      return { ...k, eventos: unoPor(k.eventos, (x) => x.tipo), senales: unoPor(k.senales, (x) => x.regla), resumenes: k.resumenes.slice(0, 1) };
    };
    // Una píldora por formato: hasta cinco tipos de evento, cinco reglas de SECOP, un resumen y el panorama.
    const inf: Informe = opciones.soloGrabar ? { plan: [], resultados: [], omitidos: [], pendientes: 0 }
      : await ronda(leer, (p) => generar(p, deps), { ...VIGIA, max_por_ronda: 12, max_secop_por_ronda: 5 });
    if (opciones.mp4 || opciones.regrabar) await grabarMp4(c, dir, { todos: opciones.regrabar, locutor: extra.locutor, max: opciones.max, textosFijos: redactor === redactorFijo, tipo: opciones.tipo, ids: opciones.ids });
    await escribirFeed(c, dir);
    return inf;
  } finally {
    await c.close();
  }
}

/** Envolvente de la voz grabada (RMS cada 1/15 s) para la boca del presentador. Sin ffmpeg, la boca sale de los tiempos. */
async function bocaDeLaVoz(ruta: string): Promise<Boca | undefined> {
  if (!existsSync(ruta)) return undefined;
  try {
    const { execFileSync } = await import("node:child_process");
    const salida = execFileSync("ffmpeg", ["-hide_banner", "-nostats", "-i", ruta, "-af",
      "aresample=8000,asetnsamples=n=533:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=-",
      "-f", "null", "-"], { stdio: ["ignore", "pipe", "ignore"], maxBuffer: 8 * 1024 * 1024 }).toString();
    const boca = bocaDesdeAstats(salida);
    return boca.length ? boca : undefined;
  } catch { return undefined; }
}
