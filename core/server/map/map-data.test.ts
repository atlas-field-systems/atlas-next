import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { request } from 'node:https';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { gunzipSync, gzipSync } from 'node:zlib';
import { VectorTile } from '@mapbox/vector-tile';
import { protocolVersion } from '@atlas/protocol';
import { PbfReader, PbfWriter } from 'pbf';
import sharp from 'sharp';
import { create } from 'tar';
import { fromGeojsonVt } from 'vt-pbf';
import { createTestDirectory, parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

const retinaSprite = 'ofm@2x';

function mapRequest(core: Awaited<ReturnType<typeof startTestCore>>, path: string, headers: Record<string, string> = {}, key = core.apiKey, method = 'GET') {
  return new Promise<{ status: number | undefined; headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = request(new URL(path, core.url), { method, agent: false, ca: core.cert, headers: {
      ...(key && { authorization: 'Bearer ' + key }), 'atlas-protocol-version': protocolVersion, ...headers
    } }, res => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk)).on('error', reject).on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject).end();
  });
}

type MapResponse = Awaited<ReturnType<typeof mapRequest>>;

function vectorPoint(x = 1024, y = 3072) {
  return fromGeojsonVt({ place: { features: [{ type: 1, geometry: [[x, y]], tags: { name: 'Town' } }] } }, { version: 2 });
}

function assertVectorPoint(response: MapResponse, coordinates = [1024, 3072]) {
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-encoding'], 'gzip');
  const { layers } = new VectorTile(new PbfReader(gunzipSync(response.body)));
  assert.deepEqual(Object.keys(layers), ['place']);
  const place = layers.place;
  assert.equal(place.length, 1);
  const point = place.feature(0);
  assert.deepEqual({ ...point.properties }, { name: 'Town' });
  assert.deepEqual(point.loadGeometry().map(ring => ring.map(({ x, y }) => [x, y])), [[coordinates]]);
}

function solidTerrain(height: number) {
  const value = 32768 + height;
  const background = { r: value >> 8, g: value & 255, b: 0 };
  return sharp({ create: { width: 512, height: 512, channels: 3, background } }).webp({ lossless: true }).toBuffer();
}

async function assertTerrain(response: MapResponse, height: number) {
  assert.equal(response.status, 200);
  assert.equal(response.headers['content-type'], 'image/webp');
  const tile = sharp(response.body);
  const { width, height: rows, format } = await tile.metadata();
  assert.deepEqual({ width, rows, format }, { width: 512, rows: 512, format: 'webp' });
  const value = 32768 + height;
  const pixel = await tile.extract({ left: 256, top: 256, width: 1, height: 1 }).ensureAlpha().raw().toBuffer();
  assert.deepEqual([...pixel], [value >> 8, value & 255, 0, 255]);
}

const adminAreaPath = '/admin/operating-area';
const publicAreaPath = '/map/operating-area';
const areaPassword = 'test-area-password';

async function areaSession(core: Awaited<ReturnType<typeof startTestCore>>, username: string) {
  const login = await core.client().send('/login', { username, password: areaPassword });
  assert.equal(login.status, 200);
  assert.ok(isRecord(login.body) && typeof login.body.session === 'string');
  return login.body.session;
}

test('Only an Admin can set and clear the operating area across Runs', async t => {
  const dataDir = await createTestDirectory('atlas-operating-area-');
  setupAdmin(dataDir, 'area-admin', areaPassword);
  const core = await startTestCore(t, dataDir);
  const adminSession = await areaSession(core, 'area-admin');
  const admin = core.client(core.apiKey, { session: adminSession });
  assert.equal((await admin.send('/admin/accounts/create', {
    username: 'area-operator', password: areaPassword, role: 'Operator'
  })).status, 201);
  const operatorSession = await areaSession(core, 'area-operator');
  const operator = core.client(core.apiKey, { session: operatorSession });
  const selection = { centre: { latitude: 45.1, longitude: 6.2 }, side: 100 };
  assert.deepEqual(await operator.send(publicAreaPath), { status: 200, body: { area: null } });
  assert.equal((await operator.send(adminAreaPath)).status, 403);
  assert.equal((await operator.call(adminAreaPath, 'PUT', selection)).status, 403);
  assert.equal((await operator.call(adminAreaPath, 'DELETE')).status, 403);
  assert.equal((await core.client().send(adminAreaPath)).status, 401);
  const result = await admin.call(adminAreaPath, 'PUT', selection);
  assert.equal(result.status, 200);
  assert.ok(isRecord(result.body) && isRecord(result.body.area));
  const { area } = result.body;
  assert.deepEqual({ centre: area.centre, side: area.side }, selection);
  assert.deepEqual(await operator.send(publicAreaPath), { status: 200, body: { area } });
  await core.close();

  const restarted = await startTestCore(t, dataDir);
  assert.deepEqual(await restarted.client().send(publicAreaPath), { status: 200, body: { area } });
  const headers = { 'x-atlas-session': await areaSession(restarted, 'area-admin') };
  assert.equal((await mapRequest(restarted, adminAreaPath, headers, restarted.apiKey, 'DELETE')).status, 204);
  assert.deepEqual(await restarted.client().send(publicAreaPath), { status: 200, body: { area: null } });
  await restarted.close();

  const cleared = await startTestCore(t, dataDir);
  assert.deepEqual(await cleared.client().send(publicAreaPath), { status: 200, body: { area: null } });
});

