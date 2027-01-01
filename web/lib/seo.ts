import type { Metadata } from "next";

export const NOMBRE = "Control Previo";
export const REPOSITORIO = "https://github.com/LucasLeguizamo/reconstruccion-pnud";
export const DESCRIPCION = "Control previo del gasto de emergencias en Colombia: cupos por rubro, libro auditable y observación de contratos SECOP II con ClickHouse.";

// Un único origen explícito: nunca inferirlo del Host recibido ni de una URL de preview.
export function origenSitio(env: Record<string, string | undefined> = process.env): URL | undefined {
  if (!env.SITE_URL) return undefined;
  const url = new URL(env.SITE_URL);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error("SITE_URL debe ser un origen HTTP(S), sin credenciales, ruta, query ni fragmento.");
  }
  return url;
}

export function indexable(env: Record<string, string | undefined> = process.env): boolean {
  const url = origenSitio(env);
  return Boolean(url && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
    (env.VERCEL_ENV ? env.VERCEL_ENV === 'production' : env.NODE_ENV === 'production'));
}

export const PAGINAS = {
  '/bogota': {
    titulo: '¿En qué se gasta la plata de Bogotá? Contratos del Distrito',
    descripcion: 'Mira en lenguaje sencillo los contratos recientes de Bogotá: para qué son, a quién se contrató, cuánto cuestan y cómo se escogió. Busca por tu localidad.',
  },
  '/cuadre': {
    titulo: 'Control previo y cupos del gasto de emergencias',
    descripcion: 'Consulta el cuadre por rubro, el total vigente y los movimientos del libro. La compuerta registra cada asignación y cada rechazo con su regla.',
  },
  '/observacion': {
    titulo: 'Contratos de urgencia manifiesta en SECOP II',
    descripcion: 'Explora contratos públicos de urgencia manifiesta y alertas explicables. La observación externa informa y no bloquea contratos ni declara irregularidades.',
  },
  '/auditoria': {
    titulo: 'Auditoría explicable de contratos SECOP II',
    descripcion: 'Consulta hallazgos por contrato, su regla, valor y umbral, con desglose del score y régimen de contratación. Los indicadores requieren revisión humana.',
  },
  '/proveedores': {
    titulo: 'Proveedores y señales de riesgo verificables',
    descripcion: 'Consulta el estado de validación de proveedores y sus señales de riesgo con fuente y fecha. Los datos simulados se identifican en la consulta pública.',
  },
  '/factura': {
    titulo: 'Facturas, constancias de recibido y pagos',
    descripcion: 'Sigue el ciclo de asignación, factura, constancia de recibido y pago. Consulta las retenciones por duplicados, sobreprecio y reglas de la compuerta.',
  },
  '/parametros': {
    titulo: 'Parámetros y reglas del control previo',
    descripcion: 'Consulta pesos, topes y umbrales versionados por emergencia, su vigencia y su historial. Cada regla del control previo tiene parámetros explicables.',
  },
  '/pildoras': {
    titulo: 'Videos del gasto de emergencias para la ciudadanía',
    descripcion: 'Videos aprobados sobre hechos del libro: gastos detenidos, rubros reabiertos y movimientos de recursos. Las cifras salen del libro y el texto se revisa.',
  },
  '/pqr': {
    titulo: 'PQR a la Contraloría con evidencia del libro',
    descripcion: 'Conoce cómo se preparan peticiones, quejas y denuncias con reglas y evidencia del libro. Una persona revisa y radica; el sistema nunca envía la denuncia.',
  },
  '/proyectos': {
    titulo: 'Proyectos y contratos de la emergencia, sin cuenta',
    descripcion: 'Consulta qué se contrató, dónde, con quién y por cuánto, y los hallazgos ciudadanos confirmados. Para aportar evidencia hace falta una cuenta verificada.',
  },
  '/pqrs': {
    titulo: 'Peticiones, quejas y reclamos a las entidades',
    descripcion: 'Radica una petición, queja, reclamo, sugerencia o denuncia sobre el gasto de la emergencia, incluso anónima, y sigue su respuesta con el radicado y el código.',
  },
} as const;

export type RutaPublica = keyof typeof PAGINAS;

export function metadatosPagina(ruta: RutaPublica): Metadata {
  const pagina = PAGINAS[ruta];
  const origen = origenSitio();
  const url = origen ? new URL(ruta, origen).href : undefined;
  const titulo = `${pagina.titulo} | ${NOMBRE}`;
  return {
    title: pagina.titulo,
    description: pagina.descripcion,
    alternates: url ? { canonical: url } : undefined,
    openGraph: {
      type: 'website', locale: 'es_CO', siteName: NOMBRE,
      title: titulo, description: pagina.descripcion, url,
      images: origen ? [{ url: new URL('/opengraph-image', origen).href, alt: `${NOMBRE}: control previo del gasto de emergencias` }] : [],
    },
    twitter: {
      card: 'summary_large_image', title: titulo, description: pagina.descripcion,
      images: origen ? [new URL('/opengraph-image', origen).href] : [],
    },
  };
}

export function datosEstructurados() {
  const origen = origenSitio();
  if (!origen || !indexable()) return undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': new URL('/#website', origen).href,
    name: NOMBRE,
    url: new URL('/cuadre', origen).href,
    description: DESCRIPCION,
    inLanguage: 'es-CO',
    isBasedOn: {
      '@type': 'SoftwareSourceCode', name: NOMBRE,
      codeRepository: REPOSITORIO,
      license: `${REPOSITORIO}/blob/main/LICENSE`,
      programmingLanguage: ['TypeScript', 'SQL'],
    },
  };
}
