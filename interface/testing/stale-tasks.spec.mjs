import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';
import { createTestDirectory, startTestCore } from '../../core/server/testing/harness.ts';

test('operators can cancel Tasks during lost Asset contact', async t => {
  const dataDir = await createTestDirectory('atlas-ui-stale-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ open: true }));
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const registration = await gateway.register({
    description: { type: 'quadcopter', commands: ['move-to'], reports: ['position'], settings: [] }, availableCommands: ['move-to']
  });
  assert.equal(registration.status, 201);
  const { assetId } = registration.body;
  const assetPath = '/assets/' + assetId;
  assert.equal((await gateway.send(assetPath + '/reports/contact', { inContact: true })).status, 201);

  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
    args: ['--enable-unsafe-swiftshader']
  });
  try {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(12000);
    await setInitialMapPreferences(page);
    await page.goto(new URL('/map', core.url).href);
    await page.getByRole('button', { name: /^Quadcopter / }).click();
    await page.getByRole('button', { name: /^Inspect Quadcopter / }).click();
    const queue = page.getByRole('region', { name: 'Task queue' });
    const map = page.locator('.atlas-map canvas');
    async function move(position) {
      const created = page.waitForResponse(response =>
        new URL(response.url()).pathname === '/tasks' && response.request().method() === 'POST');
      await map.click({ button: 'right', position });
      await page.getByRole('menuitem', { name: 'Move To', exact: true }).click();
      const response = await created;
      assert.equal(response.status(), 201);
      return response.json();
    }

    const first = await move({ x: 400, y: 310 });
    assert.equal(first.command.altitude, 0, 'Movement is available before a position report');
    assert.equal((await gateway.send(assetPath + '/reports/position', { latitude: 42, longitude: 179.9999, altitude: 25, heading: 0 })).status, 201);
    await page.getByText('25 m', { exact: true }).waitFor();
    const second = await move({ x: 560, y: 370 });
    assert.equal(second.command.altitude, 25);
    assert.ok(second.command.longitude < -179, 'Move To crosses the antimeridian');
    await queue.getByRole('listitem').nth(1).waitFor();

    assert.equal((await gateway.send(assetPath + '/reports/contact', { inContact: false })).status, 201);
    await queue.getByText('Stale · last known Task queue').waitFor();
    assert.equal(await queue.getByRole('button', { name: 'Move Task 1 down' }).isDisabled(), true);

    const fromQueue = page.waitForResponse(response => new URL(response.url()).pathname === '/tasks/' + first.taskId + '/cancel');
    await queue.getByRole('button', { name: 'Cancel Task 1' }).click();
    assert.equal((await fromQueue).status(), 202);

    await queue.getByText('Cancel requested', { exact: true }).waitFor();
    const fromMap = page.waitForResponse(response => new URL(response.url()).pathname === '/tasks/' + second.taskId + '/cancel');
    await page.getByRole('img', { name: 'Waypoint 2', exact: true }).click({ button: 'right' });
    assert.equal((await fromMap).status(), 202);
  } finally {
    await browser.close();
  }
});
