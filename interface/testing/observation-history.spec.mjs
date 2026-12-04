import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { createTestDirectory, setupAdmin, startTestCore } from '../../core/server/testing/harness.ts';
import { pointObservation } from '../../core/server/testing/point-observation.ts';
import { setInitialMapPreferences } from './map-preferences.mjs';

test('Observation history loads and catches up while new samples arrive', { timeout: 30000 }, async t => {
  const dataDir = await createTestDirectory('atlas-ui-history-');
  const password = randomUUID();
  setupAdmin(dataDir, 'demo', password);
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const { status, body } = await gateway.register({
    description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] }, availableCommands: []
  });
  assert.equal(status, 201);
  const publish = async sample => {
    const response = await gateway.send('/assets/' + body.assetId + '/reports/observation', {
      ...pointObservation,
      detectedKind: 'unknown', description: 'Live weather report', threadId: body.assetId + '.1',
      observedAt: `2026-11-29T12:00:0${sample}.000Z`
    });
    assert.equal(response.status, 201);
  };
  await publish(1);

  const browser = await chromium.launch({ channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ ignoreHTTPSErrors: true });
  const initialResponse = Promise.withResolvers();
  const releaseInitial = Promise.withResolvers();
  const releaseRefresh = Promise.withResolvers();
  try {
    page.setDefaultTimeout(10000);
    await setInitialMapPreferences(page, { basemap: 'dark', terrain: false });
    let requests = 0;
    await page.route('**/observations/history?*', async route => {
      if (++requests === 1) {
        const response = await route.fetch();
        initialResponse.resolve();
        await releaseInitial.promise;
        await route.fulfill({ response });
      } else {
        await releaseRefresh.promise;
        await route.continue();
      }
    });
    await page.goto(new URL('/map', core.url).href);
    await page.getByLabel('API key').fill(core.apiKey);
    await page.getByLabel('Username').fill('demo');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Observations', exact: true }).click();
    const row = page.getByRole('button', { name: /Live weather report/ });
    await row.click();
    await initialResponse.promise;
    await publish(2);
    // The row shows the newest sample's time of day; its selected details repeat the full timestamp.
    await row.getByText('12:00:02 UTC', { exact: true }).waitFor();
    await publish(3);
    await row.getByText('12:00:03 UTC', { exact: true }).waitFor();

    const history = page.getByRole('region', { name: 'Thread history' });
    releaseInitial.resolve();
    await history.getByText(/12:00:01/).waitFor();
    releaseRefresh.resolve();
    await history.getByText(/12:00:03/).waitFor();
    assert.equal(await history.getByRole('listitem').count(), 3);
    assert.equal(requests, 2);
  } finally {
    releaseInitial.resolve();
    releaseRefresh.resolve();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await browser.close();
  }
});