test('Core rejects an invalid MapLibre layer in a copied style', async t => {
  const dataDir = await createTestDirectory('atlas-invalid-style-');
  const world = join(dataDir, 'map', 'world');
  await mkdir(world, { recursive: true });
  await writeFile(join(world, 'style.json'), JSON.stringify({
    version: 8, sources: { openmaptiles: { type: 'vector' } }, layers: [{ id: 'ground', type: 'invalid', source: 'openmaptiles', 'source-layer': 'place' }]
  }));
  const core = await startTestCore(t, dataDir);
  assert.equal((await mapRequest(core, '/map/style.json')).status, 404);
});

test('Core serves map data copied in by an Admin with normal API authorization', async t => {
  const dataDir = await createTestDirectory('atlas-world-layer-');
  const vector = gzipSync(vectorPoint());
  const style = JSON.stringify({ version: 8, sources: {}, layers: [] });
  const files = {
    'style.json': style,
    'tiles/vector/0/0/0.pbf': vector,
    'tiles/terrain/6/63/63.webp': await solidTerrain(70),
    'fonts/Noto Sans Regular/0-255.pbf': 'glyphs',
    ['sprites/' + retinaSprite + '.png']: 'sprite',
    'geoid/egm2008.tif': '0123456789'
  };
  for (const [name, bytes] of Object.entries(files)) {
    const path = join(dataDir, 'map', 'world', name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const core = await startTestCore(t, dataDir, [], undefined, { interfaceOrigin: 'https://ui.example.test' });

  assert.equal((await mapRequest(core, '/map/style.json', {}, '')).status, 401);
  assert.equal((await mapRequest(core, '/map/style.json', { 'atlas-protocol-version': '0.0.1' })).status, 409);
  const mapStyle = await mapRequest(core, '/map/style.json');
  assert.equal(mapStyle.status, 200);
  assert.equal(mapStyle.body.toString(), style);
  const tag = mapStyle.headers.etag;
  assert.equal(typeof tag, 'string');
  const unchanged = await mapRequest(core, '/map/style.json', { 'if-none-match': tag ?? '' });
  assert.equal(unchanged.status, 304);
  assert.equal(unchanged.body.length, 0);
  const tile = await mapRequest(core, '/map/tiles/vector/0/0/0.pbf');
  assert.equal(tile.headers['content-type'], 'application/vnd.mapbox-vector-tile');
  assertVectorPoint(tile);
  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/6/63/63.webp'), 70);
  assert.equal((await mapRequest(core, '/map/fonts/Noto%20Sans%20Regular/0-255.pbf')).body.toString(), 'glyphs');
  assert.equal((await mapRequest(core, '/map/sprites/' + retinaSprite + '.png')).body.toString(), 'sprite');
  assert.equal((await mapRequest(core, '/map/tiles/vector/15/0/0.pbf')).status, 404);
  assert.equal((await mapRequest(core, '/map/tiles/terrain/6/0/0.webp')).status, 404);
  assert.equal((await mapRequest(core, '/map/fonts/%2e%2e%2fsprites/0-255.pbf')).status, 404);

  const grid = '/map/geoid/egm2008.tif';
  assert.equal((await mapRequest(core, grid)).body.toString(), '0123456789');
  const range = await mapRequest(core, grid, { range: 'bytes=2-5', origin: 'https://ui.example.test' });
  assert.equal(range.status, 206);
  assert.equal(range.body.toString(), '2345');
  assert.equal(range.headers['accept-ranges'], 'bytes');
  assert.equal(range.headers['content-range'], 'bytes 2-5/10');
  assert.match(String(range.headers['access-control-expose-headers']), /Content-Range/);
  assert.equal((await mapRequest(core, grid, { range: 'bytes=-3' })).body.toString(), '789');
  assert.equal((await mapRequest(core, grid, { range: 'bytes=8-' })).body.toString(), '89');
  const unavailable = await mapRequest(core, grid, { range: 'bytes=10-' });
  assert.equal(unavailable.status, 416);
  assert.equal(unavailable.headers['content-range'], 'bytes */10');
});

function archive(tiles: readonly Buffer[], { vector = false } = {}) {
  const tileDataOffset = 16_384;
  const header = Buffer.alloc(tileDataOffset);
  header.write('PMTiles');
  header[7] = 3;
  // Three entries: two adjacent tiles reuse the first blob; the last entry is at z7.
  const lengths = tiles.flatMap(tile => {
    let length = tile.length;
    const bytes: number[] = [];
    while (length >= 128) {
      bytes.push((length % 128) + 128);
      length = Math.floor(length / 128);
    }
    return [...bytes, length];
  });
  const directory = Buffer.from([3, 0, 1, 0xd4, 0x2a, 1, 2, 1, ...lengths, 1, 0, 0]);
  header.writeBigUInt64LE(127n, 8);
  header.writeBigUInt64LE(BigInt(directory.length), 16);
  header.writeBigUInt64LE(BigInt(tileDataOffset), 56);
  header.writeBigUInt64LE(BigInt(tiles.reduce((size, tile) => size + tile.length, 0)), 64);
  header[96] = 1; // clustered
  header[97] = 1; // uncompressed directory
  header[98] = vector ? 2 : 1;
  header[99] = vector ? 1 : 4;
  header[101] = 7;
  directory.copy(header, 127);
  return Buffer.concat([header, ...tiles]);
}

async function upstream(t: TestContext, vector: Buffer, terrain: Buffer, { chunkedDetail = false } = {}) {
  const dir = await createTestDirectory('atlas-map-upstream-');
  const fixtures = {
    'ofm/Noto Sans Regular/0-255.pbf': 'glyphs',
    'ofm_f384/ofm.json': '{}',
    'ofm_f384/ofm.png': 'sprite',
    ['ofm_f384/' + retinaSprite + '.json']: '{}',
    ['ofm_f384/' + retinaSprite + '.png']: 'retina sprite'
  };
  for (const [name, content] of Object.entries(fixtures)) {
    const path = join(dir, name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  }
  const assets = new Map([
    ['/archives/files.txt', Buffer.from('areas/planet/20260101_080001_pt/tiles.pmtiles\nareas/planet/20251224_080001_pt/tiles.pmtiles\n')],
    ['/archives/areas/planet/20260101_080001_pt/tiles.pmtiles', vector],
    ['/terrain.pmtiles', terrain],
    ['/fonts.tar.gz', await packed('ofm')],
    ['/sprites.tar.gz', await packed('ofm_f384')],
    ['/egm2008.tif', Buffer.from('geoid')],
    ['/planet', Buffer.from(JSON.stringify({ maxzoom: 14, tiles: ['/detail/{z}/{x}/{y}.pbf'] }))],
    ['/tilejson.json', Buffer.from(JSON.stringify({ maxzoom: 18 }))],
    ['/style', Buffer.from(JSON.stringify({ version: 8, glyphs: 'https://upstream/glyphs', sprite: 'https://upstream/sprites',
      sources: { ne2_shaded: { type: 'raster' }, openmaptiles: { type: 'vector', url: 'https://upstream/tiles' } }, layers: [
        { id: 'ground', type: 'background' },
        { id: 'shaded', type: 'raster', source: 'ne2_shaded' },
        { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water' }
      ] }))]
  ]);
  async function packed(directory: string) {
    const file = join(dir, directory + '.tar.gz');
    await create({ gzip: true, cwd: dir, file }, [directory]);
    return readFile(file);
  }

  const requests: { path: string; bytes: number; agent: string | undefined }[] = [];
  const held = new Map<string, () => void>();
  let online = true;
  const server = createServer((req, res) => {
    const path = req.url ?? '';
    const range = req.headers.range;
    const observed = { path, bytes: 0, agent: req.headers['user-agent'] };
    requests.push(observed);
    const pause = held.get(path);
    if (pause) {
      held.delete(path);
      pause();
      return;
    }
    if (!online) return res.writeHead(503).end();
    const body = assets.get(path);
    if (!body) return res.writeHead(404).end();
    const requestRange = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
    if (!requestRange) {
      observed.bytes = body.length;
      if (chunkedDetail && path.startsWith('/detail/')) res.writeHead(200, { 'transfer-encoding': 'chunked' });
      return res.end(body);
    }
    const start = Number(requestRange[1]);
    const end = Math.min(body.length - 1, Number(requestRange[2]));
    const part = body.subarray(start, end + 1);
    observed.bytes = part.length;
    return res.writeHead(206, { 'content-range': `bytes ${start}-${end}/${body.length}`, etag: '"fixture"' }).end(part);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const close = () => new Promise<void>(resolve => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  t.after(close);
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port;
  return { assets, requests, close, holdNext(path: string) {
    const requested = Promise.withResolvers<void>();
    held.set(path, requested.resolve);
    return requested.promise;
  }, setOnline: (value: boolean) => { online = value; }, sources: {
    vectorIndex: base + '/archives/files.txt', terrainArchive: base + '/terrain.pmtiles',
    vectorTileJson: base + '/planet', terrainTileJson: base + '/tilejson.json', terrainTiles: base + '/terrain/{z}/{x}/{y}.webp',
    style: base + '/style', fonts: base + '/fonts.tar.gz', sprites: base + '/sprites.tar.gz', geoid: base + '/egm2008.tif'
  } };
}

test('Core rejects an invalid MapLibre layer before installing the world layer', async t => {
  const vector = gzipSync(vectorPoint());
  const terrain = await readFile(new URL('./fixtures/terrain-world.webp', import.meta.url));
  const server = await upstream(t, archive([vector, vector, vector], { vector: true }), archive([terrain, terrain, terrain]));
  server.assets.set('/style', Buffer.from(JSON.stringify({
    version: 8, sources: { openmaptiles: { type: 'vector' } }, layers: [{ id: 'ground', type: 'invalid', source: 'openmaptiles', 'source-layer': 'place' }]
  })));
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const deadline = AbortSignal.timeout(5000);
  for (;;) {
    assert.equal((await mapRequest(core, '/map/style.json')).status, 404);
    const diagnostic = await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8');
    if (diagnostic.includes('Could not install the map world layer')) {
      assert.match(diagnostic, /layers\[0\]\.type.*invalid/);
      break;
    }
    await setTimeout(20, undefined, { signal: deadline });
  }
});

async function areaProgress(admin: ReturnType<Awaited<ReturnType<typeof startTestCore>>['client']>) {
  const deadline = AbortSignal.timeout(10000);
  for (;;) {
    const result = await admin.send(adminAreaPath);
    assert.equal(result.status, 200);
    assert.ok(isRecord(result.body) && isRecord(result.body.progress));
    const progress = result.body.progress;
    if (progress.percent === 100) return progress;
    await setTimeout(25, undefined, { signal: deadline });
  }
}

test('Operating area preparation continues through empty zooms up to the declared maxzoom', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-zoom-');
  setupAdmin(dataDir, 'area-admin', areaPassword);
  server.assets.set('/planet', Buffer.from(JSON.stringify({ maxzoom: 2, tiles: ['/detail/{z}/{x}/{y}.pbf'] })));
  server.assets.set('/tilejson.json', Buffer.from(JSON.stringify({ maxzoom: 3 })));
  const vector = gzipSync(vectorPoint());
  server.assets.set('/detail/0/0/0.pbf', vector);
  server.assets.set('/detail/2/2/1.pbf', vector);
  const terrain = await readFile(new URL('./fixtures/terrain-world.webp', import.meta.url));
  server.assets.set('/terrain/0/0/0.webp', terrain);
  server.assets.set('/terrain/3/4/3.webp', terrain);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
  assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 4, failed: 0, total: 4 });
  assert.deepEqual(server.requests.filter(({ path }) => path.startsWith('/detail/')).map(({ path }) => path),
    ['/detail/0/0/0.pbf', '/detail/1/1/0.pbf', '/detail/2/2/1.pbf']);
  assert.deepEqual(server.requests.filter(({ path }) => path.startsWith('/terrain/')).map(({ path }) => path),
    ['/terrain/0/0/0.webp', '/terrain/1/1/0.webp', '/terrain/2/2/1.webp', '/terrain/3/4/3.webp']);
});

test('Core resumes interrupted operating area preparation without requesting held tiles again', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-resume-');
  await mkdir(join(dataDir, 'map', 'world'), { recursive: true });
  setupAdmin(dataDir, 'area-admin', areaPassword);
  server.assets.set('/planet', Buffer.from(JSON.stringify({ maxzoom: 0, tiles: ['/detail/{z}/{x}/{y}.pbf'] })));
  server.assets.set('/tilejson.json', Buffer.from(JSON.stringify({ maxzoom: 1 })));
  const root = '/terrain/0/0/0.webp';
  const detail = '/terrain/1/1/0.webp';
  server.assets.set(root, await readFile(new URL('./fixtures/terrain-world.webp', import.meta.url)));
  server.assets.set(detail, await readFile(new URL('./fixtures/terrain-detail.webp', import.meta.url)));
  const requested = server.holdNext(detail);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
  assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
  await requested;
  await core.close();

  const restarted = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const resumedAdmin = restarted.client(restarted.apiKey, { session: await areaSession(restarted, 'area-admin') });
  assert.deepEqual(await areaProgress(resumedAdmin), { percent: 100, done: 2, failed: 0, total: 2 });
  assert.equal(server.requests.filter(({ path }) => path === root).length, 1);
  assert.equal(server.requests.filter(({ path }) => path === detail).length, 2);
});

test('Core prepares full detail, protects it offline and releases the previous area when moved', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-cache-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 4000 }));
  setupAdmin(dataDir, 'area-admin', areaPassword);
  const vector = gzipSync(vectorPoint());
  const firstTerrain = await solidTerrain(10);
  const nextTerrain = await solidTerrain(20);
  const worldTerrain = await solidTerrain(0);
  const pressure = await solidTerrain(30);
  for (let z = 0; z <= 14; z++) {
    const scale = 2 ** (14 - z);
    server.assets.set(`/detail/${z}/${Math.floor(8237 / scale)}/${Math.floor(8146 / scale)}.pbf`, vector);
  }
  for (let z = 0; z <= 18; z++) {
    const scale = 2 ** (18 - z);
    const east = Math.floor(131800 / scale);
    const west = Math.floor(130343 / scale);
    server.assets.set(`/terrain/${z}/${east}/${west}.webp`, z === 0 ? worldTerrain : firstTerrain);
    if (z > 0) server.assets.set(`/terrain/${z}/${west}/${east}.webp`, nextTerrain);
  }
  server.assets.set('/terrain/7/11/20.webp', pressure);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
  const prepare = (latitude: number, longitude: number, side = 1) =>
    admin.call(adminAreaPath, 'PUT', { centre: { latitude, longitude }, side });
  const firstTile = '/map/tiles/terrain/18/131800/130343.webp';
  const nextTile = '/map/tiles/terrain/18/130343/131800.webp';

  const big = await prepare(1, 1, 1_000_000);
  assert.equal(big.status, 400);
  assert.ok(isRecord(big.body) && typeof big.body.error === 'string');
  assert.match(big.body.error, /too large.*3,000.*smaller/i);
  assert.deepEqual(await core.client().send(publicAreaPath), { status: 200, body: { area: null } });
  assert.ok(!server.requests.some(({ path }) => path.startsWith('/detail/')));

  assert.equal((await prepare(1, 1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 34, failed: 0, total: 34 });
  assert.ok(server.requests.filter(({ path }) => path.startsWith('/detail/')).every(({ agent }) => agent?.startsWith('Atlas-Core/')));
  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/7/11/20.webp'), 30);
  server.setOnline(false);
  assertVectorPoint(await mapRequest(core, '/map/tiles/vector/14/8237/8146.pbf'));
  await assertTerrain(await mapRequest(core, firstTile), 10);

  server.setOnline(true);
  assert.equal((await prepare(-1, -1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 20, failed: 0, total: 20 });
  server.setOnline(false);
  await assertTerrain(await mapRequest(core, firstTile), 10);
  await assertTerrain(await mapRequest(core, nextTile), 20);
  await core.close();

  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: nextTerrain.length }));
  const restarted = await startTestCore(t, dataDir);
  const offlineAdmin = restarted.client(restarted.apiKey, { session: await areaSession(restarted, 'area-admin') });
  assert.deepEqual(await areaProgress(offlineAdmin), { percent: 100, done: 20, failed: 0, total: 20 });
  await assertTerrain(await mapRequest(restarted, firstTile), 0);
  await assertTerrain(await mapRequest(restarted, nextTile), 20);
});

