import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  await page.goto(new URL('/map', process.env.ATLAS_INTERFACE_URL).href);
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  const reports = page.getByRole('list', { name: 'Observation feed' });
  const reading = reports.getByRole('button', { name: /^MeadowPoint|^Meadow Point/ });
  await reading.waitFor();
  await reports.getByRole('button', { name: /Wind direction/ }).waitFor();
  await reports.getByRole('button', { name: /Rain curtain/ }).waitFor();
  await reports.getByRole('button', { name: /Fog boundary/ }).waitFor();
  const points = page.locator('.observation-point');
  await points.nth(1).waitFor();
  assert.equal(await reports.getByRole('listitem').count(), 7);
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
  await page.getByLabel('Points', { exact: true }).uncheck();
  await points.first().waitFor({ state: 'detached' });
  await reading.hover();
  await points.first().waitFor();
  assert.equal(await points.count(), 1);
  await page.getByRole('heading', { name: 'Observations' }).hover();
  await points.first().waitFor({ state: 'detached' });
  await reading.click();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download attachment' }).click();
  const photo = await readFile(await (await download).path());
  assert.equal(photo.subarray(0, 15).toString(), 'P5\n256 256\n255\n');
  await page.getByRole('button', { name: 'Assets', exact: true }).click();
  await page.getByRole('button', { name: /^Sensor / }).click();
  await points.first().waitFor();
  assert.equal(await points.count(), 1);
  console.log('Verified feed, visibility, temporary preview, source selection and attachment bytes.');
} finally {
  await browser.close();
}
