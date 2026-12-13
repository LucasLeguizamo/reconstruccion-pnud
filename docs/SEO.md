# SEO y publicación

El dominio definitivo está pendiente. Los cambios preparan la indexación; no publican la app ni registran el sitio en buscadores. Decisión: [ADR 0019](adr/0019-indexacion-publica.md). Configuración: [PARAMETROS §23](PARAMETROS.md#23-publicación-e-indexación-web).

## Habilitar al publicar

Configurar `SITE_URL` con el origen real en las variables del despliegue **antes del build**. Usar HTTPS para la publicación. No poner una ruta, credenciales ni una dirección de preview. No hace falta modificar archivos `.env` del repositorio.

En Vercel, la indexación se habilita solo con `VERCEL_ENV=production`. En otro proveedor se requiere `NODE_ENV=production`; mantener `SITE_URL` sin configurar en staging. Volver a compilar después de cambiar el dominio o el entorno. `next start` sirve los metadatos generados en el build.

Sin esa configuración, las páginas y los encabezados HTTP indican `noindex` y `sitemap.xml` no contiene URLs. `robots.txt` permite el rastreo para que los buscadores puedan leer esa directiva. No se publican canónicas con un dominio supuesto. Los previews de Vercel indican `noindex` aunque hereden `SITE_URL`.

## Qué se publica

`web/lib/seo.ts` centraliza títulos, descripciones y rutas. Cada vista pública usa su canónica sin query y sus metadatos Open Graph y Twitter. El sitemap incluye `/cuadre`, `/observacion`, `/auditoria`, `/proveedores`, `/factura`, `/parametros`, `/pildoras` y `/pqr`. No incluye `/`, que redirige, ni combinaciones de filtros o escenas de demo. Las variantes de query se consolidan en la vista por defecto; no hay una estrategia de páginas de detalle indexables.

Login y cola de aprobación usan `noindex, follow`. Las respuestas `/api/v1/*` usan `X-Robots-Tag: noindex`; la API y su OpenAPI siguen disponibles para personas y agentes. `robots.txt` permite rastrearlas en producción para que se pueda leer la directiva. Estas directivas no sustituyen el control de acceso.

La imagen social se genera en `/opengraph-image` sin acceso a la base ni APIs externas. El JSON-LD describe el sitio y enlaza el repositorio, sin afirmar licencia ni aval del PNUD. `/llms.txt` mantiene el contrato de lectura para agentes; no sustituye el sitemap.

## Verificación del despliegue real

1. Ejecutar `pnpm exec next typegen`, `pnpm exec tsc --noEmit`, `pnpm test` y `pnpm build` desde `web/`.
2. Comprobar que `/` redirige a `/cuadre`, y que las vistas públicas responden correctamente sin sesión, con ClickHouse disponible. Revisar el HTML tanto con un navegador como con un user-agent de buscador.
3. Abrir `/robots.txt` y `/sitemap.xml`: deben usar el origen definitivo y omitir rutas de operación y filtros. Verificar que las canónicas coinciden con el sitemap.
4. Inspeccionar títulos, descripciones, canónicas, Open Graph y Twitter de cada vista. Verificar que `/login`, `/pildoras/cola` y la API indican `noindex`, y que las vistas públicas en producción permiten indexación.
5. Abrir `/opengraph-image` y validar el JSON-LD en [Schema Markup Validator](https://validator.schema.org/). El marcado no garantiza resultados enriquecidos.
6. Verificar la propiedad del dominio en [Google Search Console](https://search.google.com/search-console) y Bing Webmaster Tools. Enviar la URL definitiva de `/sitemap.xml` e inspeccionar `/cuadre`. Revisar errores de cobertura y disponibilidad de la base antes de solicitar indexación.

## Descubrimiento del repositorio

El README explica propósito, tecnologías, estado y límites, y enlaza instalación, arquitectura y API. GitHub tiene configurados la descripción y los topics `clickhouse`, `nextjs`, `typescript`, `open-data`, `public-procurement`, `colombia`, `govtech` y `transparency`. Cuando haya dominio definitivo, completar el enlace Website.

El código propio se publica bajo [licencia MIT](../LICENSE), elegida por el titular. Los materiales externos conservan sus condiciones, descritas en [THIRD_PARTY_NOTICES](../THIRD_PARTY_NOTICES.md). La descripción y los topics de GitHub identifican propósito y tecnologías; el enlace Website sigue pendiente del dominio definitivo.

## Referencias

- [Next.js: metadatos e imágenes sociales](https://nextjs.org/docs/app/getting-started/metadata-and-og-images).
- [Google: canónicas y consolidación de URLs](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls).
- [Google: crear y enviar un sitemap](https://developers.google.com/search/docs/crawling-indexing/sitemaps/build-sitemap).

Estas medidas facilitan el rastreo y la comprensión del contenido. La indexación efectiva depende del despliegue público y de los buscadores.
