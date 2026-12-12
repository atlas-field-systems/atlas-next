import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';
import { createTestDirectory, startTestCore } from '../../core/server/testing/harness.ts';

async function withQuadcopter(t, run) {
  const dataDir = await createTestDirectory('atlas-ui-stale-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ open: true }));
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const registration = await gateway.register({
    description: { type: 'quadcopter', commands: ['move-to'], reports: ['position', 'setting'], settings: ['pause'] },
    availableCommands: ['move-to']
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
    await run({ page, gateway, assetPath, core });
  } finally {
    await browser.close();
  }
}

test('operators can cancel Tasks during lost Asset contact', async t => {
  await withQuadcopter(t, async ({ page, gateway, assetPath }) => {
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
    assert.equal('altitude' in first.command, false, 'Unknown altitude must stay unspecified');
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
  });
});

test('a Rover can pause while two Quadcopter destinations wait in click order', async t => {
  await withQuadcopter(t, async ({ page, gateway, assetPath, core }) => {
    const rover = await gateway.register({
      description: { type: 'rover', commands: [], reports: ['setting'], settings: ['pause'] }, availableCommands: []
    });
    assert.equal(rover.status, 201);
    const roverPath = '/assets/' + rover.body.assetId;
    assert.equal((await gateway.send(roverPath + '/reports/contact', { inContact: true })).status, 201);

    const release = Promise.withResolvers();
    await page.route('**/tasks', async route => {
      await release.promise;
      await route.continue();
    }, { times: 1 });
    const map = page.locator('.atlas-map canvas');
    const place = x => map.click({ button: 'right', modifiers: ['Shift'], position: { x, y: 310 } });
    const firstRequest = page.waitForRequest('**/tasks');
    await place(400);
    const first = await firstRequest;
    const position = { latitude: 42, longitude: 20, altitude: 0, heading: 0 };
    assert.equal((await gateway.send(assetPath + '/reports/position', position)).status, 201);
    await page.getByText('0 m', { exact: true }).waitFor();
    await place(560);
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    assert.ok(await pause.isDisabled());
    await page.getByRole('button', { name: /All Assets/ }).click();
    await page.getByRole('button', { name: /^Rover / }).click();
    await page.getByRole('button', { name: /^Inspect Rover / }).click();
    assert.ok(await pause.isEnabled(), 'The Quadcopter request must not block the Rover');
    const paused = page.waitForResponse(response => response.url().endsWith(roverPath + '/settings'));
    await pause.click();
    assert.equal((await paused).status(), 202);

    const secondResponse = page.waitForResponse(response =>
      response.url().endsWith('/tasks') && response.request() !== first);
    release.resolve();
    const second = await secondResponse;
    assert.equal(second.status(), 201);
    const firstKey = first.headers()['idempotency-key'];
    const secondKey = second.request().headers()['idempotency-key'];
    assert.ok(firstKey && secondKey && firstKey !== secondKey);
    const firstTask = await (await first.response()).json();
    const secondTask = await second.json();
    assert.equal(secondTask.command.altitude, 0);
    const { body } = await core.commandInterface.send(assetPath + '/queue');
    assert.deepEqual(body.wanted, [firstTask.taskId, secondTask.taskId]);
  });
});

test('a lost Core reply releases Pause without resending an accepted Task', async t => {
  await withQuadcopter(t, async ({ page, core, assetPath }) => {
    const accepted = Promise.withResolvers();
    let requests = 0;
    await page.route('**/tasks', async route => {
      requests++;
      const response = await route.fetch();
      accepted.resolve(response);
      // Core accepted the Task. Leave the browser waiting for its reply.
    });
    await page.locator('.atlas-map canvas').click({ button: 'right', modifiers: ['Shift'], position: { x: 420, y: 310 } });
    assert.equal((await accepted.promise).status(), 201);
    const pause = page.getByRole('button', { name: 'Pause', exact: true });
    assert.ok(await pause.isDisabled());
    await page.getByText(/Outcome unknown/).waitFor({ timeout: 15000 });
    const paused = page.waitForResponse(response => response.url().endsWith(assetPath + '/settings'));
    await pause.click();
    assert.equal((await paused).status(), 202);
    assert.equal(requests, 1);
    assert.equal((await core.commandInterface.send('/tasks')).body.length, 1);
  });
});
