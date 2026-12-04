import assert from 'node:assert/strict';
import { once } from 'node:events';
import { copyFile, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright';
import sharp from 'sharp';
import { protocolVersion } from '@atlas/protocol';
import { createTestDirectory, setupAdmin, startTestCore } from '../../core/server/testing/harness.ts';
import { pointObservation } from '../../core/server/testing/point-observation.ts';

const key = 'command-key';
const username = 'map-operator';
const password = 'browser-test-password';
const retinaSprite = 'ofm@2x';

test('the authenticated map uses Core data, refreshes terrain and credits, and supports custom tiles', async t => {
  const dataDir = await createTestDirectory('atlas-ui-map-data-');
  setupAdmin(dataDir, username, password);
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());
  // Keep 3D terrain enabled while limiting the work done by software rendering.
  const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 640, height: 480 } });
  page.setDefaultTimeout(30_000);
  const mapRequests = new Map();
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/map/')) mapRequests.set(url.pathname + url.search, response.status());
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
        terrain: { type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 14, tileSize: 512,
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
  const sensor = await gateway.register({ description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] }, availableCommands: [] });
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
  // Keep the camera in place so a request for an already shown tile proves the source was refreshed.
  const terrainPath = '/map/tiles/terrain/3/1/3.webp';
  await page.waitForFunction(path => performance.getEntriesByName(location.origin + path).length > 0, terrainPath);
  const stylePath = '/map/style.json';
  async function awaitTerrainCatalog(hasDataset) {
    const deadline = AbortSignal.timeout(5000);
    for (;;) {
      const { status, body } = await core.commandInterface.send(stylePath);
      assert.equal(status, 200);
      if (body.sources.terrain.attribution.includes('State Survey') === hasDataset) return;
      await setTimeout(25, undefined, { signal: deadline });
    }
  }
  async function refreshedTile(hasDataset) {
    await awaitTerrainCatalog(hasDataset);
    const refreshed = page.waitForResponse(response => {
      const url = new URL(response.url());
      return response.ok() && url.pathname === terrainPath && Boolean(url.search) === hasDataset;
    }, { timeout: 15000 });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    return refreshed;
  }
  const dataset = join(dataDir, 'map', 'terrain', 'state-terrain.tif');
  await copyFile(new URL('../../core/server/map/fixtures/state-terrain.tif', import.meta.url), dataset + '.part');
  await rename(dataset + '.part', dataset);
  await refreshedTile(true);
  const datasetCredit = credits.getByText('State Survey', { exact: false });
  await datasetCredit.waitFor({ state: 'attached' });
  await rm(dataset);
  await refreshedTile(false);
  await datasetCredit.waitFor({ state: 'detached' });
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

