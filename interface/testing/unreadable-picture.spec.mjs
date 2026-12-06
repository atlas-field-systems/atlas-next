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
  page.setDefaultTimeout(8000);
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
  return { page, socket, picture, changeAssets: (...assets) => socket.send(JSON.stringify({
    type: 'pictureChange', changed: { assets }, removed: {}
  })) };
}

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
