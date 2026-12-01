import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import { protocolVersion } from '@atlas/protocol';
import { createTestDirectory, setupAdmin, startTestCore } from '../../core/server/testing/harness.ts';
import { pointObservation } from '../../core/server/testing/point-observation.ts';

const key = 'command-key';
const username = 'map-operator';
const password = 'browser-test-password';
const retinaSprite = 'ofm@2x';

test('the authenticated map uses Core tiles, labels, sprites and terrain and leaves custom tiles available', async t => {
  const dataDir = await createTestDirectory('atlas-ui-map-data-');
  setupAdmin(dataDir, username, password);
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(30_000);
  const mapRequests = new Map();
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.startsWith('/map/')) mapRequests.set(path, response.status());
  });
  page.on('pageerror', error => t.diagnostic(error.message));
  t.after(() => t.diagnostic('Map requests: ' + JSON.stringify([...mapRequests])));
  const images = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const context = canvas.getContext('2d');
    context.fillStyle = '#800000';
    context.fillRect(0, 0, 512, 512);
    return ['image/png', 'image/webp'].map(type => canvas.toDataURL(type).split(',')[1]);
  });
  const [png, webp] = images.map(image => Buffer.from(image, 'base64'));
  const files = {
    'style.json': JSON.stringify({
      version: 8,
      glyphs: '/map/fonts/{fontstack}/{range}.pbf',
      sprite: '/map/sprites/ofm',
      sources: {
        openmaptiles: { type: 'vector', tiles: ['/map/tiles/vector/{z}/{x}/{y}.pbf'], maxzoom: 0, attribution: 'OpenFreeMap test credit' },
        terrain: { type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 0, tileSize: 512,
          encoding: 'terrarium', attribution: 'Mapterhorn test credit' }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': '#ddd' } },
        { id: 'labels', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place',
          layout: { 'text-field': 'Town', 'text-font': ['Noto Sans Regular'] } }
      ]
    }),
    // MVT v2 with one point in the "place" layer at about 98 W, 40 N.
    'tiles/vector/0/0/0.pbf': gzipSync(Buffer.from('1a170a05706c61636512091801220509be0e9e182880207802', 'hex')),
    'tiles/terrain/0/0/0.webp': webp,
    'geoid/egm2008.tif': await readFile(new URL('../../core/server/map/fixtures/test-geoid.tif', import.meta.url)),
    'fonts/Noto Sans Regular/0-255.pbf': Buffer.alloc(0),
    'sprites/ofm.json': '{}',
    'sprites/ofm.png': png,
    ['sprites/' + retinaSprite + '.json']: '{}',
    ['sprites/' + retinaSprite + '.png']: png
  };
  for (const [name, body] of Object.entries(files)) {
    const path = join(dataDir, 'map', 'world', name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, body);
  }

  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const gateway = await core.registerGateway();
  const sensor = await gateway.register({ description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] } });
  assert.equal(sensor.status, 201);
  const observation = await gateway.send('/assets/' + sensor.body.assetId + '/reports/observation', {
    ...pointObservation, measurement: { ...pointObservation.measurement, altitude: { value: 450, error: 1 } }
  });
  assert.equal(observation.status, 201);
  const outside = [];
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === core.url.origin) return route.continue();
    outside.push(url.origin);
    if (url.hostname === 'custom.example.test') return route.fulfill({ contentType: 'image/png', body: png });
    return route.abort();
  });
  await page.goto(new URL('/map', core.url).href);
  await page.getByLabel('API key').fill(key);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  const mapResponses = ['style.json', 'tiles/vector/', 'tiles/terrain/', 'fonts/', 'sprites/', 'geoid/egm2008.tif'].map(path =>
    page.waitForResponse(response => response.url().startsWith(core.url.origin + '/map/' + path) && response.ok())
      .catch(error => { throw new Error('Core did not serve ' + path + ' to the map', { cause: error }); }));
  const [responses] = await Promise.all([Promise.all(mapResponses), page.getByRole('button', { name: 'Sign in' }).click()]);
  for (const response of responses) {
    const headers = await response.request().allHeaders();
    assert.equal(headers.authorization, 'Bearer ' + key);
    assert.equal(headers['atlas-protocol-version'], protocolVersion);
  }
  const grid = responses.find(response => response.url().endsWith('/geoid/egm2008.tif'));
  assert.equal(grid.status(), 206);
  assert.match((await grid.request().allHeaders()).range, /^bytes=\d+-\d+$/);
  const credits = page.locator('.maplibregl-ctrl-attrib');
  await credits.getByText('OpenFreeMap test credit', { exact: false }).waitFor({ state: 'attached' });
  assert.match(await credits.textContent(), /Mapterhorn test credit/);
  assert.deepEqual(outside, []);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Custom tiles').check();
  const custom = page.waitForResponse(response => response.url().startsWith('https://custom.example.test/') && response.ok());
  const input = page.getByLabel('Custom tile URL');
  await input.fill('https://custom.example.test/{z}/{x}/{y}.png');
  await input.press('Tab');
  const customHeaders = await (await custom).request().allHeaders();
  assert.equal(customHeaders.authorization, undefined);
  assert.equal(customHeaders['atlas-protocol-version'], undefined);
  t.diagnostic('Verified Core-only map requests and attribution, then switched to a custom tile server.');
});