test('the Command Interface renders the world layer while zoomed in offline', async t => {
  const dataDir = await createTestDirectory('atlas-offline-map-');
  setupAdmin(dataDir, username, password);
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ ignoreHTTPSErrors: true, reducedMotion: 'reduce', viewport: { width: 1024, height: 768 } });
  const tileZooms = new Set();
  page.on('response', response => {
    const tile = new URL(response.url()).pathname.match(/^\/map\/tiles\/(\w+\/\d+)\//);
    if (tile) tileZooms.add(`${tile[1]} (${response.status()})`);
  });
  t.after(() => t.diagnostic('Map tile zooms: ' + [...tileZooms].join(', ')));
  page.on('pageerror', error => t.diagnostic(error.message));
  const flat = { width: 512, height: 512, channels: 3, background: { r: 128, g: 0, b: 0 } };
  const worldTerrain = await sharp({ create: flat }).webp({ lossless: true }).toBuffer();
  const localTerrain = await sharp({ create: flat }).composite([{
    input: { create: { width: 256, height: 256, channels: 3, background: { r: 131, g: 232, b: 0 } } }, left: 0, top: 256
  }]).webp({ lossless: true }).toBuffer();
  const style = {
    version: 8,
    glyphs: '/map/fonts/{fontstack}/{range}.pbf',
    sprite: '/map/sprites/ofm',
    sources: {
      openmaptiles: { type: 'vector', tiles: ['/map/tiles/vector/{z}/{x}/{y}.pbf'], maxzoom: 6 },
      terrain: { type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 6, tileSize: 512, encoding: 'terrarium' }
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#ddd' } },
      { id: 'place', type: 'circle', source: 'openmaptiles', 'source-layer': 'place',
        paint: { 'circle-color': '#ff00ff', 'circle-radius': 14 } }
    ]
  };
  for (const [name, bytes] of Object.entries({
    'style.json': JSON.stringify(style),
    'tiles/vector/0/0/0.pbf': gzipSync(Buffer.alloc(0)),
    // An MVT point over the 1000 m quadrant of z6/32/32.
    'tiles/vector/6/32/32.pbf': gzipSync(Buffer.from('1a170a05706c61636512091801220509861086302880207802', 'hex')),
    'tiles/terrain/0/0/0.webp': worldTerrain,
    'tiles/terrain/6/32/32.webp': localTerrain,
    'sprites/ofm.json': '{}',
    'sprites/ofm.png': await sharp({ create: flat }).png().toBuffer()
  })) {
    const path = join(dataDir, 'map', 'world', name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url))
  });
  const outside = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === core.url.origin) return route.continue();
    outside.push(url.origin);
    return route.abort();
  });
  await page.goto(new URL('/map', core.url).href);
  await page.getByLabel('API key').fill(key);
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('Password').fill(password);
  const ready = page.waitForResponse(response => response.url().endsWith('/map/style.json') && response.ok());
  await page.getByRole('button', { name: 'Sign in' }).click();
  await ready;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('3D terrain', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Close panel', exact: true }).click();
  const deepVector = page.waitForResponse(response => new URL(response.url()).pathname.startsWith('/map/tiles/vector/14/') && response.ok());
  const deepTerrain = page.waitForResponse(response => {
    const tile = new URL(response.url()).pathname.match(/^\/map\/tiles\/terrain\/(\d+)\/(\d+)\/(\d+)\.webp$/);
    if (!response.ok() || !tile) return false;
    const [, zoom, x, y] = tile.map(Number);
    const scale = 2 ** (zoom - 7);
    return zoom === 18 && Math.floor(x / scale) === 64 && Math.floor(y / scale) === 65;
  });
  const longitude = 1027 / 4096 * 360 / 64;
  const latitude = -Math.atan(Math.sinh(2 * Math.PI * 3075 / 4096 / 64)) * 180 / Math.PI;
  await page.getByLabel('Go to coordinates').fill(`${longitude}, ${latitude}`);
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  const zoomIn = page.getByRole('button', { name: 'Zoom in', exact: true });
  for (let step = 0; step < 8; step++) {
    await zoomIn.click();
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  const [, terrain] = await Promise.all([deepVector, deepTerrain]);
  const { data: elevation } = await sharp(await terrain.body()).extract({ left: 256, top: 256, width: 1, height: 1 })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([...elevation], [131, 232, 0]);
  const canvas = page.locator('.maplibregl-canvas');
  const artifacts = process.env.ATLAS_TEST_ARTIFACT_DIR;
  let rendered = false;
  let image;
  for (let attempt = 0; attempt < 3 && !rendered; attempt++) {
    image = await canvas.screenshot();
    const { data } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let i = 0; i < data.length; i += 3) {
      if (data[i] > 150 && data[i + 1] < 50 && data[i + 2] > 150) {
        rendered = true;
        break;
      }
    }
  }
  if (artifacts && image) {
    await mkdir(artifacts, { recursive: true });
    await writeFile(join(artifacts, 'offline-world-layer.png'), image);
  }
  assert.ok(rendered, 'the Command Interface draws the held world layer feature');
  assert.deepEqual(outside, []);
  t.diagnostic('The signed-in map rendered the world layer and requested Core terrain at zoom 18 with upstream disabled.');
});

