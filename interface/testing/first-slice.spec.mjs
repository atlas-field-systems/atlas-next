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
  let rover;
  await page.routeWebSocket(/\/events\?/, (route) => {
    connection = route;
    const core = route.connectToServer();
    core.onMessage(frame => {
      const picture = JSON.parse(frame);
      if (picture.type === 'picture')
        rover = picture.assets.find(asset => asset.description.type === 'rover');
      route.send(frame);
    });
  });
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);
  const row = page.getByRole('button', { name: /^Rover / });
  await row.waitFor();
  assert.equal(await page.locator('.asset-row').count(), 4);
  const name = await row.locator('b').innerText();
  const position = await row.locator('small').innerText();
  await row.dblclick();
  await page.getByRole('button', { name: 'Inspect ' + name }).waitFor();
  await page.getByLabel('Map center coordinates', { exact: true }).getByText(position, { exact: true }).waitFor();
  const canvas = page.getByRole('region', { name: 'Map', exact: true }).filter({ visible: true }).last();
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

  connection.send(JSON.stringify({
    type: 'pictureChange',
    changed: { assets: [{ ...rover, reports: { ...rover.reports, battery: { percent: 101 } } }] },
    removed: {}
  }));
  await page.getByRole('status').filter({ hasText: 'Reconnecting' }).waitFor({ timeout: 5000 });
  await page.getByRole('heading', { name, exact: true }).waitFor();
  assert.match(await page.locator('.asset-details').innerText(), /Battery\s+(?:\d{1,2}|100)%/);
  await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
  console.log('Verified an invalid Asset battery report keeps the last picture until a fresh snapshot.');
} finally {
  await browser.close();
}