test('Moving or clearing an operating area evicts tiles when their protection ends over budget', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-eviction-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 1 }));
  setupAdmin(dataDir, 'area-admin', areaPassword);
  const terrain = await solidTerrain(200);
  const root = '/terrain/0/0/0.webp';
  const east = '/terrain/1/1/0.webp';
  server.assets.set(root, await solidTerrain(100));
  server.assets.set(east, terrain);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const session = await areaSession(core, 'area-admin');
  const admin = core.client(core.apiKey, { session });
  const prepare = (longitude: number) =>
    admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude }, side: 1 });
  const tile = (path: string) => mapRequest(core, '/map/tiles' + path);
  assert.equal((await prepare(1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 2, failed: 0, total: 2 });
  server.setOnline(false);
  await assertTerrain(await tile(east), 200);

  server.setOnline(true);
  assert.equal((await prepare(-1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 1, failed: 0, total: 1 });
  server.setOnline(false);
  await assertTerrain(await tile(east), 100);
  await assertTerrain(await tile(root), 100);
  assert.equal((await mapRequest(core, adminAreaPath, { 'x-atlas-session': session }, core.apiKey, 'DELETE')).status, 204);
  assert.equal((await tile(root)).status, 404);
});

for (const [chunkedDetail, restart] of [[false, false], [true, false], [false, true]]) {
  test(`The OpenFreeMap byte budget stops preparation with ${chunkedDetail ? 'chunked' : 'fixed-length'} tiles${restart ? ' across a restart' : ''}`, async t => {
    const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0), { chunkedDetail });
    const dataDir = await createTestDirectory('atlas-area-byte-budget-');
    setupAdmin(dataDir, 'area-admin', areaPassword);
    // Pad a valid MVT with an unknown protobuf field so the source spends 8 MB per tile.
    const padding = new PbfWriter();
    padding.writeBytesField(16, Buffer.alloc(8_000_000, 1));
    const body = Buffer.concat([vectorPoint(), padding.finish()]);
    const paths = ['0/0/0', '1/1/0', '2/2/1', '3/4/3', '4/8/7', '5/16/15', '6/32/31', '7/64/63']
      .map(tile => `/detail/${tile}.pbf`);
    for (const path of paths) server.assets.set(path, body);
    const interrupted = restart ? server.holdNext(paths[6]) : undefined;
    let core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
    let admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
    assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
    if (interrupted) {
      await interrupted;
      await core.close();
      core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
      admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
    }
    assert.deepEqual(await areaProgress(admin), { percent: 100, done: 6, failed: 9, total: 15 });
    assert.deepEqual(server.requests.filter(({ path }) => path.startsWith('/detail/')).map(({ path }) => path),
      [...paths.slice(0, 7), ...(restart ? [paths[6]] : [])]);
    const diagnostic = await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8');
    assert.equal(diagnostic.match(/50 MB OpenFreeMap download limit/g)?.length, 1);
    server.setOnline(false);
    const loaded = await mapRequest(core, '/map/tiles/vector/5/16/15.pbf');
    assertVectorPoint(loaded);
    const fallback = await mapRequest(core, '/map/tiles/vector/6/32/31.pbf');
    assertVectorPoint(fallback, [2048, 2048]);
  });
}

