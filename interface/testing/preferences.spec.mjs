import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to an isolated running demo');
const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader']
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(30_000);
  await setInitialMapPreferences(page, { basemap: 'dark' });
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  const pixel = Buffer.from(png, 'base64');
  await page.route('**/example-tiles/**', route => route.fulfill({ contentType: 'image/png', body: pixel }));
  await page.goto(new URL('/map', origin).href);
  const settings = page.getByRole('button', { name: 'Settings', exact: true });
  await settings.click();
  for (const label of ['3D terrain', '3D aircraft']) {
    assert.equal(await page.getByLabel(label, { exact: true }).isChecked(), true, label);
    await page.getByLabel(label, { exact: true }).uncheck();
  }
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  const rover = page.locator('.asset-row').filter({ hasText: 'Rover' });
  await rover.dblclick();
  const name = await rover.locator('b').innerText();
  await settings.click();
  await page.getByLabel('Silhouette outline').check();
  await page.getByLabel('Asset names').uncheck();
  await page.getByLabel('Degrees, minutes, seconds', { exact: true }).check();
  await page.getByLabel('Custom tiles').check();
  const tiles = page.waitForRequest(request => request.url().includes('/example-tiles/'));
  const url = page.getByLabel('Custom tile URL');
  await url.fill('/example-tiles/{z}/{x}/{y}.png');
  await url.press('Tab');
  await tiles;
  await page.locator('.atlas-map canvas').hover();
  await page.getByRole('tooltip').filter({ hasText: name }).waitFor();
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await page.getByRole('heading', { name, exact: true }).waitFor();
  const position = await page.locator('dt', { hasText: 'Position' }).locator('+ dd').innerText();
  assert.match(position, /[′'″"]/);
  const goto = page.getByLabel('Go to coordinates', { exact: true });
  await goto.fill('-73, 42');
  await goto.press('Enter');
  const center = page.getByLabel('Map center coordinates', { exact: true });
  await center.getByText(/73°.*W.*42°.*N/).waitFor();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Globe', { exact: true }).check();
  await page.reload();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  for (const label of ['Custom tiles', 'Degrees, minutes, seconds', 'Silhouette outline', 'Globe'])
    assert.equal(await page.getByLabel(label, { exact: true }).isChecked(), true, label);
  for (const label of ['3D terrain', '3D aircraft', 'Asset names'])
    assert.equal(await page.getByLabel(label, { exact: true }).isChecked(), false, label);
  console.log('Verified custom tile requests, camera and selection after switching, coordinate format, and saved preferences.');
} finally {
  await browser.close();
}
