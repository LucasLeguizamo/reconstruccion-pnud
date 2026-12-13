import type { MetadataRoute } from 'next';
import { indexable, origenSitio, PAGINAS } from '../lib/seo.ts';

export default function sitemap(): MetadataRoute.Sitemap {
  if (!indexable()) return [];
  // Solo vistas canónicas: ni la redirección de /, ni filtros, ni rutas de operación.
  // No inventar lastModified a partir de la fecha del build.
  return Object.keys(PAGINAS).map((ruta) => ({ url: new URL(ruta, origenSitio()).href }));
}