test('a fresh Core extracts the world layer once and can serve the same copy offline', async t => {
  const high = Buffer.alloc(96 * 1024);
  const v0 = gzipSync(vectorPoint());
  const v1 = gzipSync(vectorPoint(1024, 1024));
  const t0 = await solidTerrain(10);
  const t1 = await solidTerrain(20);
  const server = await upstream(t, archive([v0, v1, high], { vector: true }), archive([t0, t1, high]));
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const deadline = AbortSignal.timeout(5000);
  let style = await mapRequest(core, '/map/style.json');
  while (style.status === 404) {
    await setTimeout(20, undefined, { signal: deadline });
    style = await mapRequest(core, '/map/style.json');
  }
  assert.equal(style.status, 200);
  const result = parseJson(style.body);
  assert.ok(isRecord(result) && isRecord(result.sources));
  assert.partialDeepStrictEqual(result, {
    version: 8,
    glyphs: '/map/fonts/{fontstack}/{range}.pbf',
    sprite: '/map/sprites/ofm',
    layers: [{ id: 'ground' }, { id: 'water' }],
    sources: {
      openmaptiles: { type: 'vector', tiles: ['/map/tiles/vector/{z}/{x}/{y}.pbf'], maxzoom: 14 },
      terrain: { type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 18, encoding: 'terrarium', tileSize: 512 }
    }
  });
  assert.deepEqual(Object.keys(result.sources).sort(), ['openmaptiles', 'terrain']);
  const { openmaptiles, terrain } = result.sources;
  assert.ok(isRecord(openmaptiles) && isRecord(terrain));
  assert.match(String(openmaptiles.attribution), /OpenStreetMap/);
  assert.match(String(terrain.attribution), /Mapterhorn/);
  assert.ok(Array.isArray(result.layers));
  assert.equal(result.layers.length, 2);
  assertVectorPoint(await mapRequest(core, '/map/tiles/vector/0/0/0.pbf'));
  assertVectorPoint(await mapRequest(core, '/map/tiles/vector/1/0/1.pbf'), [1024, 1024]);
  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/1/0/0.webp'), 20);
  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/1/1/0.webp'), 10);
  assert.equal((await mapRequest(core, '/map/fonts/Noto%20Sans%20Regular/0-255.pbf')).body.toString(), 'glyphs');
  assert.equal((await mapRequest(core, '/map/sprites/' + retinaSprite + '.png')).body.toString(), 'retina sprite');
  assert.equal((await mapRequest(core, '/map/geoid/egm2008.tif')).body.toString(), 'geoid');

  for (const path of ['/archives/areas/planet/20260101_080001_pt/tiles.pmtiles', '/terrain.pmtiles']) {
    const reads = server.requests.filter(request => request.path === path);
    const bytes = reads.reduce((total, read) => total + read.bytes, 0);
    assert.ok(bytes > 0 && bytes < high.length, `Core read ${bytes} bytes from ${path} for the world layer`);
    assert.ok(reads.every(request => request.agent?.startsWith('Atlas')));
  }
  await core.close();
  const count = server.requests.length;
  const installed = await startTestCore(t, core.dataDir, [], undefined, { mapDataSources: server.sources });
  assert.equal((await mapRequest(installed, '/map/style.json')).status, 200);
  const restartDeadline = AbortSignal.timeout(5000);
  for (;;) {
    const diagnostics = await readFile(join(dirname(installed.eventLog), 'diagnostic.log'), 'utf8');
    if (/Map world layer ready|Could not install the map world layer/.test(diagnostics)) {
      assert.equal(server.requests.length, count);
      assert.match(diagnostics, /Map world layer ready/);
      break;
    }
    await setTimeout(20, undefined, { signal: restartDeadline });
  }
  await server.close();
  const offline = await createTestDirectory('atlas-offline-');
  await cp(join(core.dataDir, 'map'), join(offline, 'map'), { recursive: true });
  const copied = await startTestCore(t, offline, [], undefined, { mapDataSources: server.sources });
  assert.deepEqual((await mapRequest(copied, '/map/style.json')).body, style.body);
  await assertTerrain(await mapRequest(copied, '/map/tiles/terrain/0/0/0.webp'), 10);
});

