// Vigía de prensa desde la terminal (PARAMETROS §27). El servidor lo corre solo una vez al día; esto lo corre ya.
//
//   node scripts/vigia-prensa.ts <emergencia>     busca prensa de los hallazgos del día y genera las píldoras en BORRADOR
//   node scripts/vigia-prensa.ts todas            igual que el programador: emergencias que hoy no corrieron (respeta vigia_hora)
//   node scripts/vigia-prensa.ts <emergencia> --simular   solo lista los hallazgos que buscaría hoy; no busca ni escribe
//
// pnpm vigia:prensa <emergencia>. Lee ../.env o $ENV_FILE; exige ANTHROPIC_API_KEY.
import { resolve } from "node:path";

try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(import.meta.dirname, "../../.env")); } catch {}
const [e, opcion] = process.argv.slice(2);
if (!e) {
  console.error("uso: node scripts/vigia-prensa.ts <emergencia>|todas");
  process.exit(2);
}
const { delDia, depsVigia, pasadaVigia, vigilar } = await import("../lib/vigia/vigia.ts");
if (opcion === "--simular") {
  for (const h of await delDia(e)) console.log(`${h.origen.padEnd(8)} ${h.origen_id}  ${h.regla}  ${h.monto ? `$${h.monto.toLocaleString("es-CO")}` : ""}  ${h.contratista || "(sin proveedor publicable)"}  ${h.municipio}`);
  process.exit(0);
}
try {
  const r = e === "todas" ? await pasadaVigia() : [await vigilar(e, await depsVigia())];
  if (typeof r === "string") console.log(r);
  else for (const c of r)
    console.log(`${c.emergencia_id}: ${c.hallazgos} hallazgos, ${c.con_noticias} con prensa, ${c.denuncias} PQR en borrador, ${c.pildoras} píldoras` +
      (c.notas.length ? `\n  ${c.notas.join("\n  ")}` : ""));
} catch (err) {
  console.error((err as Error).message);
  process.exit(1);
}
process.exit(0);
