import assert from 'node:assert/strict';
import protocol from '../../protocol/package.json' with { type: 'json' };
import { chromium } from 'playwright';
import { setInitialMapPreferences } from './map-preferences.mjs';

const origin = process.env.ATLAS_INTERFACE_URL;
if (!origin) throw new Error('Set ATLAS_INTERFACE_URL to the running demo URL.');

const browser = await chromium.launch({
  channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome',
  args: ['--enable-unsafe-swiftshader']
});

const name = 'Meadow ' + crypto.randomUUID();
const rowName = new RegExp('^' + name);
let cleanupId;
try {
  const peer = await browser.newPage();
  await setInitialMapPreferences(peer);
  await peer.goto(new URL('/map', origin).href);
  await peer.getByRole('button', { name: 'Geo features', exact: true }).click();
  const peerRow = peer.getByRole('button', { name: rowName });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await setInitialMapPreferences(page);
  await page.goto(new URL('/map', origin).href);
  await page.getByRole('button', { name: 'Geo features', exact: true }).click();

  const panel = page.getByRole('complementary', { name: 'Geo features panel' });
  await panel.getByRole('textbox', { name: 'Feature name' }).fill(name);
  await panel.getByRole('button', { name: 'Area', exact: true }).click();

  const canvas = page.locator('.atlas-map canvas');
  const bounds = await canvas.boundingBox();
  assert.ok(bounds);
  const vertices = [
    { x: bounds.x + bounds.width * 0.42, y: bounds.y + bounds.height * 0.40 },
    { x: bounds.x + bounds.width * 0.58, y: bounds.y + bounds.height * 0.42 },
    { x: bounds.x + bounds.width * 0.54, y: bounds.y + bounds.height * 0.59 }
  ];
  for (const vertex of vertices) await page.mouse.click(vertex.x, vertex.y);
  await panel.locator('[aria-label="Drawing measurements"]').waitFor();
  await panel.getByRole('button', { name: 'Undo', exact: true }).click();
  await panel.getByRole('button', { name: 'Redo', exact: true }).click();
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/geo-features', async route => {
    started.resolve();
    await release.promise;
    await route.continue();
  }, { times: 1 });
  const create = page.waitForResponse(response =>
    response.url().includes('/geo-features') && response.request().method() === 'POST'
  );
  await panel.getByRole('button', { name: 'Finish', exact: true }).click();
  await started.promise;
  const assets = page.getByRole('button', { name: 'Assets', exact: true });
  try {
    await assets.click();
    await page.getByRole('searchbox', { name: 'Search Assets' }).waitFor();
  } finally {
    release.resolve();
  }
  const created = await create;
  assert.equal(created.status(), 201);
  const createdBody = await created.json();
  assert.equal(typeof createdBody.featureId, 'string');
  cleanupId = createdBody.featureId;
  await peerRow.waitFor();
  const createdGeometry = created.request().postDataJSON();
  assert.equal(createdGeometry.kind, 'area');
  assert.equal(createdGeometry.name, name);
  assert.equal(createdGeometry.vertices.length, 3);

  await page.getByRole('searchbox', { name: 'Search Assets' }).waitFor();
  await page.getByRole('button', { name: 'Geo features', exact: true }).click();
  const row = panel.getByRole('button', { name: rowName });
  await row.waitFor();
  await page.reload();
  await page.getByRole('button', { name: 'Geo features', exact: true }).click();
  const reloadedPanel = page.getByRole('complementary', { name: 'Geo features panel' });
  const reloadedRow = reloadedPanel.getByRole('button', { name: rowName });
  await reloadedRow.waitFor();
  await reloadedRow.click();
  await reloadedPanel.getByRole('button', { name: /Edit geometry/ }).click();
  const handle = page.locator('.rl-drawing-handle').first();
  await handle.waitFor();
  const handleBounds = await handle.boundingBox();
  assert.ok(handleBounds);
  const update = page.waitForResponse(response =>
    response.url().includes('/geo-features/') && response.request().method() === 'PUT'
  );
  await page.mouse.move(handleBounds.x + handleBounds.width / 2, handleBounds.y + handleBounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBounds.x + handleBounds.width / 2 + 22, handleBounds.y + handleBounds.height / 2 - 14, { steps: 4 });
  await page.mouse.up();
  await reloadedPanel.getByRole('button', { name: 'Finish', exact: true }).click();
  const updated = await update;
  assert.equal(updated.status(), 204);
  const updatedGeometry = updated.request().postDataJSON();
  assert.equal(updatedGeometry.kind, 'area');
  assert.equal(updatedGeometry.vertices.length, 3);
  assert.notDeepEqual(updatedGeometry.vertices, createdGeometry.vertices);

  await reloadedPanel.getByRole('button', { name: rowName }).click();
  await reloadedPanel.getByRole('button', { name: /Edit geometry/ }).click();
  await reloadedPanel.getByRole('button', { name: 'Cancel', exact: true }).click();
  await reloadedPanel.getByRole('button', { name: rowName }).waitFor();

  const deletion = page.waitForResponse(response =>
    response.url().includes('/geo-features/') && response.request().method() === 'DELETE'
  );
  await reloadedPanel.getByRole('button', { name: rowName }).click();
  await reloadedPanel.getByRole('button', { name: /Delete/ }).click();
  const deleted = await deletion;
  assert.equal(deleted.status(), 204);
  await reloadedPanel.getByRole('button', { name: rowName }).waitFor({ state: 'detached' });

  await peerRow.waitFor({ state: 'detached' });
  cleanupId = undefined;
  for (const [tool, savedKind] of [['Circle', 'area'], ['Rectangle', 'area'], ['Arrow', 'line']]) {
    await reloadedPanel.getByRole('button', { name: tool, exact: true }).click();
    for (const vertex of vertices.slice(0, 2)) await page.mouse.click(vertex.x, vertex.y);
    const save = page.waitForResponse(response =>
      response.url().endsWith('/geo-features') && response.request().method() === 'POST'
    );
    await reloadedPanel.getByRole('button', { name: 'Finish', exact: true }).click();
    const saved = await save;
    assert.equal(saved.status(), 201);
    cleanupId = (await saved.json()).featureId;
    assert.equal(saved.request().postDataJSON().kind, savedKind);
    const removed = await page.request.delete(new URL('/geo-features/' + cleanupId, origin).href, {
      headers: { 'Atlas-Protocol-Version': protocol.version }
    });
    assert.equal(removed.status(), 204);
    await reloadedPanel.getByRole('button', { name: tool, exact: true }).waitFor();
    cleanupId = undefined;
  }
  const dateLineName = 'Date Line ' + crypto.randomUUID();
  const dateLineArea = await page.request.post(new URL('/geo-features', origin).href, {
    headers: { 'Atlas-Protocol-Version': protocol.version },
    data: { kind: 'area', name: dateLineName,
      vertices: [[179.9, 10], [-179.7, 10], [-179.7, 11], [179.9, 11]]
        .map(([longitude, latitude]) => ({ longitude, latitude })) }
  });
  assert.equal(dateLineArea.status(), 201);
  cleanupId = (await dateLineArea.json()).featureId;
  await page.reload();
  await page.getByRole('button', { name: 'Geo features', exact: true }).click();
  const dateLineRow = reloadedPanel.getByRole('button', { name: new RegExp('^' + dateLineName) });
  await dateLineRow.waitFor();

  async function centerAt(longitude, latitude, displayedCenter) {
    const input = page.getByLabel('Go to coordinates');
    await input.fill(longitude + ', ' + latitude);
    await input.press('Enter');
    await page.getByLabel('Map center coordinates').getByText(displayedCenter, { exact: true }).waitFor();
  }

  await centerAt(-179.8, 10.3, '179.80000° W, 10.30000° N');
  // The coordinates update before the Geo feature is available to pick.
  const dateLineTooltip = page.getByRole('tooltip').getByText(dateLineName, { exact: true });
  await canvas.hover();
  await dateLineTooltip.waitFor();
  await canvas.click();
  await dateLineRow.and(page.locator('[aria-pressed="true"]')).waitFor();
  await centerAt(0, 10.3, '0.00000° E, 10.30000° N');
  await canvas.hover();
  await dateLineTooltip.waitFor({ state: 'hidden' });
  await canvas.click();
  await dateLineRow.and(page.locator('[aria-pressed="false"]')).waitFor();
  console.log('Verified named Geo feature creation, shared persistence, Ridgeline editing, cancel and deletion.');
} finally {
  if (cleanupId) {
    await fetch(new URL('/geo-features/' + cleanupId, origin), { method: 'DELETE', headers: { 'Atlas-Protocol-Version': protocol.version } });
  }
  await browser.close();
}