test('Admins place and clear an operating area, and Operators can show its outline', async t => {
  const dataDir = await createTestDirectory('atlas-ui-operating-area-');
  setupAdmin(dataDir, username, password);
  await mkdir(join(dataDir, 'map', 'world'), { recursive: true });
  const terrain = Promise.withResolvers();
  const terrainTile = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#800000' } })
    .webp({ lossless: true }).toBuffer();
  const vectorTile = Buffer.from('1a170a05706c61636512091801220509be0e9e182880207802', 'hex');
  const upstream = createServer((req, res) => {
    if (req.url === '/planet') return res.end(JSON.stringify({ maxzoom: 14, tiles: ['/vector/{z}/{x}/{y}.pbf'] }));
    if (req.url === '/tilejson.json') return res.end(JSON.stringify({ maxzoom: 0 }));
    if (req.url === '/vector/0/0/0.pbf') return res.end(vectorTile);
    if (req.url === '/terrain/0/0/0.webp') {
      void terrain.promise.then(() => res.end(terrainTile));
      return;
    }
    res.writeHead(404).end();
  }).listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => { terrain.resolve(); upstream.closeAllConnections(); upstream.close(); });
  const source = `http://127.0.0.1:${upstream.address().port}`;
  const core = await startTestCore(t, dataDir, [], undefined, {
    interfaceDir: fileURLToPath(new URL('../dist/', import.meta.url)),
    mapDataSources: { vectorTileJson: source + '/planet', terrainTileJson: source + '/tilejson.json', terrainTiles: source + '/terrain/{z}/{x}/{y}.webp' }
  });
  const login = await core.commandInterface.send('/login', { username, password });
  assert.equal(login.status, 200);
  const account = await core.client(key, { session: login.body.session }).send('/admin/accounts/create', {
    username: 'area-operator', password, role: 'Operator'
  });
  assert.equal(account.status, 201);
  const browser = await chromium.launch({
    channel: process.env.ATLAS_BROWSER_CHANNEL ?? 'chrome', args: ['--enable-unsafe-swiftshader']
  });
  t.after(() => browser.close());

  async function signedIn(as) {
    const page = await browser.newPage({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10_000);
    page.on('pageerror', error => t.diagnostic(error.message));
    await page.goto(new URL('/map', core.url).href);
    await page.getByLabel('API key').fill(key);
    await page.getByLabel('Username').fill(as);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.getByRole('button', { name: 'Settings', exact: true }).waitFor();
    return page;
  }

  async function screenshot(page, name) {
    const dir = process.env.ATLAS_TEST_ARTIFACT_DIR;
    if (!dir) return;
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `operating-area-${name}.png`) });
  }

  async function hasOutline(page) {
    const { data } = await sharp(await page.locator('.maplibregl-canvas').screenshot()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let index = 0; index < data.length; index += 3) {
      const red = data[index];
      const green = data[index + 1];
      const blue = data[index + 2];
      if (red > 130 && green > 190 && blue > 110 && green - red > 20 && red - blue > 16) return true;
    }
    return false;
  }

  async function goToArea(page) {
    await page.getByLabel('Go to coordinates').fill('1, 1');
    await page.getByRole('button', { name: 'Go', exact: true }).click();
  }

  const admin = await signedIn(username);
  await admin.getByRole('button', { name: 'Admin', exact: true }).click();
  const panel = admin.getByRole('complementary', { name: 'Admin panel' });
  await panel.getByText('No operating area', { exact: true }).waitFor();
  await screenshot(admin, 'empty');
  await goToArea(admin);
  await panel.getByLabel('Side length (km)').fill('2');
  await panel.getByRole('button', { name: 'Edit on map' }).click();
  const canvas = admin.locator('.maplibregl-canvas');
  const box = await canvas.boundingBox();
  await canvas.click({ position: { x: Math.floor(box.width / 2), y: Math.floor(box.height / 2) } });
  const prepare = panel.getByRole('button', { name: 'Prepare', exact: true });
  await panel.getByLabel('Side length (km)').fill('1000');
  await prepare.click();
  await panel.getByRole('alert').filter({ hasText: 'Operating area too large' }).waitFor();
  await panel.getByLabel('Side length (km)').fill('2');
  const prepared = admin.waitForResponse(response => response.url().endsWith('/admin/operating-area') && response.request().method() === 'PUT');
  assert.equal(await hasOutline(admin), true);
  await screenshot(admin, 'placement');
  await prepare.click();
  assert.equal((await prepared).status(), 200);
  await panel.getByText(/1 of \d+ ready/).waitFor();
  await screenshot(admin, 'progress');
  terrain.resolve();
  await panel.getByText('2 of 2 ready', { exact: true }).waitFor();
  await screenshot(admin, 'ready');

  const operator = await signedIn('area-operator');
  assert.equal(await operator.getByRole('button', { name: 'Admin', exact: true }).count(), 0);
  await operator.getByRole('button', { name: 'Settings', exact: true }).click();
  await goToArea(operator);
  const outline = operator.getByLabel('Operating area outline');
  assert.equal(await outline.isChecked(), false);
  assert.equal(await hasOutline(operator), false);
  const read = operator.waitForResponse(response => response.url().endsWith('/map/operating-area'));
  await outline.check();
  assert.equal((await read).status(), 200);
  // Capture the visible map across render frames, independent of the layer implementation.
  for (let attempts = 0; attempts < 10 && !(await hasOutline(operator)); attempts++) {
    await operator.evaluate(() => new Promise(requestAnimationFrame));
  }
  assert.equal(await hasOutline(operator), true);
  await outline.uncheck();
  assert.equal(await hasOutline(operator), false);
  await panel.getByRole('button', { name: 'Clear area' }).click();
  await panel.getByText('No operating area', { exact: true }).waitFor();

});
