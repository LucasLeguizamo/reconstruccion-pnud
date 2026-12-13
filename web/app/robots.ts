import type { MetadataRoute } from 'next';
import { indexable, origenSitio } from '../lib/seo.ts';

export default function robots(): MetadataRoute.Robots {
  if (!indexable()) return { rules: { userAgent: '*', allow: '/' } };
  return {
    // Permitir rastrear login y cola para que el buscador pueda leer su noindex.
    rules: { userAgent: '*', allow: '/' },
    sitemap: new URL('/sitemap.xml', origenSitio()).href,
  };
}
