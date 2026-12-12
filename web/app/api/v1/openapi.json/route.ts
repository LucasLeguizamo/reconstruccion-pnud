import { CORS } from "@/lib/publico/http.ts";
import { OPENAPI } from "@/lib/publico/openapi.ts";

// Documento estático: se prerenderiza en el build.
export function GET() {
  return Response.json(OPENAPI, { headers: { ...CORS, "Cache-Control": "public, max-age=300" } });
}
