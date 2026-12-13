// El vigía de las píldoras (ADR 0009): busca hechos nuevos sin píldora (libro, señales de SECOP, resumen del día,
// panorama) y los genera como BORRADOR. Nada se publica solo: COMUNICACIONES aprueba en /pildoras/cola.
//
//   node scripts/vigia.ts                una ronda y termina (para cron o el Programador de tareas)
//   node scripts/vigia.ts --cada [min]   una ronda cada N minutos (por defecto VIGIA.cada_min), hasta Ctrl+C
//   node scripts/vigia.ts --seco         solo muestra qué haría, sin llamar a Claude ni a ElevenLabs ni escribir nada
//   node scripts/vigia.ts --demo         una ronda con datos SINTÉTICOS y textos fijos (sin base, sin Claude): corre el
//                                        generar() real con su verificación y hooks, escribe cada píldora como HTML en
//                                        public/pildoras/vigia-demo/ y un index.html con el «feed» resultante
//   node scripts/vigia.ts --prueba [base] una ronda con los hechos REALES de la app que escribe en otra base (por defecto
//                                        pnud_prueba): un formato de cada tipo, HTML en public/pildoras/prueba/. Con
//                                        ANTHROPIC_API_KEY redacta Claude; sin ella, textos fijos (scripts/vigia-prueba.ts).
//                                        Con --mp4 graba además cada borrador como MP4 (necesita FFmpeg y Chrome);
//                                        con --regrabar vuelve a grabar también los que ya tenían MP4; --max N limita
//                                        cuántos (con ELEVENLABS_API_KEY cada uno se narra y gasta créditos);
//                                        --solo-grabar no genera píldoras nuevas, solo graba las que hay; --tipo SECOP solo esas
// Lee ../.env o $ENV_FILE. Sin ANTHROPIC_API_KEY solo funcionan --seco, --demo y --prueba.
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env")); } catch {}
const args = process.argv.slice(2);
const { VIGIA } = await import("../lib/pildoras/config.ts");
const { ronda, planear, informeTexto } = await import("../lib/pildoras/vigia.ts");
const ahora = () => new Intl.DateTimeFormat("es-CO", { timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short" }).format(new Date());

if (args.includes("--demo")) {
  const { demo } = await import("./vigia-demo.ts");
  await demo();
  process.exit(0);
}

const ip = args.indexOf("--prueba");
if (ip >= 0) {
  const db = args[ip + 1] && !args[ip + 1].startsWith("--") ? args[ip + 1] : "pnud_prueba";
  if (args.includes("--mp4")) console.log("Con --mp4: cada borrador sin video se graba como MP4 (≈ medio minuto cada uno).");
  const { prueba, redactorFijo } = await import("./vigia-prueba.ts");
  const { redactorClaude } = await import("../lib/pildoras/claude.ts");
  const { locutorDesdeEntorno } = await import("../lib/pildoras/voz.ts");
  const redactor = process.env.ANTHROPIC_API_KEY ? redactorClaude() : redactorFijo;
  console.log(`Prueba: lee los hechos de ${process.env.PNUD_DB ?? "pnud"}, escribe las píldoras en ${db} · textos: ${redactor.modelo}`);
  try {
    console.log(informeTexto(await prueba(db, redactor, { locutor: locutorDesdeEntorno() }, { mp4: args.includes("--mp4"), regrabar: args.includes("--regrabar"), max: args.includes("--max") ? Number(args[args.indexOf("--max") + 1]) : undefined, soloGrabar: args.includes("--solo-grabar"), tipo: args.includes("--tipo") ? args[args.indexOf("--tipo") + 1] : undefined, ids: args.includes("--id") ? args[args.indexOf("--id") + 1].split(",") : undefined }), ahora()).replace("/pildoras/cola", `/pildoras/cola con PNUD_DB=${db}`));
    console.log("  HTML en web/public/pildoras/prueba/");
  } catch (err) { console.error(`La prueba falló: ${(err as Error).message}`); process.exit(1); }
  process.exit(0);
}

const { candidatosVigia } = await import("../lib/pildoras/fuente.ts");
const leer = () => candidatosVigia().catch((err: Error) => {
  console.error(`No se pudo leer ClickHouse (CLICKHOUSE_URL en el .env de la raíz): ${err.message}`);
  process.exit(1);
});

if (args.includes("--seco")) {
  const { plan, omitidos, pendientes } = planear(await leer());
  console.log(`[vigía ${ahora()}] en seco: generaría ${plan.length}${pendientes ? ` (y ${pendientes} quedan para después)` : ""}`);
  for (const p of plan) console.log(`  → ${p.que}`);
  for (const o of omitidos) console.log(`  · ${o.que}: omitido, ${o.por}`);
  process.exit(0);
}

const { generar } = await import("../lib/pildoras/generar.ts");
const { depsReales } = await import("../lib/pildoras/servicio.ts");
let deps;
try { deps = depsReales(); } catch (err) { console.error((err as Error).message); process.exit(1); }
const una = async () => console.log(informeTexto(await ronda(leer, (p) => generar(p, deps)), ahora()));

const i = args.indexOf("--cada");
if (i < 0) { await una(); process.exit(0); }
const min = Number(args[i + 1]) > 0 ? Number(args[i + 1]) : VIGIA.cada_min;
console.log(`Vigía activo: una ronda cada ${min} min (Ctrl+C para detener).`);
// Rondas en serie: la siguiente empieza cuando termina la anterior, nunca dos a la vez.
for (;;) {
  await una().catch((err) => console.error(`[vigía ${ahora()}] la ronda falló: ${(err as Error).message}`));
  await new Promise((r) => setTimeout(r, min * 60_000));
}
