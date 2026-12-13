import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { datosEstructurados, indexable, metadatosPagina, origenSitio, PAGINAS, type RutaPublica } from '../lib/seo.ts';
import robots from '../app/robots.ts';
import sitemap from '../app/sitemap.ts';

test('solo un origen explícito y válido puede habilitar indexación', () => {
  assert.equal(origenSitio({}), undefined);
  for (const SITE_URL of ['https://example.org/path', 'https://u:p@example.org', 'ftp://example.org', 'https://example.org?e=demo', 'https://example.org/#x', 'no-es-url']) {
    assert.throws(() => origenSitio({ SITE_URL }), SITE_URL);
  }
  for (const env of [
    {}, { NODE_ENV: 'production' },
    { SITE_URL: 'https://example.org', NODE_ENV: 'development' },
    { SITE_URL: 'https://example.org', NODE_ENV: 'production', VERCEL_ENV: 'preview' },
    { SITE_URL: 'https://example.org', NODE_ENV: 'production', VERCEL_ENV: 'development' },
    ...['localhost', '127.0.0.1', '[::1]'].map(host => ({ SITE_URL: `http://${host}`, NODE_ENV: 'production' })),
  ]) assert.equal(indexable(env), false);
  assert.equal(indexable({ SITE_URL: 'https://example.org/', NODE_ENV: 'production' }), true);
  assert.equal(indexable({ SITE_URL: 'https://example.org', VERCEL_ENV: 'production' }), true);
});

test('sitemap, canónicas, tarjetas y robots comparten origen; previews no publican URLs', () => {
  const anterior = { SITE_URL: process.env.SITE_URL, NODE_ENV: process.env.NODE_ENV, VERCEL_ENV: process.env.VERCEL_ENV };
  try {
    process.env.SITE_URL = 'https://example.org';
    process.env.VERCEL_ENV = 'production';
    const urls = sitemap().map(x => x.url);
    const esperadas = Object.keys(PAGINAS).map(ruta => `https://example.org${ruta}`);
    assert.deepEqual(urls, esperadas);
    assert.equal(robots().sitemap, 'https://example.org/sitemap.xml');
    for (const ruta of Object.keys(PAGINAS) as RutaPublica[]) {
      const m = metadatosPagina(ruta);
      assert.equal(m.alternates?.canonical, `https://example.org${ruta}`);
      assert.equal(m.openGraph?.url, m.alternates?.canonical);
      assert.ok(existsSync(new URL(`../app${ruta}/page.tsx`, import.meta.url)));
      assert.match(readFileSync(new URL(`../app${ruta}/page.tsx`, import.meta.url), 'utf8'), new RegExp(`metadatosPagina\\("${ruta}"\\)`));
    }
    assert.equal(new Set(Object.values(PAGINAS).map(x => x.titulo)).size, urls.length);
    assert.equal(datosEstructurados()?.url, 'https://example.org/cuadre');
    process.env.VERCEL_ENV = 'preview';
    assert.deepEqual(sitemap(), []);
    assert.deepEqual(robots(), { rules: { userAgent: '*', allow: '/' } });
    assert.equal(datosEstructurados(), undefined);
    delete process.env.SITE_URL;
    assert.deepEqual(sitemap(), []);
    assert.equal(metadatosPagina('/cuadre').alternates, undefined);
    for (const ruta of ['/login', '/pildoras/cola']) {
      assert.ok(!urls.some(url => new URL(url).pathname === ruta));
      assert.match(readFileSync(new URL(`../app${ruta}/page.tsx`, import.meta.url), 'utf8'), /index: false/);
    }
  } finally {
    for (const [clave, valor] of Object.entries(anterior)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  }
});
