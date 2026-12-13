# ADR-0019: Indexación de vistas públicas con un origen de publicación explícito

**Estado**: Aceptada
**Fecha**: 2026-12-12
**Relacionadas**: [0003](0003-lectura-publica-y-api-para-agentes.md), [PARAMETROS §23](../PARAMETROS.md#23-publicación-e-indexación-web)

## Contexto

Las vistas públicas compartían metadatos genéricos y no había sitemap ni política de rastreo. El dominio definitivo todavía no está establecido. Leer sin cuenta no implica que una página de operación o un borrador deba aparecer en resultados de búsqueda.

## Decisión

- Usar las convenciones nativas de metadatos de Next.js, sin dependencias adicionales ni consultas a ClickHouse para generar SEO.
- `SITE_URL` fija el único origen canónico. No se deduce del encabezado Host ni del hostname de un preview. Su valor se valida al cargar los metadatos.
- Las vistas públicas tienen título, descripción, canónica sin filtros y tarjetas sociales propios. El índice ofrece las vistas por defecto; los filtros y escenas se exploran en la app. No se crean páginas indexables por proveedor, factura o denuncia.
- Mantener `/` como redirección a `/cuadre`, según PLAN. El sitemap contiene únicamente las vistas públicas finales, sin fechas de actualización inventadas.
- Sin origen configurado o fuera de producción, declarar `noindex` en metadatos y encabezados HTTP y devolver un sitemap vacío. Permitir rastreo para que los buscadores lean las directivas `noindex`, también las de login y cola de aprobación. La API lleva `X-Robots-Tag: noindex` y conserva CORS y lectura pública.
- Describir el sitio y enlazar su código público con JSON-LD estático. No atribuir carácter oficial, licencia, aval institucional ni resultados de auditoría al proyecto.

## Alternativas descartadas

- Un dominio ficticio o localhost como canónico: genera referencias incorrectas.
- Indexar cada combinación de filtros: multiplica URLs sin una política editorial de páginas de detalle.
- Bloquear por robots las rutas que deben desindexarse en producción: impide leer su `noindex`.
- Cambiar la portada por una landing: modifica el recorrido acordado de la demo y excede este ajuste técnico.

## Consecuencias

La habilitación de indexación requiere definir el dominio y volver a compilar. El sitemap y los metadatos no garantizan indexación: tras publicar se debe comprobar disponibilidad, registrar el dominio y enviar el sitemap en las herramientas de buscadores. La lectura pública y las autorizaciones de escritura siguen las reglas existentes.
