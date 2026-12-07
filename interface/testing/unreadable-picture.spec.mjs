import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to the running demo URL.');

async function openPicture(t, onReconnect) {
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
    args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(12000);
  const { promise: initial, resolve } = Promise.withResolvers();
  let receivedSnapshot = false;
  await page.routeWebSocket(/\/events\?/, socket => {
    if (receivedSnapshot && onReconnect) {
      onReconnect(socket);
      return;
    }
    socket.connectToServer().onMessage(frame => {
      const message = JSON.parse(frame);
      if (message.type !== 'picture') return;
      receivedSnapshot = true;
      socket.send(frame);
      resolve({ socket, picture: message });
    });
  });
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);
  await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
  const { socket, picture } = await initial;
  const change = (changed, removed = {}) => socket.send(JSON.stringify({ type: 'pictureChange', changed, removed }));
  return { page, socket, picture, change, changeAssets: (...assets) => change({ assets }) };
}

test('unreadable Task and Task queue updates preserve the last visible order and clear on recovery', async t => {
  const { page, picture, change } = await openPicture(t);
  const { assetId } = picture.assets.find(asset => asset.description.type === 'rover');
  const task = { taskId: 'T1001', assetId, command: { name: 'move-to', latitude: 42, longitude: -72.995 }, state: 'queued' };
  const queue = { assetId, queue: [task.taskId], wanted: [task.taskId], awaitingAsset: false, stale: false };
  await page.getByRole('button', { name: 'Inspect Rover ' + assetId }).click();
  change({ tasks: [{ task, requests: {} }], taskQueues: [queue] });
  const panel = page.getByRole('region', { name: 'Task queue' });
  const row = panel.getByRole('listitem').filter({ hasText: 'Move To' });
  await row.getByText('Queued', { exact: true }).waitFor();

  change({ tasks: [{ task: { ...task, state: 'unknown-state' }, requests: {} }],
    taskQueues: [{ ...queue, wanted: null }] });
  const taskWarning = row.getByText('Task unreadable', { exact: true });
  const queueWarning = panel.getByText('Task queue unreadable', { exact: true });
  await taskWarning.waitFor();
  await queueWarning.waitFor();
  const mapWarning = page.getByRole('img', { name: 'Waypoint 1 · Task unreadable' });
  await mapWarning.waitFor();
  await page.getByRole('button', { name: '2 items have unreadable data', exact: true }).click();
  await page.getByRole('list', { name: 'Unreadable items' }).getByRole('button', { name: 'Unreadable Task · T1001' }).click();
  await taskWarning.waitFor();
  assert.equal(await row.getByText('Queued', { exact: true }).isVisible(), true);
  assert.equal(await page.getByRole('status').filter({ hasText: 'Core connected' }).isVisible(), true);

  change({ tasks: [{ task: { ...task, state: 'running' }, requests: {} }] });
  await row.getByText('Running', { exact: true }).first().waitFor();
  assert.equal(await row.count(), 1);
  await taskWarning.waitFor({ state: 'detached' });
  await queueWarning.waitFor();

  const waypoint = page.getByRole('img', { name: 'Waypoint 1', exact: true });
  await waypoint.waitFor();
  change({ tasks: [{ task: { ...task, state: 'done' }, requests: {} }],
    taskQueues: [{ ...queue, queue: [], wanted: null }] });
  await panel.getByText('No active or queued Tasks', { exact: true }).waitFor();
  await waypoint.waitFor({ state: 'detached' });
  await queueWarning.waitFor();

  change({ taskQueues: [{ ...queue, queue: [], wanted: [] }] });
  await queueWarning.waitFor({ state: 'detached' });
  await mapWarning.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /unreadable data/ }).waitFor({ state: 'detached' });
});

