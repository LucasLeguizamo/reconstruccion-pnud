// Auditoría histórica de la crisis con Croma, desde la consola (docs/AUDITORIA_CRISIS.md, PARAMETROS §21, ADR 0010). La lógica
// está en lib/auditoria/croma.ts, la misma que corre el cron de Vercel (ADR 0032); este script solo lee el .env y los argumentos.
//
// Uso (desde web/):
//   node scripts/auditoria.ts modificaciones --presupuesto 50 [--por-contrato 40]
//   node scripts/auditoria.ts proveedores --presupuesto 250 [--top 20] [--procuraduria 5]
//   node scripts/auditoria.ts nuevos --presupuesto 22 [--procuraduria 0]      (db/ciclo.sh, ADR 0022)
//   node scripts/auditoria.ts reputacion --presupuesto 5000                   (db/reputacion.sh, ADR 0023)
//   node scripts/auditoria.ts reputacion --presupuesto 15000 --motivo reputacion-pn-2026-12 --pn [--antecedentes procuraduria]
//     [--supersociedades] [--estimar]   (ADR 0034: corrida nombrada con presupuesto propio, persona natural de A32, Supersociedades)
//   node scripts/auditoria.ts historico --presupuesto 20000 [--hilos 6] [--evaluar]     (contratistas de antes del sismo, ADR 0035)
// Lee ../.env o $ENV_FILE; PNUD_DB elige la base (por defecto pnud).
import { resolve } from "node:path";

const RAIZ = resolve(import.meta.dirname, "../..");
process.loadEnvFile(process.env.ENV_FILE ?? resolve(RAIZ, ".env"));
// Después de cargar el .env: lib/ch.ts lee las credenciales al importarse.
const { auditarConCroma } = await import("../lib/auditoria/croma.ts");

const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : undefined; };
const optTxt = (k: string) => { const i = args.indexOf(`--${k}`); return i >= 0 ? String(args[i + 1] ?? "") : undefined; };
const flag = (k: string) => args.includes(`--${k}`);
const presupuesto = opt("presupuesto") ?? 0;
if (cmd !== "modificaciones" && cmd !== "proveedores" && cmd !== "nuevos" && cmd !== "reputacion" && cmd !== "historico" || !(presupuesto > 0)) {
  console.error("uso: node scripts/auditoria.ts modificaciones|proveedores|nuevos|reputacion|historico --presupuesto N [...]"); process.exit(2);
}
await auditarConCroma(cmd, { presupuesto, top: opt("top"), procuraduria: opt("procuraduria"), porContrato: opt("por-contrato"),
  motivo: optTxt("motivo"), pn: flag("pn"), antecedentes: optTxt("antecedentes") === "procuraduria" ? "procuraduria" : "completo",
  supersociedades: flag("supersociedades"), estimar: flag("estimar"), evaluar: flag("evaluar"), hilos: opt("hilos") });
