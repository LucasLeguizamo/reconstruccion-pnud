import { responder } from "@/lib/publico/http.ts";
import { pqrPublicas } from "@/lib/publico/pqr.ts";

export async function GET(req: Request) {
  return responder(req, (sp) => pqrPublicas(sp));
}
