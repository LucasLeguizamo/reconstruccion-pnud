// Píldoras desde la terminal. Quedan como BORRADOR generadas por «sistema»: las aprueba COMUNICACIONES en /pildoras/cola.
//
//   node scripts/pildoras.ts diario <emergencia> [AAAA-MM-DD]   resumen del día (por defecto hoy, hora de Colombia)
//   node scripts/pildoras.ts evento <emergencia> <evento_id>     una píldora de un evento del libro
//   node scripts/pildoras.ts secop senales [n]                  señales abiertas de los agentes C1–C5 sobre contratos reales de
//                                                                SECOP II que aún no tienen píldora (las más fuertes primero)
//   node scripts/pildoras.ts secop <id_señal>                    una píldora de esa señal (p. ej. C4:CO1.PCCNTR.123)
//   node scripts/pildoras.ts secop panorama [AAAA-MM-DD]         contratos de urgencia firmados en los últimos 30 días
//   node scripts/pildoras.ts muestra <emergencia> [n]            SOLO render de prueba de la plantilla, sin Claude ni base:
//                                                                texto fijo marcado «MUESTRA», a public/pildoras/muestra-*.mp4
//                                                                (con voz si hay ELEVENLABS_API_KEY)
//   node scripts/pildoras.ts papel <etiqueta> [voz] [mp4]        SOLO diseño de la plantilla de papel, sin Claude ni base: un
//                                                                ejemplo por tipo de hecho → public/pildoras/papel-<etiqueta>/<tipo>.html
//                                                                (ábrelo con ?t=segundos para ver un instante); «voz» narra
//                                                                con ElevenLabs y «mp4» renderiza con HyperFrames
//   node scripts/pildoras.ts voz <etiqueta> [mp4]                SOLO prueba de la voz (ADR 0009), sin Claude ni base: un
//                                                                hecho sintético → guion → ElevenLabs → public/pildoras/voz-<etiqueta>.mp3;
//                                                                con «mp4» además renderiza el video con esa voz
// npm run pildoras:diario -- <emergencia> [fecha]. Lee ../.env o $ENV_FILE; diario y evento exigen ANTHROPIC_API_KEY.
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env")); } catch {}
const [modo, e, extra] = process.argv.slice(2);
if (!modo || !e) {
  console.error("uso: node scripts/pildoras.ts diario|evento|muestra|voz <emergencia|etiqueta> [fecha|evento_id|n|mp4]");
  process.exit(2);
}

const { PILDORA } = await import("../lib/pildoras/config.ts");
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: PILDORA.zona_horaria }).format(new Date());

