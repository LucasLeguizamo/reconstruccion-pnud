import { responder } from "@/lib/publico/http.ts";
import * as d from "@/lib/publico/datos.ts";

export async function GET(req: Request, ctx: RouteContext<"/api/v1/emergencias/[id]/parametros">) {
  const { id } = await ctx.params;
  return responder(req, (sp) => d.parametros(id, d.fecha(sp.get("a_fecha"), "a_fecha")));
}
