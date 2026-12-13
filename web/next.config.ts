import { join } from "node:path";
import type { NextConfig } from "next";
import { indexable } from "./lib/seo.ts";

// Credenciales de ClickHouse en el .env de la raíz del repo (el mismo que usan los scripts de db/).
try {
  process.loadEnvFile("../.env");
} catch {}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Sin esto, abrir el dev server por 127.0.0.1 o la IP de red bloquea HMR y la app no hidrata.
  allowedDevOrigins: ["127.0.0.1", "172.20.10.11"],
  // La API pública lee las consultas de ../db/queries del disco: entran en el trazado del despliegue.
  outputFileTracingRoot: join(import.meta.dirname, ".."),
  // Los paneles por actor (ADR 0029) leen el mismo 01_cuadre_actual.sql.
  outputFileTracingIncludes: Object.fromEntries(["/api/v1/**", "/api/sync", "/transparencia/**", "/tenant/**", "/contractors", "/pildoras/guion"]
    .map((r) => [r, ["../db/queries/*.sql"]])),
  // Evidencias de reportes ciudadanos, facturas y soportes viajan en server actions (fotos y PDF de varios MB).
  experimental: { serverActions: { bodySizeLimit: "20mb" } },
  // Lectura pública: CORS abierto solo para GET (también cubre el OPTIONS automático de Next).
  async headers() {
    const cors = [
      { key: "Access-Control-Allow-Origin", value: "*" },
      { key: "Access-Control-Allow-Methods", value: "GET, OPTIONS" },
      { key: "Access-Control-Allow-Headers", value: "Content-Type" },
    ];
    return [
      // Los bots deben poder rastrear para leer noindex, incluso en un preview enlazado.
      ...(!indexable() ? [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex" }] }] : []),
      { source: "/api/v1/:path*", headers: [...cors, { key: "X-Robots-Tag", value: "noindex" }] },
      { source: "/llms.txt", headers: cors },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
