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
const headers = { 'Atlas-Protocol-Version': protocol.version };

async function picture() {
  const response = await page.request.get(new URL('/picture', origin).href, { headers });
  assert.equal(response.status(), 200);
  return response.json();
}

async function waitFor(check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Timed out waiting for Core Asset state');
}

try {
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(12000);
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);
  await page.locator('header [role=status]').filter({ hasText: 'Core connected' }).waitFor();

  const rover = page.locator('.asset-row').filter({ hasText: 'Rover' }).first();
  await rover.click();
  await page.getByRole('button', { name: /Inspect Rover/ }).click();
  const details = page.locator('.asset-details');
  assert.equal(await details.getByRole('region', { name: 'Asset controls' }).count(), 1);
  assert.equal(await details.getByRole('button', { name: 'Return home', exact: true }).count(), 1);
  assert.equal(await details.getByRole('button', { name: 'Take off', exact: true }).count(), 0);

  const roverId = (await picture()).assets.find(asset => asset.description.type === 'rover').assetId;
  let response = page.waitForResponse(request => request.url().endsWith('/assets/' + roverId + '/settings') &&
    request.request().method() === 'POST');
  await details.getByRole('button', { name: 'Pause', exact: true }).click();
  assert.equal((await response).status(), 202);

  await waitFor(async () => {
    const asset = (await picture()).assets.find(row => row.assetId === roverId);
    return asset?.reports?.settings?.pause === true && asset?.requestedSettings?.[0]?.awaitingAsset === false;
  });
  await details.getByRole('status').filter({ hasText: 'Paused' }).waitFor();

  response = page.waitForResponse(request => request.url().endsWith('/assets/' + roverId + '/settings') &&
    request.request().method() === 'POST');
  await details.getByRole('button', { name: 'Resume', exact: true }).click();
  assert.equal((await response).status(), 202);
  await waitFor(async () => {
    const asset = (await picture()).assets.find(row => row.assetId === roverId);
    return asset?.reports?.settings?.pause === false && asset?.requestedSettings?.[0]?.awaitingAsset === false;
  });
  await details.getByRole('status').filter({ hasText: 'Ready' }).waitFor();

  response = page.waitForResponse(request => request.url().endsWith('/tasks') && request.request().method() === 'POST');
  await details.getByRole('button', { name: 'Return home', exact: true }).click();
  const taskResponse = await response;
  assert.equal(taskResponse.status(), 201);
  const task = await taskResponse.json();
  assert.equal(task.assetId, roverId);
  assert.deepEqual(task.command, { name: 'return-home' });
  taskIds.push(task.taskId);

  await details.getByRole('button', { name: /All Assets/ }).click();
  const sensor = page.locator('.asset-row').filter({ hasText: 'Sensor' }).first();
  await sensor.click();
  await page.getByRole('button', { name: /Inspect Sensor/ }).click();
  assert.equal(await page.locator('.asset-details').getByRole('region', { name: 'Asset controls' }).count(), 0);

  await details.getByRole('button', { name: /All Assets/ }).click();
  await page.locator('.asset-row').filter({ hasText: 'Quadcopter' }).first().click();
  await page.getByRole('button', { name: /Inspect Quadcopter/ }).click();
  const telemetry = await details.locator('dl').innerText();
  assert.match(telemetry, /Camera bearing\s+80°/);
  assert.match(telemetry, /Camera elevation\s+-50°/);
  assert.match(telemetry, /Camera FOV\s+64° × 42°/);
  assert.doesNotMatch(telemetry, /Heading\s+80°/);
  const range = details.getByLabel('Camera display range (m)');
  await range.fill('275');
  await range.press('Enter');
  await details.getByRole('button', { name: /All Assets/ }).click();
  await page.getByRole('button', { name: /Inspect Quadcopter/ }).click();
  assert.equal(await range.inputValue(), '275');
  await details.getByRole('button', { name: /All Assets/ }).click();
  const fixedWing = page.locator('.asset-row').filter({ hasText: 'Fixed wing' }).first();
  await fixedWing.click();
  await page.getByRole('button', { name: /Inspect Fixed wing/ }).click();
  const wingTelemetry = await details.locator('dl').innerText();
  assert.match(wingTelemetry, /Altitude\s+450 m[\s\S]*Camera FOV\s+44° × 28°/);
  const wingControls = page.locator('.asset-details').getByRole('region', { name: 'Asset controls' });
  for (const command of ['Return home', 'Take off', 'Land']) {
    assert.equal(await wingControls.getByRole('button', { name: command, exact: true }).count(), 1);
  }

  console.log('Verified capability-filtered commands, real pause/resume acknowledgements, Core Task creation, camera telemetry and range, and Sensor control omission.');
} finally {
  if (page) {
    for (const taskId of taskIds) {
      await page.request.post(new URL('/tasks/' + taskId + '/cancel', origin).href, { headers, data: {} }).catch(() => {});
    }
  }
  await browser.close();
}
