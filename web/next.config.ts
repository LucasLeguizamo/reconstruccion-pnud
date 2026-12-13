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
  // La API pública, /cuadre, /auditoria y /proveedores leen las consultas de ../db/queries del disco: entran en el
  // trazado de toda función (en Vercel no hay otro disco que el del paquete).
  outputFileTracingRoot: join(import.meta.dirname, ".."),
  outputFileTracingIncludes: { "/**": ["../db/queries/*.sql"] },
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