if (modo === "papel") {
  const { datosDeEvento, datosDeResumen, numerosDe } = await import("../lib/pildoras/hechos.ts");
  const { datosDeSecop, datosDePanorama } = await import("../lib/pildoras/secop.ts");
  const { verificarTexto } = await import("../lib/pildoras/verificar.ts");
  const { elegirHook } = await import("../lib/pildoras/hooks.ts");
  const { guionNarrado } = await import("../lib/pildoras/guion.ts");
  const { htmlPapel } = await import("../lib/pildoras/plantilla-papel.ts");
  const { locutorDesdeEntorno } = await import("../lib/pildoras/voz.ts");
  const { renderizarMp4, DIR_MP4 } = await import("../lib/pildoras/render.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const opciones = process.argv.slice(4);
  const locutor = opciones.includes("voz") ? locutorDesdeEntorno() : undefined;
  if (opciones.includes("voz") && !locutor) { console.error("Falta ELEVENLABS_API_KEY en el .env de la raíz."); process.exit(1); }
  const etiqueta = e.replace(/[^\w-]/g, "-").slice(0, 40);
  const dir = resolve(DIR_MP4, `papel-${etiqueta}`);
  await mkdir(resolve(dir, "assets"), { recursive: true });
  const ts = "2026-08-12 15:30:00.000";
  const ev = (tipo: string, rubro: string, monto: number, regla = "", tipo_intentado = "ASIGNACION") =>
    ({ id: `ej-${tipo}`, ts, tipo, rubro, monto, regla, tipo_intentado });
  // Textos de EJEMPLO con la forma de los que redacta Claude (sin cifras ni nombres); pasan la misma verificación.
  const ejemplos = [
    { ...datosDeEvento("ejemplo", ev("RECHAZO", "AGUA", 30_000_000, "CUPO")), texto: {
      hooks: ["{CIFRA} iban a salir de una plata que ya no existía", "¿Quién frena una compra cuando ya no hay con qué pagarla?", "El agua ya había llegado a su límite. Alguien intentó seguir comprando"],
      titular: "Intentaron gastar plata que el agua ya no tenía",
      regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado.",
      frase: "El dinero no salió: el sistema lo frenó antes del pago, no después." } },
    { ...datosDeEvento("ejemplo", ev("RECHAZO", "SAL", 18_500_000, "D1", "FACTURA")), texto: {
      hooks: ["La factura era real. El problema: ya la habían cobrado", "{CIFRA} que casi se pagan por segunda vez", "¿Cómo se cobra una factura que ya estaba pagada?"],
      titular: "La misma factura intentó cobrarse otra vez",
      regla_en_claro: "Cada factura electrónica se cobra una sola vez.",
      frase: "La segunda vez no pasó: se detuvo antes de pagar y quedó en el registro público." } },
    { ...datosDeEvento("ejemplo", ev("SOBREGIRO", "ALB", 120_000_000, "RECORTE")), texto: {
      hooks: ["Bajó el presupuesto y el albergue quedó en rojo", "¿Qué pasa con lo ya contratado cuando llega un recorte?", "{CIFRA} por encima del tope tras el recorte"],
      titular: "Un recorte dejó al albergue sin margen",
      regla_en_claro: "Si baja el presupuesto, ningún rubro puede quedar gastando de más.",
      frase: "Lo ya firmado se respeta, pero no entran compras nuevas hasta resolverlo." } },
    { ...datosDeEvento("ejemplo", ev("DESBLOQUEO", "ALB", 0, "ADICION"), { disponible_despues: 85_000_000 }), texto: {
      hooks: ["{CIFRA} para que el albergue vuelva a comprar", "El albergue estaba bloqueado. Ya no", "Entró plata verificada y se destrabaron las compras"],
      titular: "El albergue vuelve a tener con qué comprar",
      regla_en_claro: "Cuando entra dinero verificado, los rubros se reabren.",
      frase: "Las compras para alojar a las familias pueden seguir, con los mismos controles." } },
    { ...datosDeEvento("ejemplo", ev("ADICION", "GLOBAL", 400_000_000)), texto: {
      hooks: ["{CIFRA} nuevos para la emergencia, con soporte", "¿Cómo se sabe que una donación es real antes de gastarla?", "Llegó plata nueva y todos los topes se movieron solos"],
      titular: "Llegó plata nueva y verificada a la emergencia",
      regla_en_claro: "Solo cuenta el dinero que llega con soporte verificable.",
      frase: "Todos los topes se recalcularon solos y el movimiento queda a la vista de todos." } },
    { ...datosDeResumen("ejemplo", "2026-08-12", { asignado: 640_000_000, asignaciones: 12,
      detenidos: [{ regla: "CUPO", n: 4 }, { regla: "D1", n: 2 }, { regla: "SOBREPRECIO", n: 1 }] }), texto: {
      hooks: ["Esto es lo que el sistema frenó hoy antes de pagar", "¿En qué se fue hoy la plata del sismo?", "Hoy hubo compras que no pasaron. Te contamos por qué"],
      titular: "Así se movió hoy la plata del sismo",
      regla_en_claro: "Nada sale sin pasar por los controles.",
      frase: "Lo que se detuvo no se perdió: queda registrado para que cualquiera lo revise." } },
    // SECOP: contrato y entidad SINTÉTICOS con la forma real de SECOP II (mayúsculas, «No Definido»…). Solo diseño.
    { ...datosDeSecop({ alerta_id: "C4:CO1.PCCNTR.000", regla: "C4", valor: 7.34, umbral: 5, abierta_ts: "2026-12-10 14:00:00.000",
      contrato: { id_contrato: "CO1.PCCNTR.000", entidad: "MUNICIPIO DE EJEMPLO (SINTÉTICO)", departamento: "Putumayo", ciudad: "MOCOA",
        fecha_firma: "2026-11-28 15:00:00.000", valor: 1_250_000_000, valor_facturado: 0, valor_pagado: 0, rubro: "ALB",
        objeto: "SUMINISTRO DE CARPAS Y KITS DE ALBERGUE TEMPORAL PARA FAMILIAS DAMNIFICADAS", url: "", persona_natural: false,
        proveedor: "Proveedor de Ejemplo SAS" } }), texto: {
      hooks: ["{CIFRA} en carpas para Mocoa, en un solo contrato", "¿Por qué este contrato de carpas es tan grande?", "Un contrato de urgencia muy por encima de los demás"],
      titular: "Un contrato de carpas en Mocoa llama la atención",
      regla_en_claro: "Un contrato mucho más grande que los de su tipo se revisa.",
      frase: "Es mucho más grande que los demás de su categoría. Está en SECOP para que cualquiera lo mire." } },
    { ...datosDePanorama({ hasta: "2026-12-12", dias: 30, contratos: 300, total: 200_000_000_000, entidades: 50, departamentos: 18,
      por_rubro: [{ rubro: "OTRO", valor: 110e9, n: 80 }, { rubro: "SAL", valor: 50e9, n: 120 }, { rubro: "ALB", valor: 25e9, n: 60 }] }), texto: {
      hooks: ["{CIFRA} contratados sin licitación en un mes", "¿En qué se gasta la plata de las urgencias?", "Sin licitación, pero a la vista: esto contrató el Estado"],
      titular: "Así se contrató por urgencia el último mes",
      regla_en_claro: "En una emergencia se puede contratar sin licitación, pero todo se publica.",
      frase: "Cada contrato queda en SECOP: cualquiera puede ver quién compró, qué y por cuánto." } },
  ];
  for (const ejemplo of ejemplos) {
    const texto = ejemplo.texto;
    const permitido = { numeros: numerosDe(ejemplo.datos), proveedores: "prohibidos" in ejemplo ? ejemplo.prohibidos : [] };
    const problemas = verificarTexto(texto, permitido);
    if (problemas.length) throw new Error(`el ejemplo ${ejemplo.datos.tipo} no pasa la verificación: ${problemas.join("; ")}`);
    const datos = { ...ejemplo.datos, ...elegirHook(texto.hooks, ejemplo.datos, permitido) };
    const nombre = `${datos.tipo.toLowerCase()}${datos.regla ? `-${datos.regla.toLowerCase()}` : ""}`;
    const n = locutor ? await locutor.narrar(guionNarrado(datos, texto)) : undefined;
    if (n) await writeFile(resolve(dir, "assets", `${nombre}.mp3`), n.mp3);
    const voz = n && { src: `./assets/${nombre}.mp3`, duracion_s: n.duracion_s, tiempos: n.tiempos };
    await writeFile(resolve(dir, `${nombre}.html`), htmlPapel(datos, texto, voz));
    let salida = `web/public/pildoras/papel-${etiqueta}/${nombre}.html`;
    if (opciones.includes("mp4")) {
      const html = htmlPapel(datos, texto, voz && { ...voz, src: "./assets/voz.mp3" });
      salida += `  ·  web/public${await renderizarMp4(html, `papel-${etiqueta}-${nombre}`, n ? [{ nombre: "voz.mp3", datos: n.mp3 }] : [])}`;
    }
    console.log(`${datos.tipo.padEnd(10)} ${datos.cifra.padStart(14)}${n ? `  voz ${n.duracion_s.toFixed(1)} s` : ""}  ${salida}\n           hook ${datos.hook_elegido! + 1}: ${datos.hook ?? "(ninguno pasó: titular)"}`);
  }
  process.exit(0);
}

if (modo === "voz") {
  const { datosDeEvento } = await import("../lib/pildoras/hechos.ts");
  const { guionNarrado } = await import("../lib/pildoras/guion.ts");
  const { locutorDesdeEntorno } = await import("../lib/pildoras/voz.ts");
  const { htmlPildora } = await import("../lib/pildoras/plantilla.ts");
  const { renderizarMp4, DIR_MP4 } = await import("../lib/pildoras/render.ts");
  const { mkdir, writeFile } = await import("node:fs/promises");
  const locutor = locutorDesdeEntorno();
  if (!locutor) { console.error("Falta ELEVENLABS_API_KEY en el .env de la raíz (y, opcional, ELEVENLABS_VOICE_ID)."); process.exit(1); }
  const etiqueta = e.replace(/[^\w-]/g, "-").slice(0, 40);
  // Hecho sintético: rechazo por cupo de $30.000.000 en agua. Texto fijo con la forma del que redacta Claude.
  const { datos } = datosDeEvento("prueba-voz", { id: "prueba", ts: new Date().toISOString(), tipo: "RECHAZO", rubro: "AGUA",
    monto: 30_000_000, regla: "CUPO", tipo_intentado: "ASIGNACION" });
  const texto = { titular: "Se detuvo una compra sin cupo",
    frase: "Este dinero no salió porque el agua ya había llegado a su límite y sigue protegido.",
    regla_en_claro: "Ningún rubro puede gastar más de lo que tiene asignado." };
  const guion = guionNarrado(datos, texto);
  console.log(`Guion (${guion.length} caracteres):\n  ${guion}\nVoz: ${locutor.modelo} · ${locutor.voz}`);
  const n = await locutor.narrar(guion);
  await mkdir(DIR_MP4, { recursive: true });
  await writeFile(resolve(DIR_MP4, `voz-${etiqueta}.mp3`), n.mp3);
  console.log(`Audio: ${n.duracion_s.toFixed(1)} s → web/public/pildoras/voz-${etiqueta}.mp3`);
  if (extra === "mp4") {
    const ruta = await renderizarMp4(htmlPildora(datos, texto, { src: "./assets/voz.mp3", duracion_s: n.duracion_s }),
      `voz-${etiqueta}`, [{ nombre: "voz.mp3", datos: n.mp3 }]);
    console.log(`Video: web/public${ruta}`);
  }
  process.exit(0);
}

if (modo === "muestra") {
  const { leer } = await import("../lib/publico/ch.ts");
  const { fuentePublica } = await import("../lib/pildoras/fuente.ts");
  const { datosDeEvento, numerosDe, REGLA_CLARA, TIPOS_EVENTO } = await import("../lib/pildoras/hechos.ts");
  const { verificarTexto } = await import("../lib/pildoras/verificar.ts");
  const { htmlPildora } = await import("../lib/pildoras/plantilla.ts");
  const { renderizarMp4 } = await import("../lib/pildoras/render.ts");
  const { guionNarrado } = await import("../lib/pildoras/guion.ts");
  const locutor = (await import("../lib/pildoras/voz.ts")).locutorDesdeEntorno();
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
    const voz = locutor ? await locutor.narrar(guionNarrado(datos, texto)) : undefined;
    const ruta = await renderizarMp4(htmlPildora(datos, texto, voz && { src: "./assets/voz.mp3", duracion_s: voz.duracion_s }),
      `muestra-${ev.tipo.toLowerCase()}-${id.replace(/[^\w-]/g, "-").slice(-40)}`, voz ? [{ nombre: "voz.mp3", datos: voz.mp3 }] : []);
    console.log(`${ev.tipo.padEnd(10)} ${datos.cifra.padStart(16)}  web/public${ruta}`);
  }
  process.exit(0);
}