test('Core fetches requested detail once and serves it offline in a new Run', async t => {
  const detail = Buffer.from(vectorPoint());
  const v0 = gzipSync(vectorPoint(1024, 1024));
  const terrain = await solidTerrain(0);
  const server = await upstream(t, archive([v0, v0, v0], { vector: true }), archive([terrain, terrain, terrain]));
  server.assets.set('/detail/7/34/65.pbf', detail);
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const path = '/map/tiles/vector/7/34/65.pbf';
  assert.equal((await mapRequest(core, path, {}, '')).status, 401);
  assert.equal((await mapRequest(core, '/map/tiles/vector/7/128/65.pbf')).status, 404);
  assert.deepEqual(server.requests.filter(({ path }) => path === '/planet' || path.startsWith('/detail/')), []);

  const [first, concurrent] = await Promise.all([mapRequest(core, path), mapRequest(core, path)]);
  assertVectorPoint(first);
  assertVectorPoint(concurrent);
  assert.equal(server.requests.filter(({ path }) => path === '/detail/7/34/65.pbf').length, 1);
  await server.close();
  assertVectorPoint(await mapRequest(core, path));
  await core.close();

  const restarted = await startTestCore(t, core.dataDir, [], undefined, { mapDataSources: server.sources });
  assert.notEqual(restarted.eventLog, core.eventLog);
  assertVectorPoint(await mapRequest(restarted, path));
});

