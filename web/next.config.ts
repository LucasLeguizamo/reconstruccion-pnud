import type { NextConfig } from "next";

// Credenciales de ClickHouse en el .env de la raíz del repo (el mismo que usan los scripts de db/).
try {
  process.loadEnvFile("../.env");
} catch {}

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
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
