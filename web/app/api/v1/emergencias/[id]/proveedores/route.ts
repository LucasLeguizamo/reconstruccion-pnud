import { responder } from "@/lib/publico/http.ts";
import * as d from "@/lib/publico/datos.ts";

export async function GET(req: Request, ctx: RouteContext<"/api/v1/emergencias/[id]/proveedores">) {
  const { id } = await ctx.params;
  return responder(req, () => d.proveedores(id));
}