if (modo === "secop" && e === "senales") {
  const { senalesSinPildora } = await import("../lib/pildoras/fuente.ts");
  const xs = await senalesSinPildora(Number(extra ?? 10) || 10).catch((err: Error) => {
    console.error(`No se pudo leer ClickHouse (CLICKHOUSE_URL en el .env de la raíz): ${err.message}`);
    process.exit(1);
  });
  if (!xs.length) console.log("No hay señales abiertas sin píldora. ¿Corriste db/ingesta_secop.sh y db/agentes/correr.sh?");
  for (const x of xs) console.log(`${x.alerta_id.padEnd(28)} ${x.detalle.slice(0, 110)}`);
  process.exit(0);
}

const { generar } = await import("../lib/pildoras/generar.ts");
const { PILDORA_SECOP } = await import("../lib/pildoras/config.ts");
const { depsReales } = await import("../lib/pildoras/servicio.ts");
let deps;
try { deps = depsReales(); } catch (err) { console.error((err as Error).message); process.exit(1); }
const pedido = modo === "diario"
  ? { emergencia_id: e, fecha: extra ?? hoy, generada_por: "sistema" }
  : modo === "evento" && extra ? { emergencia_id: e, evento_id: extra, generada_por: "sistema" }
  // SECOP (ADR 0009): «secop panorama [fecha]» o «secop <id de la señal>» (los ids los lista «secop senales»).
  : modo === "secop" && e === "panorama" ? { emergencia_id: PILDORA_SECOP.emergencia, fecha: extra ?? hoy, generada_por: "sistema" }
  : modo === "secop" ? { emergencia_id: PILDORA_SECOP.emergencia, evento_id: e, generada_por: "sistema" } : null;
if (!pedido) { console.error(`modo desconocido o falta evento_id: ${modo}`); process.exit(2); }
const r = await generar(pedido, deps);
if (r.ok) console.log(`${r.repetida ? "Ya existía" : "BORRADOR"}${r.voz ? " con voz" : ""} ${r.id}: web/public${r.mp4}  → aprobar en /pildoras/cola${r.aviso ? `\n${r.aviso}` : ""}`);
else { console.error(`No se generó${r.id ? ` (${r.id}, RECHAZADA por el verificador)` : ""}: ${r.motivo}`); process.exit(1); }
process.exit(0);
