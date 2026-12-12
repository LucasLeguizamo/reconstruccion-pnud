import { CORS } from "@/lib/publico/http.ts";
import { OPENAPI } from "@/lib/publico/openapi.ts";

// Índice de la API: qué hay y dónde está la descripción completa.
export function GET() {
  return Response.json(
    {
      descripcion: OPENAPI.info.description,
      solo_lectura: true,
      openapi: "/api/v1/openapi.json",
      llms: "/llms.txt",
      endpoints: Object.keys(OPENAPI.paths),
    },
    { headers: { ...CORS, "Cache-Control": "public, max-age=300" } },
  );
}
