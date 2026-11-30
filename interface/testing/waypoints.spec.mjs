import assert from 'node:assert/strict';
import protocol from '../../protocol/package.json' with { type: 'json' };
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to an isolated running demo');

const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader']
});
let page;
const taskIds = [];

try {
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(12000);
  // Hold subsequent real Picture frames so even a fast local acknowledgement
  // leaves time to inspect the intermediate wanted order on screen.
  let awaitingReorder;
  let hold = false;
  const deferred = [];
  await page.routeWebSocket(/\/events\?/, socket => {
    const core = socket.connectToServer();
    core.onMessage(frame => {
      if (hold) { deferred.push(() => socket.send(frame)); return; }
      socket.send(frame);
      if (!awaitingReorder || typeof frame !== 'string') return;
      const queues = JSON.parse(frame).changed?.taskQueues ?? [];
      if (queues.some(q => q.awaitingAsset && q.wanted.join() === awaitingReorder.join())) hold = true;
    });
  });
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);

  const asset = page.locator('.asset-row').filter({ hasText: 'Quadcopter' }).first();
  await asset.click();
  await page.getByRole('button', { name: /Inspect Quadcopter/ }).click();
  const queue = page.getByRole('region', { name: 'Task queue' });
  // Keep the same Tasks waiting while the browser checks reorder and cancellation.
  // On slower machines a moving Asset can otherwise finish and advance the queue.
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByText('Paused', { exact: true }).waitFor();
  const canvas = page.locator('.atlas-map canvas');
  const locations = [
    { x: 360, y: 270 },
    { x: 430, y: 310 },
    { x: 500, y: 350 }
  ];
  for (const location of locations) {
    const created = page.waitForResponse(response =>
      response.url().endsWith('/tasks') && response.request().method() === 'POST' && response.ok()
    );
    await canvas.click({ button: 'right', position: location });
    await page.getByRole('menuitem', { name: 'Move To', exact: true }).click();
    await queue.locator('li').nth(taskIds.length).waitFor();
    const task = await created.then(response => response.json());
    taskIds.push(task.taskId);
  }

  assert.equal(await queue.locator('li').count(), 3);
  await queue.getByText('Queued', { exact: true }).nth(2).waitFor();

  const assetId = (await readTask(page, taskIds[0])).assetId;
  assert.ok(assetId);
  const initial = await readQueue(page, assetId);
  assert.deepEqual(initial.wanted, taskIds);
  assert.deepEqual(initial.queue, taskIds);

  awaitingReorder = [taskIds[0], taskIds[2], taskIds[1]];
  const reorder = page.waitForResponse(response =>
    response.url().endsWith('/assets/' + assetId + '/queue') &&
    response.request().method() === 'PUT' && response.ok()
  );
  await queue.getByRole('button', { name: 'Move Task 3 up' }).click();
  const reordered = await reorder;
  assert.deepEqual(reordered.request().postDataJSON().queue, awaitingReorder);
  const requested = await reordered.json();
  assert.equal(requested.awaitingAsset, true);
  await queue.getByText('Awaiting Asset', { exact: true }).waitFor();
  hold = false;
  awaitingReorder = undefined;
  for (const forward of deferred.splice(0)) forward();
  await page.waitForFunction(async ({ assetId, expected, version }) => {
    const response = await fetch('/assets/' + assetId + '/queue', {
      headers: { 'Atlas-Protocol-Version': version }
    });
    const body = await response.json();
    return body.queue.join() === expected.join() && body.awaitingAsset === false;
  }, { assetId, expected: [taskIds[0], taskIds[2], taskIds[1]], version: protocol.version });
  await queue.getByText('Awaiting Asset', { exact: true }).waitFor({state: 'detached'});

  const cancel = page.waitForResponse(response =>
    response.url().endsWith('/tasks/' + taskIds[1] + '/cancel') &&
    response.request().method() === 'POST' && response.status() === 202
  );
  await queue.locator('li').nth(2).getByRole('button', { name: /Cancel Task/ }).click();
  assert.equal((await cancel).status(), 202);
  await page.waitForFunction(async ({ id, version }) => {
    const response = await fetch('/tasks/' + id, {
      headers: { 'Atlas-Protocol-Version': version }
    });
    const body = await response.json();
    return body.task?.state === 'cancelled';
  }, { id: taskIds[1], version: protocol.version });
  await queue.locator('li').nth(2).waitFor({ state: 'detached' });

  const finalQueue = await readQueue(page, assetId);
  assert.deepEqual(finalQueue.wanted, [taskIds[0], taskIds[2]]);
  const survivingTasks = [await readTask(page, taskIds[0]), await readTask(page, taskIds[2])];
  const markers = page.locator('.atlas-waypoint-marker');
  assert.equal(await queue.locator('li').count(), 2);
  assert.equal(await markers.count(), 2);
  assert.deepEqual(await markers.locator('circle').evaluateAll(circles =>
    circles.map(circle => circle.getAttribute('aria-label'))), ['Waypoint 1', 'Waypoint 2']);
  for (const [index, task] of survivingTasks.entries()) {
    const labels = await queue.locator('li').nth(index).innerText();
    assert.ok(labels.includes(task.command.longitude.toFixed(5).replace('-', '')));
  }
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await queue.getByText('Running', { exact: true }).waitFor();
  console.log('Verified Core Move To Tasks, running and queued states, reorder confirmation, cancellation, and synchronized map numbering.');
} finally {
  // The Core run is isolated, but cancel known Tasks so a failed browser run
  // does not leave the simulator moving until the demo is stopped.
  if (page) {
    for (const taskId of taskIds) {
      await page.request.post(new URL('/tasks/' + taskId + '/cancel', origin).href, {
        headers: { 'Atlas-Protocol-Version': protocol.version },
        data: {}
      }).catch(() => {});
    }
  }
  await browser.close();
}

async function readTask(page, taskId) {
  const response = await page.request.get(new URL('/tasks/' + taskId, origin).href, {
    headers: { 'Atlas-Protocol-Version': protocol.version }
  });
  assert.equal(response.status(), 200);
  return (await response.json()).task;
}

async function readQueue(page, assetId) {
  const response = await page.request.get(new URL('/assets/' + assetId + '/queue', origin).href, {
    headers: { 'Atlas-Protocol-Version': protocol.version }
  });
  assert.equal(response.status(), 200);
  return response.json();
}
