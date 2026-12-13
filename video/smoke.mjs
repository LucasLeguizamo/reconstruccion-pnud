// Comprueba las APIs de captura sin base, credenciales ni servicios externos.
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  // Mismo viewport y escala que capturar.ts (PARAMETROS §24).
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  const page = await context.newPage();
  await page.goto('data:text/html;charset=utf-8,' + encodeURIComponent('<label>Dato sintético<input aria-label="Dato sintético"></label><button>Comprobar</button><output></output>'));
  await page.getByRole('textbox', { name: 'Dato sintético' }).fill('prueba');
  await page.getByRole('button', { name: 'Comprobar' }).click();
  assert.equal(await page.getByRole('textbox').inputValue(), 'prueba');
  const box = await page.getByRole('button').boundingBox();
  assert.ok(box && box.width > 0 && box.height > 0);
  const png = await page.screenshot();
  assert.equal(png.readUInt32BE(16), 1920);
  assert.equal(png.readUInt32BE(20), 1080);
  console.log('Chrome, navegación, selectores, entrada, clic y captura: OK');
  await context.close();
} finally {
  await browser.close();
}
