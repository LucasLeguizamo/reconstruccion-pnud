import { responder } from "@/lib/publico/http.ts";
import * as d from "@/lib/publico/datos.ts";

// A19 priorizada por System One (OBSERVACION). La ruta estática gana a [id]: «a19» nunca se lee como id de contrato.
export async function GET(req: Request) {
  return responder(req, (sp) => d.auditoriaA19(sp));
}