test('Core keeps frequently used tiles when the cache fills and retains the world layer', async t => {
  const world = await solidTerrain(7);
  const detail = await solidTerrain(8);
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-cache-limit-');
  await mkdir(join(dataDir, 'map', 'world', 'tiles', 'terrain', '0', '0'), { recursive: true });
  await writeFile(join(dataDir, 'map', 'world', 'tiles', 'terrain', '0', '0', '0.webp'), world);
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: detail.length * 2 }));
  for (const x of [10, 11, 12]) server.assets.set(`/terrain/7/${x}/20.webp`, detail);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const tile = (x: number) => mapRequest(core, `/map/tiles/terrain/7/${x}/20.webp`);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(11)).status, 200);
  assert.equal((await tile(12)).status, 200);
  server.setOnline(false);
  await assertTerrain(await tile(10), 8);
  await assertTerrain(await tile(12), 8);
  await assertTerrain(await tile(11), 7);
  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/0/0/0.webp'), 7);
});

test('Core keeps a stale tile when refresh fails and replaces it after a successful refresh', async t => {
  const oldTile = await solidTerrain(100);
  const newTile = await solidTerrain(200);
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const sourcePath = '/terrain/7/64/64.webp';
  server.assets.set(sourcePath, oldTile);
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const tile = () => mapRequest(core, '/map/tiles/terrain/7/64/64.webp');
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  await assertTerrain(await tile(), 100);

  server.assets.set(sourcePath, newTile);
  clock.mock.mockImplementation(() => now + 30 * 24 * 60 * 60 * 1000);
  await assertTerrain(await tile(), 100);
  assert.equal(server.requests.filter(({ path }) => path === sourcePath).length, 1);

  clock.mock.mockImplementation(() => now + 31 * 24 * 60 * 60 * 1000);
  server.setOnline(false);
  const stale = await tile();
  assert.equal(stale.status, 200);
  await assertTerrain(stale, 100);
  assert.equal(server.requests.filter(({ path }) => path === sourcePath).length, 2);
  server.setOnline(true);
  await assertTerrain(await tile(), 200);
  server.setOnline(false);
  await assertTerrain(await tile(), 200);
});

