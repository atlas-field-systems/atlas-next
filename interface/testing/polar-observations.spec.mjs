import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { createTestDirectory, startTestCore } from '../../core/server/testing/harness.ts';
import { pointObservation } from '../../core/server/testing/point-observation.ts';
import { setInitialMapPreferences } from './map-preferences.mjs';

test('polar Observations remain inspectable when the map cannot draw their guides', async t => {
  const dataDir = await createTestDirectory('atlas-ui-polar-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ open: true }));
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const registration = await gateway.register({
    description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] }, availableCommands: []
  });
  assert.equal(registration.status, 201);
  const path = '/assets/' + registration.body.assetId + '/reports/observation';
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
    args: ['--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true });
    page.setDefaultTimeout(10000);
    await setInitialMapPreferences(page, { basemap: 'dark', terrain: false });
    await page.goto(new URL('/map', core.url).href);
    await page.getByRole('button', { name: 'Observations', exact: true }).click();
    const errors = [];
    page.on('pageerror', error => {
      errors.push(error.message);
      t.diagnostic(error.message);
    });

    const position = { ...pointObservation.measurement, latitude: 90 };
    const observer = {
      latitude: -90, longitude: 40, altitude: { value: 450, error: 1 },
      horizontalError: { type: 'circle', radius: 5 }
    };
    const azimuth = { value: 40, error: 5 };
    const elevation = { value: -30, error: 5 };
    const range = { value: 170, error: 25 };
    const rows = [
      ['North Pole position', position],
      ['South Pole bearing', { type: 'bearing', observer, azimuth, elevation }],
      ['South Pole range', { type: 'range', observer, range }],
      ['South Pole bearing and range', { type: 'bearing-range', observer, azimuth, elevation, range }]
    ];
    for (const [description, measurement] of rows) {
      const response = await gateway.send(path, { ...pointObservation, description, measurement });
      assert.equal(response.status, 201);
      const row = page.getByRole('list', { name: 'Observation feed' }).getByRole('button')
        .filter({ has: page.getByText(description, { exact: true }) });
      await row.click();
      await row.and(page.locator('[aria-pressed="true"]')).waitFor();
    }
    await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
