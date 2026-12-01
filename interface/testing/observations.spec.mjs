import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  // The demo's camera fit can put an Asset label over an Observation marker.
  await setInitialMapPreferences(page, { basemap: 'dark', terrain: false, showAssetLabels: false });
  await page.goto(new URL('/map', process.env.ATLAS_INTERFACE_URL).href);
  const observations = page.getByRole('button', { name: 'Observations', exact: true });
  const reports = page.getByRole('list', { name: 'Observation feed' });
  const reading = reports.getByRole('button', { name: /^MeadowPoint|^Meadow Point/ });
  const wind = reports.getByRole('button', { name: /Wind direction/ });
  const canvas = page.locator('.atlas-map canvas');

  async function centerAt(longitude, latitude) {
    const input = page.getByLabel('Go to coordinates', { exact: true });
    await input.fill(longitude + ', ' + latitude);
    await input.press('Enter');
    const shown = Math.abs(longitude).toFixed(5) + '° W, ' + latitude.toFixed(5) + '° N';
    await page.getByLabel('Map center coordinates').getByText(shown, { exact: true }).waitFor();
  }

  await observations.click();
  await reading.waitFor();
  await observations.click();

  // Select a Point directly on the map with the Observation panel closed.
  await centerAt(-72.9916, 41.9988);
  await canvas.hover();
  await page.getByRole('tooltip').getByText('Meadow', { exact: true }).waitFor();
  await canvas.click();
  await reading.and(page.locator('[aria-pressed="true"]')).waitFor();
  await centerAt(-73.02, 42.02);
  await canvas.click();
  await reading.and(page.locator('[aria-pressed="false"]')).waitFor();

  // Click well away from the Range marker, on the reported ring.
  await centerAt(-72.99260, 41.99671);
  await canvas.click();
  const fog = reports.getByRole('button', { name: /Fog boundary/ });
  await fog.and(page.locator('[aria-pressed="true"]')).waitFor();
  await fog.click();

  for (const [label, longitude, latitude] of [
    ['Meadow trail from the quadcopter', -72.99092, 41.99777],
    ['Tree line from the fixed wing', -72.99739, 41.99989],
    ['Rain curtain', -72.99429, 42.00043],
    ['Meadow survey', -72.99790, 41.99487],
    ['Fog boundary', -72.99260, 41.99600]
  ]) {
    await centerAt(longitude, latitude);
    await canvas.hover();
    await page.getByRole('tooltip').getByText(label, { exact: true }).waitFor();
  }

  // A distant point along the bearing becomes clickable when its guide expands.
  await centerAt(-72.99963, 41.99534);
  await canvas.click();
  assert.equal(await wind.getAttribute('aria-pressed'), 'false');
  await wind.click();
  await canvas.click();
  assert.equal(await wind.getAttribute('aria-pressed'), 'true');
  await wind.click();

  assert.equal(await reports.getByRole('listitem').count(), 10);
  for (const [name, altitude, elevation, coordinates] of [
    [/Meadow trail from the quadcopter/, 400, -42, /72\.99240° W, 41\.99750° N/],
    [/Tree line from the fixed wing/, 450, -31, /72\.99500° W, 42\.00040° N/]
  ]) {
    const airborne = reports.getByRole('button', { name });
    await airborne.click();
    assert.match(await airborne.innerText(), new RegExp('Observer altitude · ' + altitude + ' m WGS84'));
    assert.match(await airborne.innerText(), coordinates);
    assert.match(await airborne.innerText(), new RegExp('Elevation · ' + elevation + '° ± 4°'));
    await airborne.click();
  }
  for (const label of ['Point ·', 'Bearing ·', 'Bearing + range ·', 'Range only ·', 'Area ·']) {
    await reports.getByText(label, { exact: false }).first().waitFor();
  }
  const thread = reports.getByRole('button', { name: /Cloud bank/ });
  assert.equal(await thread.count(), 1);
  assert.match(await thread.innerText(), /365 ± 2 m/);
  await thread.click();
  const history = page.getByRole('region', { name: 'Thread history' });
  await history.getByText('Range only · 365 ± 2 m', { exact: true }).waitFor();
  assert.deepEqual(await history.locator('li span').allTextContents(),
    [400, 380, 365].map(value => 'Range only · ' + value + ' ± 2 m'));
  await thread.click();
  await centerAt(-72.9916, 41.9988);
  const points = page.getByLabel('Points', { exact: true });
  const meadowTooltip = page.getByRole('tooltip').getByText('Meadow', { exact: true });
  await points.uncheck();
  await canvas.click();
  assert.equal(await reading.getAttribute('aria-pressed'), 'false');
  await meadowTooltip.waitFor({ state: 'hidden' });
  await points.check();
  await canvas.hover();
  await meadowTooltip.waitFor();
  await reading.click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Object' }).click();
  const photo = await readFile(await (await download).path());
  assert.equal(photo.subarray(0, 15).toString(), 'P5\n256 256\n255\n');

  // Focusing a bearing still works when the viewport straddles the antimeridian.
  await centerAt(-179.99999, 42);
  await wind.click();
  await wind.and(page.locator('[aria-pressed="true"]')).waitFor();
  console.log('Verified map selection, bearing guides across the antimeridian, feed visibility, history and Objects.');
} finally {
  await browser.close();
}
