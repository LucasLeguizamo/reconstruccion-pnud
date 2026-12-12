// Píldoras desde la terminal. Quedan como BORRADOR generadas por «sistema»: las aprueba COMUNICACIONES en /pildoras/cola.
//
//   node scripts/pildoras.ts diario <emergencia> [AAAA-MM-DD]   resumen del día (por defecto hoy, hora de Colombia)
//   node scripts/pildoras.ts evento <emergencia> <evento_id>     una píldora de un evento del libro
//   node scripts/pildoras.ts muestra <emergencia> [n]            SOLO render de prueba de la plantilla, sin Claude ni base:
//                                                                texto fijo marcado «MUESTRA», a public/pildoras/muestra-*.mp4
// npm run pildoras:diario -- <emergencia> [fecha]. Lee ../.env o $ENV_FILE; diario y evento exigen ANTHROPIC_API_KEY.
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env")); } catch {}
const [modo, e, extra] = process.argv.slice(2);
if (!modo || !e) {
  console.error("uso: node scripts/pildoras.ts diario|evento|muestra <emergencia> [fecha|evento_id|n]");
  process.exit(2);
}

const { PILDORA } = await import("../lib/pildoras/config.ts");
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: PILDORA.zona_horaria }).format(new Date());

if (modo === "muestra") {
  const { leer } = await import("../lib/publico/ch.ts");
  const { fuentePublica } = await import("../lib/pildoras/fuente.ts");
  const { datosDeEvento, numerosDe, REGLA_CLARA, TIPOS_EVENTO } = await import("../lib/pildoras/hechos.ts");
  const { verificarTexto } = await import("../lib/pildoras/verificar.ts");
  const { htmlPildora } = await import("../lib/pildoras/plantilla.ts");
  const { renderizarMp4 } = await import("../lib/pildoras/render.ts");
  const n = Number(extra ?? 3);
  // Uno por tipo de hecho, el más reciente de cada uno.
  const evs = await leer<{ id: string }>(
    `SELECT argMax(id, ts) AS id FROM eventos_libro WHERE emergencia_id = {e:String} AND has({t:Array(String)}, toString(tipo))
     GROUP BY tipo ORDER BY max(ts) DESC LIMIT {n:UInt32}`, { e, t: [...TIPOS_EVENTO], n });
  for (const { id } of evs) {
    const ev = (await fuentePublica.evento(e, id))!;
    const ctx = { rechazos_misma_regla: ev.tipo === "RECHAZO" && !ev.monto ? await fuentePublica.rechazosConRegla(e, ev.regla) : undefined,
      disponible_despues: ev.tipo === "DESBLOQUEO" ? await fuentePublica.disponibleDespues(e, ev.rubro, ev.ts) : undefined };
    const { datos, entrada } = datosDeEvento(e, ev, ctx);
    const texto = { titular: `MUESTRA · ${entrada.nombre_regla || "Movimiento del presupuesto"}`.slice(0, PILDORA.max_caracteres.titular),
      frase: "Texto de prueba de la plantilla: el real lo redacta Claude y lo aprueba una persona.",
      regla_en_claro: (REGLA_CLARA[datos.regla] || "Todo movimiento queda en el libro público.").slice(0, PILDORA.max_caracteres.regla_en_claro) };
    const problemas = verificarTexto(texto, { numeros: numerosDe(datos), proveedores: await fuentePublica.proveedores(e) });
    if (problemas.length) throw new Error(`la muestra no pasa la verificación: ${problemas.join("; ")}`);
    const ruta = await renderizarMp4(htmlPildora(datos, texto), `muestra-${ev.tipo.toLowerCase()}-${id.replace(/[^\w-]/g, "-").slice(-40)}`);
    console.log(`${ev.tipo.padEnd(10)} ${datos.cifra.padStart(16)}  web/public${ruta}`);
  }
  process.exit(0);
}

const { generar } = await import("../lib/pildoras/generar.ts");
const { depsReales } = await import("../lib/pildoras/servicio.ts");
let deps;
try { deps = depsReales(); } catch (err) { console.error((err as Error).message); process.exit(1); }
const pedido = modo === "diario"
  ? { emergencia_id: e, fecha: extra ?? hoy, generada_por: "sistema" }
  : modo === "evento" && extra ? { emergencia_id: e, evento_id: extra, generada_por: "sistema" } : null;
if (!pedido) { console.error(`modo desconocido o falta evento_id: ${modo}`); process.exit(2); }
const r = await generar(pedido, deps);
if (r.ok) console.log(`${r.repetida ? "Ya existía" : "BORRADOR"} ${r.id}: web/public${r.mp4}  → aprobar en /pildoras/cola`);
else { console.error(`No se generó${r.id ? ` (${r.id}, RECHAZADA por el verificador)` : ""}: ${r.motivo}`); process.exit(1); }
process.exit(0);
