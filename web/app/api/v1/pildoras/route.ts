import { responder } from "@/lib/publico/http.ts";
import { pildorasAprobadas } from "@/lib/publico/pildoras.ts";

export async function GET(req: Request) {
  return responder(req, (sp) => pildorasAprobadas(sp));
}
