import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to the running demo URL.');
const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader']
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  let connection;
  await page.routeWebSocket(/\/events\?/, (route) => {
    connection = route;
    route.connectToServer();
  });
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);
  const row = page.locator('.asset-row').first();
  await row.waitFor();
  assert.equal(await page.locator('.asset-row').count(), 4);
  const name = await row.locator('b').innerText();
  await page.evaluate(async () => {
    const resource = performance.getEntriesByType('resource').find(entry => new URL(entry.name).pathname.endsWith('/maplibre-gl.js'));
    const { Map } = await import(resource.name);
    const original = Map.prototype.getCanvas;
    Map.prototype.getCanvas = function () {
      window.atlasTestMap = this;
      Map.prototype.getCanvas = original;
      return original.call(this);
    };
    window.dispatchEvent(new Event('resize'));
  });
  await row.dblclick();
  await page.getByRole('button', { name: 'Inspect ' + name }).waitFor();
  // The list double-click centers this Asset. Double-clicking that location opens its details.
  const canvas = page.locator('.atlas-map canvas');
  await page.waitForFunction(name => {
    const map = window.atlasTestMap;
    if (!map?.getLayer('rl:labels')) return false;
    const { x, y } = map.project(map.getCenter());
    const labelAt = point => map.queryRenderedFeatures(point, { layers: ['rl:labels'] })
      .some(feature => feature.properties._rl_label === name);
    return labelAt([x, y + 22]) && !labelAt([x, y]);
  }, name);
  await canvas.hover();
  await page.getByRole('tooltip').filter({ hasText: name }).waitFor({ timeout: 6000 });
  await canvas.dblclick();
  await page.getByRole('heading', { name, exact: true }).waitFor({ timeout: 6000 });
  assert.match(await page.locator('.asset-details').innerText(), /Battery\s+\d+%/);
  await page.getByRole('button', { name: 'Close panel' }).click();
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();

  await page.getByRole('button', { name: 'Tracks', exact: true }).click();
  await page.getByRole('complementary', { name: 'Tracks panel' }).getByText('Track display is in development.').waitFor();
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();

  connection.close();
  await page.getByRole('status').filter({ hasText: 'Reconnecting' }).waitFor();
  await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
  await page.getByRole('heading', { name, exact: true }).waitFor();
  console.log('Verified map inspection, selection after reopening, and Picture reconnection.');
} finally {
  await browser.close();
}
