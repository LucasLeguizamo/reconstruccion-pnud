// Pregunta suelta a Jev desde la terminal: para desarrollo en Claude Code (probar una pregunta antes de versionarla)
// y para agentes con shell. Imprime el JSON de respuestas. Nada se persiste.
//
// Uso (desde web/):
//   node scripts/jev.ts pedido.json          # {"state": ..., "questions": {...}}
//   echo '{"state":"...","questions":{...}}' | node scripts/jev.ts
//   node scripts/jev.ts --comparabilidad par.json   # {"a": Linea, "b": Linea} → recomendación compuesta
// Lee ../.env o $ENV_FILE (TYPESAFE_API_KEY o JEV_KEY).
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

try { process.loadEnvFile(process.env.ENV_FILE ?? resolve(import.meta.dirname, "../../.env")); } catch {}
const { preguntar } = await import("../lib/jev/client.ts");
const { evaluarComparabilidad } = await import("../lib/jev/comparabilidad.ts");

const args = process.argv.slice(2);
const comp = args[0] === "--comparabilidad";
const archivo = comp ? args[1] : args[0];
const pedido = JSON.parse(archivo ? readFileSync(resolve(archivo), "utf8") : readFileSync(0, "utf8"));
const salida = comp ? await evaluarComparabilidad(pedido) : await preguntar(pedido.state, pedido.questions);
console.log(JSON.stringify(salida, null, 2));
