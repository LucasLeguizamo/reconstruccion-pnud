import { responder } from "@/lib/publico/http.ts";
import * as d from "@/lib/publico/datos.ts";

export async function GET(req: Request) {
  return responder(req, (sp) => d.auditoriaContratos(sp));
}