test('Core refreshes stale prepared tiles and keeps them available offline', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-refresh-');
  setupAdmin(dataDir, 'area-admin', areaPassword);
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 1 }));
  const sourcePath = '/terrain/0/0/0.webp';
  const oldTile = await solidTerrain(100);
  const newTile = await solidTerrain(200);
  server.assets.set(sourcePath, oldTile);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
  const tile = () => mapRequest(core, '/map/tiles' + sourcePath);
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 1, failed: 0, total: 1 });

  clock.mock.mockImplementation(() => now + 31 * 24 * 60 * 60 * 1000);
  server.setOnline(false);
  await assertTerrain(await tile(), 100);
  server.assets.set(sourcePath, newTile);
  server.setOnline(true);
  await assertTerrain(await tile(), 200);
  server.setOnline(false);
  await assertTerrain(await tile(), 200);
});

test('Heights read cached terrain offline at the resolution Core holds', async t => {
  const dataDir = await createTestDirectory('atlas-cache-heights-');
  const geoid = join(dataDir, 'map', 'world', 'geoid');
  await mkdir(geoid, { recursive: true });
  await writeFile(join(geoid, 'egm2008.tif'), await readFile(new URL('./fixtures/test-geoid.tif', import.meta.url)));
  const terrain = await solidTerrain(1000);
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  server.assets.set('/terrain/7/64/63.webp', terrain);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const point = { latitude: 1 / 48, longitude: 1 / 48 };
  const heights = () => core.client().send('/map/heights', { points: [point] });
  assert.deepEqual(await heights(), { status: 200, body: { heights: [] } });
  assert.deepEqual(server.requests, []);

  await assertTerrain(await mapRequest(core, '/map/tiles/terrain/7/64/63.webp'), 1000);
  server.setOnline(false);
  assert.equal((await mapRequest(core, '/map/tiles/terrain/8/128/127.webp')).status, 200);
  const count = server.requests.length;
  const { status, body } = await heights();
  assert.equal(status, 200);
  assert.ok(isRecord(body) && Array.isArray(body.heights));
  const samples: unknown[] = body.heights;
  const [sample] = samples;
  assert.ok(isRecord(sample) && typeof sample.resolution === 'number');
  assert.deepEqual({ ...sample, resolution: Math.round(sample.resolution) },
    { ...point, height: 1032, source: 'Mapterhorn', resolution: 611 });
  assert.equal(server.requests.length, count);
});

