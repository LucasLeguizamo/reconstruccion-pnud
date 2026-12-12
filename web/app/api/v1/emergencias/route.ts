import { responder } from "@/lib/publico/http.ts";
import { emergencias } from "@/lib/publico/datos.ts";

export async function GET(req: Request) {
  return responder(req, () => emergencias());
}