test('reordering with an unreadable Wanted order skips finished Tasks and keeps unreadable ones', async t => {
  const { page, picture, change } = await openPicture(t);
  const { assetId } = picture.assets.find(asset => asset.description.type === 'rover');
  const tasks = ['T2001', 'T2002', 'T2003'].map((taskId, index) =>
    ({ taskId, assetId, command: { name: 'move-to', latitude: 42 + index / 1000, longitude: -72.995 }, state: 'queued' }));
  const garbled = { ...tasks[0], taskId: 'T2000', state: 'unknown-state' };
  const ids = ['T2000', ...tasks.map(task => task.taskId)];
  const queue = { assetId, queue: ids, wanted: ids, awaitingAsset: false, stale: false };
  const writes = [];
  await page.route(/\/assets\/[^/]+\/queue$/, route => {
    writes.push(route.request().postDataJSON());
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  await page.getByRole('button', { name: 'Inspect Rover ' + assetId }).click();
  change({ tasks: [garbled, ...tasks].map(task => ({ task, requests: {} })), taskQueues: [queue] });
  const panel = page.getByRole('region', { name: 'Task queue' });
  await panel.getByRole('button', { name: 'Move Task 3 down' }).waitFor();

  change({ tasks: [{ task: { ...tasks[1], state: 'done' }, requests: {} }], taskQueues: [{ ...queue, wanted: null }] });
  await panel.getByRole('button', { name: 'Move Task 3 down' }).waitFor({ state: 'detached' });
  assert.equal(await panel.getByRole('button', { name: 'Move Task 2 down' }).isDisabled(), true);
  await panel.getByRole('button', { name: 'Move Task 1 down' }).click();
  for (let tries = 0; !writes.length && tries < 50; tries++) await page.waitForTimeout(100);
  assert.deepEqual(writes, [{ queue: ['T2000', 'T2003', 'T2001'] }]);
});

test('new unreadable items are located on the map or listed and counted', async t => {
  const { page, picture, change } = await openPicture(t);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const weather = picture.observations.find(row => row.payload.description === 'Weather station');
  const measurement = { type: 'bearing-range', observer: { latitude: 42, longitude: -72.995, altitude: 5 },
    azimuth: { value: 90, error: 5 }, range: { value: 'unreadable', error: 2 } };
  const observation = { ...weather, observationId: 'located-report', area: undefined,
    payload: { ...weather.payload, measurement } };
  const feature = { type: 'geoFeature', featureId: 'north-bank',
    geometry: { kind: 'point', name: null, vertices: [{ latitude: 42.002, longitude: -72.997 }] } };
  const unlocated = { ...feature, featureId: 'bad-location',
    geometry: { ...feature.geometry, vertices: [{ latitude: 91, longitude: -72.997 }] } };
  const task = { task: { taskId: 'T1002', assetId: rover.assetId, state: null,
    command: { name: 'move-to', latitude: 41.998, longitude: -72.997 } }, requests: {} };
  change({
    assets: [{ reports: { position: { latitude: 41.999, longitude: -72.997 } } }],
    observations: [observation], geoFeatures: [feature, unlocated], tasks: [task], taskQueues: [null]
  });
  const notice = page.getByRole('button', { name: '6 items have unreadable data', exact: true });
  await notice.click();
  const map = page.getByRole('region', { name: 'Map', exact: true });
  await map.getByRole('img', { name: 'Unreadable Asset', exact: true }).waitFor();
  await map.getByRole('img', { name: 'Unreadable Observation · located-report', exact: true }).waitFor();
  await map.getByRole('img', { name: 'Unreadable Task · T1002', exact: true }).waitFor();
  const marker = map.getByRole('img', { name: 'Unreadable Geo feature · north-bank', exact: true });
  await marker.waitFor();
  const list = page.getByRole('list', { name: 'Unreadable items' });
  await list.getByText('Unreadable Task queue', { exact: true }).waitFor();
  await list.getByText('Unreadable Geo feature · bad-location', { exact: true }).waitFor();
  assert.equal(await map.getByRole('img', { name: /Unreadable.*(Task queue|bad-location)/ }).count(), 0);
  await list.getByRole('button', { name: 'Unreadable Geo feature · north-bank', exact: true }).click();
  await page.getByLabel('Map center coordinates', { exact: true }).getByText('72.99700° W, 42.00200° N', { exact: true }).waitFor();

  change({ geoFeatures: [{ ...feature, geometry: { ...feature.geometry, name: 'North bank' } }] },
    { geoFeatures: [unlocated.featureId] });
  await marker.waitFor({ state: 'detached' });
  await list.getByText('Unreadable Geo feature · bad-location', { exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: '4 items have unreadable data', exact: true }).waitFor();
  await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
});

test('unreadable Observation and Geo feature updates preserve their visible data and clear on recovery', async t => {
  const { page, picture, change } = await openPicture(t);
  const observation = picture.observations.find(row => row.payload.description === 'Weather station');
  const feature = { type: 'geoFeature', featureId: 'meadow-crossing',
    geometry: { kind: 'point', name: 'Meadow crossing', vertices: [{ latitude: 42, longitude: -72.995 }] } };
  change({ geoFeatures: [feature] });
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  const report = page.getByRole('button', { name: /^Weather station/ });
  await report.waitFor();

  change({ observations: [{ ...observation, payload: null }], geoFeatures: [{ ...feature, geometry: null }] });
  const reportWarning = report.getByText('Observation unreadable', { exact: true });
  await reportWarning.waitFor();
  assert.equal(await report.getByText(/Weather station/).isVisible(), true);
  await page.getByRole('button', { name: 'Geo features', exact: true }).click();
  const featureRow = page.getByRole('button', { name: /^Meadow crossing/ });
  await featureRow.getByText('Geo feature unreadable', { exact: true }).waitFor();
  assert.equal(await featureRow.getByText('point', { exact: true }).isVisible(), true);
  await page.getByRole('button', { name: '2 items have unreadable data', exact: true }).waitFor();
  assert.equal(await page.getByRole('status').filter({ hasText: 'Core connected' }).isVisible(), true);

  change({ observations: [{ ...observation, payload: { ...observation.payload, description: 'Weather station north' } }],
    geoFeatures: [{ ...feature, geometry: { ...feature.geometry, name: 'Meadow crossing north' } }] });
  await featureRow.getByText('Meadow crossing north', { exact: true }).waitFor();
  await featureRow.getByText('Geo feature unreadable', { exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  await report.getByText('Weather station north', { exact: true }).waitFor();
  await reportWarning.waitFor({ state: 'detached' });
  await page.getByRole('button', { name: /unreadable data/ }).waitFor({ state: 'detached' });
});

test('the picture stays grey until a fresh snapshot arrives after a disconnect', { timeout: 30000 }, async t => {
  const reconnect = Promise.withResolvers();
  const { page, picture, socket, changeAssets } = await openPicture(t, reconnect.resolve);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const lastUpdate = Date.now() + 60_000;
  await page.clock.setFixedTime(lastUpdate);
  changeAssets({ ...rover, reports: { ...rover.reports, battery: { percent: 56 } } });
  await page.getByRole('button', { name: 'Inspect Rover ' + rover.assetId }).click();
  const panel = page.getByRole('complementary', { name: 'Assets panel' });
  const map = page.getByRole('region', { name: 'Map', exact: true }).and(page.locator('section'));
  const battery = panel.getByText('56%', { exact: true });
  await battery.waitFor();

  await page.clock.setFixedTime(lastUpdate + 40_000);
  await socket.close();
  const notice = page.getByRole('status').filter({ hasText: 'Lost connection to Core' });
  await notice.getByText('Lost connection to Core, last update 40s ago', { exact: true }).waitFor();
  assert.equal(await map.evaluate(element => getComputedStyle(element).filter), 'grayscale(1)');
  assert.equal(await panel.evaluate(element => getComputedStyle(element).filter), 'grayscale(1)');
  assert.equal(await battery.isVisible(), true);

  const retry = await reconnect.promise;
  await page.clock.setFixedTime(lastUpdate + 41_000);
  await notice.getByText('Lost connection to Core, last update 41s ago', { exact: true }).waitFor();
  assert.equal(await map.evaluate(element => getComputedStyle(element).filter), 'grayscale(1)');
  assert.equal(await battery.isVisible(), true);

  const recovered = { ...rover, reports: { ...rover.reports, battery: { percent: 37 } } };
  retry.send(JSON.stringify({ ...picture, assets: picture.assets.map(asset => asset === rover ? recovered : asset) }));
  await panel.getByText('37%', { exact: true }).waitFor();
  assert.equal(await notice.isVisible(), false);
  assert.equal(await map.evaluate(element => getComputedStyle(element).filter), 'none');
  assert.equal(await panel.evaluate(element => getComputedStyle(element).filter), 'none');
});

test('Asset details show new report kinds received in the Picture stream', async t => {
  const { page, picture, changeAssets } = await openPicture(t);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  await page.getByRole('button', { name: 'Inspect Rover ' + rover.assetId }).click();
  const details = page.locator('.asset-details');

  // Model the Picture Core would send after Protocol gains a temperature report.
  changeAssets({ ...rover, reports: { ...rover.reports, temperature: { celsius: 12.5, calibrated: false } } });
  await details.getByText('temperature', { exact: true }).waitFor({ timeout: 3000 });
  await details.getByText('{"celsius":12.5,"calibrated":false}', { exact: true }).waitFor();

  changeAssets({ ...rover, reports: { ...rover.reports, temperature: { celsius: 0, calibrated: true } } });
  await details.getByText('{"celsius":0,"calibrated":true}', { exact: true }).waitFor();
  assert.equal(await details.getByText('temperature', { exact: true }).count(), 1);

  changeAssets(rover);
  await details.getByText('temperature', { exact: true }).waitFor({ state: 'detached' });
});

test('an unreadable battery keeps its last value while the Asset moves live', async t => {
  const { page, picture, changeAssets } = await openPicture(t);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const name = 'Rover ' + rover.assetId;
  changeAssets({ ...rover, reports: { ...rover.reports, battery: { percent: 56 } } });
  await page.getByRole('button', { name: 'Inspect ' + name }).click();
  const details = page.locator('.asset-details');
  await details.getByText('56%', { exact: true }).waitFor();

  const position = { ...rover.reports.position, latitude: 42.003, longitude: -72.992 };
  changeAssets({ ...rover, reports: { ...rover.reports, position, battery: { percent: 101 } } });
  await details.getByText('battery unreadable', { exact: true }).waitFor();
  assert.equal(await details.getByText('56%', { exact: true }).isVisible(), true);
  assert.equal(await details.getByText(/unreadable/).count(), 1);
  assert.equal(await page.getByRole('status').filter({ hasText: 'Core connected' }).isVisible(), true);

  await page.getByRole('button', { name: /All Assets/ }).click();
  const row = page.getByRole('button', { name: new RegExp('^' + name) });
  await row.getByText('battery unreadable', { exact: true }).waitFor();
  await row.dblclick();
  await page.getByLabel('Map center coordinates', { exact: true }).getByText('72.99200° W, 42.00300° N', { exact: true }).waitFor();

  changeAssets({ ...rover, reports: { ...rover.reports, position, battery: { percent: 54 } } });
  await row.getByText('battery unreadable', { exact: true }).waitFor({ state: 'detached' });
  await page.getByRole('button', { name: 'Inspect ' + name }).click();
  await details.getByText('54%', { exact: true }).waitFor();
  assert.equal(await details.getByText(/unreadable/).count(), 0);
});

test('a new Asset with an unreadable description shows its readable reports', async t => {
  const { page, picture, changeAssets } = await openPicture(t);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const asset = { ...rover, assetId: 'A1001', description: null,
    reports: { position: { ...rover.reports.position, latitude: 42, longitude: -72.995, heading: 123 },
      battery: { percent: 56 }, settings: { pause: true } } };
  changeAssets(asset);
  await page.getByRole('img', { name: 'Unreadable Asset · A1001', exact: true }).waitFor();
  await page.getByRole('button', { name: '1 item has unreadable data', exact: true }).click();
  await page.getByRole('button', { name: 'Inspect Asset A1001', exact: true }).click();
  const details = page.locator('.asset-details');
  await details.getByText('description unreadable', { exact: true }).waitFor();
  await details.getByText('56%', { exact: true }).waitFor();
  await details.getByText('123°', { exact: true }).waitFor();
  await details.getByText('Paused', { exact: true }).waitFor();
  assert.equal(await details.getByRole('region', { name: 'Asset controls' }).count(), 0);

  changeAssets({ ...asset, description: rover.description });
  await details.getByRole('heading', { name: 'Rover A1001', exact: true }).waitFor();
  await details.getByText('description unreadable', { exact: true }).waitFor({ state: 'detached' });
  assert.equal(await details.getByText('56%', { exact: true }).isVisible(), true);
});

test('Observation history rejects a report with two makers', async t => {
  const { page, picture, change } = await openPicture(t);
  const weather = picture.observations.find(row => row.payload.description === 'Weather station');
  const report = { ...weather, payload: { ...weather.payload, threadId: weather.assetId + '.1' } };
  await page.route('**/observations/history?*', route => route.fulfill({ json: [{ ...report, pluginId: 'P1' }] }));
  change({ observations: [report] });
  await page.getByRole('button', { name: 'Observations', exact: true }).click();
  await page.getByRole('button', { name: /^Weather station/ }).click();
  const history = page.getByRole('listitem').filter({ hasText: 'Weather station' })
    .getByRole('region', { name: 'Thread history' });
  await history.getByText('History unavailable', { exact: true }).waitFor();
});

test('the notice counts affected Assets, opens their list, and clears on recovery', async t => {
  const { page, picture, changeAssets } = await openPicture(t);
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const sensor = picture.assets.find(asset => asset.description.type === 'sensor');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const badRover = { ...rover, reports: { ...rover.reports, position: null, battery: { percent: 101 } } };
  const badSensor = { ...sensor, description: null };
  changeAssets(badRover, badSensor);
  const notice = page.getByRole('button', { name: '2 items have unreadable data', exact: true });
  await notice.click();
  const panel = page.getByRole('complementary', { name: 'Assets panel' });
  await panel.getByRole('button', { name: /^Rover .*position unreadable.*battery unreadable/ }).waitFor();
  await panel.getByRole('button', { name: /^Sensor .*description unreadable/ }).waitFor();
  assert.equal(await panel.getByRole('button', { name: /^Inspect / }).count(), 2);

  changeAssets(rover);
  await page.getByRole('button', { name: '1 item has unreadable data', exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Inspect Rover ' + rover.assetId }).waitFor({ state: 'detached' });
  changeAssets(sensor);
  await page.getByRole('button', { name: /unreadable data/ }).waitFor({ state: 'detached' });
  await panel.getByRole('button', { name: 'Inspect Rover ' + rover.assetId }).waitFor();
  assert.equal(await panel.getByText(/unreadable/).count(), 0);
});

test('an unreadable message keeps the picture and warns until a fresh picture arrives', { timeout: 30000 }, async t => {
  const firstRetry = Promise.withResolvers();
  const secondRetry = Promise.withResolvers();
  const retries = [firstRetry, secondRetry].values();
  const { page, picture, socket, changeAssets } = await openPicture(t, retry => retries.next().value.resolve(retry));
  const rover = picture.assets.find(asset => asset.description.type === 'rover');
  const name = 'Rover ' + rover.assetId;
  changeAssets({ ...rover, reports: { ...rover.reports, battery: { percent: 56 } } });
  await page.getByRole('button', { name: 'Inspect ' + name }).click();
  const details = page.locator('.asset-details');
  await details.getByText('56%', { exact: true }).waitFor();
  const telemetry = details.locator('dl');
  const before = await telemetry.innerText();
  const warning = page.getByRole('status').filter({ hasText: 'Picture stream message unreadable' });

  socket.send('{');
  await warning.waitFor();
  const reconnecting = page.getByRole('status').filter({ hasText: 'Reconnecting to Core' });
  await reconnecting.waitFor();
  assert.equal(await telemetry.innerText(), before);

  const retry = await firstRetry.promise;
  retry.send(JSON.stringify({ type: 'picture', assets: [] }));
  const recovered = await secondRetry.promise;
  assert.equal(await warning.isVisible(), true);
  assert.equal(await telemetry.innerText(), before);

  const position = { ...rover.reports.position, heading: 123 };
  const moved = { ...rover, reports: { ...rover.reports, position, battery: { percent: 101 } } };
  recovered.send(JSON.stringify({ ...picture, assets: picture.assets.map(asset => asset === rover ? moved : asset) }));
  await details.getByText('123°', { exact: true }).waitFor();
  await warning.waitFor({ state: 'detached' });
  assert.equal(await details.getByText('56%', { exact: true }).isVisible(), true);
  assert.equal(await details.getByText('battery unreadable', { exact: true }).isVisible(), true);

  recovered.send(JSON.stringify({ type: 'pictureChange', changed: { assets: [{ ...moved,
    reports: { ...moved.reports, battery: { percent: 37 } }
  }] }, removed: {} }));
  await details.getByText('37%', { exact: true }).waitFor();
  await page.getByRole('button', { name: /unreadable data/ }).waitFor({ state: 'detached' });
  await page.getByRole('status').filter({ hasText: 'Core connected' }).waitFor();
});