test('Terrain tiles and heights use a held parent where fine terrain has nodata', async t => {
  const dataDir = await createTestDirectory('atlas-terrain-nodata-');
  const world = join(dataDir, 'map', 'world');
  const fine = Buffer.alloc(512 * 512 * 4);
  for (let y = 0; y < 512; y++) {
    for (let x = 256; x < 512; x++) fine.set([131, 232, 0, 255], (y * 512 + x) * 4);
  }
  for (const [path, bytes] of [
    ['tiles/terrain/0/0/0.webp', await readFile(new URL('./fixtures/terrain-world.webp', import.meta.url))],
    ['tiles/terrain/6/32/31.webp', await sharp(fine, { raw: { width: 512, height: 512, channels: 4 } })
      .webp({ lossless: true }).toBuffer()],
    ['geoid/egm2008.tif', await readFile(new URL('./fixtures/test-geoid.tif', import.meta.url))]
  ] as const) {
    const destination = join(world, path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, bytes);
  }
  const core = await startTestCore(t, dataDir);
  const point = { latitude: 1 / 48, longitude: 1 / 48 };
  const heights = await core.client().send('/map/heights', { points: [point] });
  assert.equal(heights.status, 200);
  assert.partialDeepStrictEqual(heights.body, { heights: [{ ...point, height: 19.75, source: 'Mapterhorn' }] });

  const tile = await mapRequest(core, '/map/tiles/terrain/6/32/31.webp');
  assert.equal(tile.status, 200);
  const { data, info } = await sharp(tile.body).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual([info.width, info.height], [512, 512]);
  const pixel = (x: number) => [...data.subarray((510 * 512 + x) * 4, (510 * 512 + x) * 4 + 4)];
  assert.deepEqual(pixel(1), [127, 243, 192, 255]); // -12.25 m from the parent
  assert.deepEqual(pixel(400), [131, 232, 0, 255]); // 1000 m from the fine tile
});
