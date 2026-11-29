import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to the running demo URL.');
const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader']
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const labelWarnings = [];
  page.on('console', message => {
    if (message.text().includes('layers[rl:labels].layout.text-offset')) labelWarnings.push(message.text());
  });
  let connection;
  await page.routeWebSocket(/\/events\?/, (route) => {
    connection = route;
    route.connectToServer();
  });
  await page.goto(new URL('/map', origin).href);
  const row = page.locator('.asset-row').first();
  await row.waitFor();
  assert.equal(await page.locator('.asset-row').count(), 4);
  const name = await row.locator('b').innerText();
  await row.dblclick();
  await page.getByRole('button', { name: 'Inspect ' + name }).waitFor();
  // The list double-click centers this Asset. Double-clicking that location opens its details.
  const canvas = page.locator('.atlas-map canvas');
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
  assert.deepEqual(labelWarnings, [], 'Asset labels must retain their offset on the map');
  console.log('Verified map inspection, selection after reopening, and Picture reconnection.');
} finally {
  await browser.close();
}
