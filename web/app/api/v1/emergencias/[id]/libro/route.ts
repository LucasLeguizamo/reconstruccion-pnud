import { responder } from "@/lib/publico/http.ts";
import * as d from "@/lib/publico/datos.ts";

export async function GET(req: Request, ctx: RouteContext<"/api/v1/emergencias/[id]/libro">) {
  const { id } = await ctx.params;
  return responder(req, (sp) => d.libro(id, sp));
}
