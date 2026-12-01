import assert from 'node:assert/strict';
import { once } from 'node:events';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { request } from 'node:https';
import { dirname, join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { gzipSync } from 'node:zlib';
import { protocolVersion } from '@atlas/protocol';
import sharp from 'sharp';
import { create } from 'tar';
import { createTestDirectory, isRecord, parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';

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

test('Core serves map data copied in by an Admin with normal API authorization', async t => {
  const dataDir = await createTestDirectory('atlas-world-layer-');
  const vector = gzipSync('MVT');
  const style = JSON.stringify({ version: 8, sources: {}, layers: [] });
  const files = {
    'style.json': style,
    'tiles/vector/0/0/0.pbf': vector,
    'tiles/terrain/6/63/63.webp': 'terrain',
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
  assert.equal((await mapRequest(core, '/map/style.json')).body.toString(), style);
  const tile = await mapRequest(core, '/map/tiles/vector/0/0/0.pbf');
  assert.equal(tile.status, 200);
  assert.equal(tile.headers['content-type'], 'application/vnd.mapbox-vector-tile');
  assert.equal(tile.headers['content-encoding'], 'gzip');
  assert.deepEqual(tile.body, vector);
  const terrain = await mapRequest(core, '/map/tiles/terrain/6/63/63.webp');
  assert.equal(terrain.headers['content-type'], 'image/webp');
  assert.equal(terrain.body.toString(), 'terrain');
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
    ['/planet', Buffer.from(JSON.stringify({ tiles: ['/detail/{z}/{x}/{y}.pbf'] }))],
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
  let online = true;
  const server = createServer((req, res) => {
    const path = req.url ?? '';
    const range = req.headers.range;
    const observed = { path, bytes: 0, agent: req.headers['user-agent'] };
    requests.push(observed);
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
  return { assets, requests, close, setOnline: (value: boolean) => { online = value; }, sources: {
    vectorIndex: base + '/archives/files.txt', terrainArchive: base + '/terrain.pmtiles',
    vectorTileJson: base + '/planet', terrainTiles: base + '/terrain/{z}/{x}/{y}.webp',
    style: base + '/style', fonts: base + '/fonts.tar.gz', sprites: base + '/sprites.tar.gz', geoid: base + '/egm2008.tif'
  } };
}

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

test('Operating area preparation stops each source at its first empty zoom', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-zoom-');
  setupAdmin(dataDir, 'area-admin', areaPassword);
  server.assets.set('/detail/0/0/0.pbf', gzipSync('vector'));
  const terrain = Buffer.from('terrain');
  server.assets.set('/terrain/0/0/0.webp', terrain);
  server.assets.set('/terrain/1/1/0.webp', terrain);
  server.assets.set('/terrain/2/2/1.webp', terrain);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
  assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 4, failed: 0, total: 4 });
  assert.ok(server.requests.some(({ path }) => path.startsWith('/detail/1/')));
  assert.ok(server.requests.some(({ path }) => path.startsWith('/terrain/3/')));
  assert.ok(!server.requests.some(({ path }) => /^\/detail\/(?:[2-9]|\d{2})\//.test(path)));
  assert.ok(!server.requests.some(({ path }) => /^\/terrain\/(?:[4-9]|\d{2})\//.test(path)));
});

test('Core prepares full detail, protects it offline and releases the previous area when moved', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-cache-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 1000 }));
  setupAdmin(dataDir, 'area-admin', areaPassword);
  const vector = gzipSync('vector');
  const firstTerrain = Buffer.alloc(16, 1);
  const nextTerrain = Buffer.alloc(16, 2);
  const pressure = Buffer.alloc(998, 3);
  for (let z = 0; z <= 14; z++) {
    const scale = 2 ** (14 - z);
    server.assets.set(`/detail/${z}/${Math.floor(8237 / scale)}/${Math.floor(8146 / scale)}.pbf`, vector);
  }
  for (let z = 0; z <= 18; z++) {
    const scale = 2 ** (18 - z);
    const east = Math.floor(131800 / scale);
    const west = Math.floor(130343 / scale);
    server.assets.set(`/terrain/${z}/${east}/${west}.webp`, firstTerrain);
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
  assert.deepEqual((await mapRequest(core, '/map/tiles/terrain/7/11/20.webp')).body, pressure);
  server.setOnline(false);
  assert.deepEqual((await mapRequest(core, '/map/tiles/vector/14/8237/8146.pbf')).body, vector);
  assert.deepEqual((await mapRequest(core, firstTile)).body, firstTerrain);

  server.setOnline(true);
  assert.equal((await prepare(-1, -1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 20, failed: 0, total: 20 });
  server.setOnline(false);
  assert.deepEqual((await mapRequest(core, firstTile)).body, firstTerrain);
  assert.deepEqual((await mapRequest(core, nextTile)).body, nextTerrain);
  await core.close();

  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: nextTerrain.length }));
  const restarted = await startTestCore(t, dataDir);
  const offlineAdmin = restarted.client(restarted.apiKey, { session: await areaSession(restarted, 'area-admin') });
  assert.deepEqual(await areaProgress(offlineAdmin), { percent: 100, done: 20, failed: 0, total: 20 });
  assert.equal((await mapRequest(restarted, firstTile)).status, 404);
  assert.deepEqual((await mapRequest(restarted, nextTile)).body, nextTerrain);
});

test('Moving or clearing an operating area evicts tiles when their protection ends over budget', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-eviction-');
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 1 }));
  setupAdmin(dataDir, 'area-admin', areaPassword);
  const terrain = Buffer.from('prepared terrain');
  const root = '/terrain/0/0/0.webp';
  const east = '/terrain/1/1/0.webp';
  server.assets.set(root, terrain);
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
  assert.deepEqual((await tile(east)).body, terrain);

  server.setOnline(true);
  assert.equal((await prepare(-1)).status, 200);
  assert.deepEqual(await areaProgress(admin), { percent: 100, done: 1, failed: 0, total: 1 });
  server.setOnline(false);
  assert.equal((await tile(east)).status, 404);
  assert.deepEqual((await tile(root)).body, terrain);
  assert.equal((await mapRequest(core, adminAreaPath, { 'x-atlas-session': session }, core.apiKey, 'DELETE')).status, 204);
  assert.equal((await tile(root)).status, 404);
});

for (const chunkedDetail of [false, true]) {
  test(`The OpenFreeMap byte budget stops preparation with ${chunkedDetail ? 'chunked' : 'fixed-length'} tiles`, async t => {
    const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0), { chunkedDetail });
    const dataDir = await createTestDirectory('atlas-area-byte-budget-');
    setupAdmin(dataDir, 'area-admin', areaPassword);
    const body = Buffer.alloc(8_000_000, 1);
    const paths = ['0/0/0', '1/1/0', '2/2/1', '3/4/3', '4/8/7', '5/16/15', '6/32/31', '7/64/63']
      .map(tile => `/detail/${tile}.pbf`);
    for (const path of paths) server.assets.set(path, body);
    const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
    const admin = core.client(core.apiKey, { session: await areaSession(core, 'area-admin') });
    assert.equal((await admin.call(adminAreaPath, 'PUT', { centre: { latitude: 1, longitude: 1 }, side: 1 })).status, 200);
    assert.deepEqual(await areaProgress(admin), { percent: 100, done: 6, failed: 9, total: 15 });
    assert.deepEqual(server.requests.filter(({ path }) => path.startsWith('/detail/')).map(({ path }) => path), paths.slice(0, 7));
    const diagnostic = await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8');
    assert.equal(diagnostic.match(/50 MB OpenFreeMap download limit/g)?.length, 1);
    server.setOnline(false);
    const loaded = await mapRequest(core, '/map/tiles/vector/5/16/15.pbf');
    assert.deepEqual(loaded.body, gzipSync(body));
    const fallback = await mapRequest(core, '/map/tiles/vector/6/32/31.pbf');
    assert.notDeepEqual(fallback.body, loaded.body);
  });
}

test('a fresh Core extracts the world layer once and can serve the same copy offline', async t => {
  const high = Buffer.alloc(96 * 1024);
  const v0 = gzipSync('vector root');
  const v1 = gzipSync('vector detail');
  const t0 = Buffer.from('terrain root');
  const t1 = Buffer.from('terrain detail');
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
  assert.deepEqual((await mapRequest(core, '/map/tiles/vector/0/0/0.pbf')).body, v0);
  assert.deepEqual((await mapRequest(core, '/map/tiles/vector/1/0/1.pbf')).body, v1);
  assert.deepEqual((await mapRequest(core, '/map/tiles/terrain/1/0/0.webp')).body, t1);
  assert.equal((await mapRequest(core, '/map/tiles/terrain/1/1/0.webp')).status, 404);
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
  assert.equal(server.requests.length, count);
  await server.close();
  const offline = await createTestDirectory('atlas-offline-');
  await cp(join(core.dataDir, 'map'), join(offline, 'map'), { recursive: true });
  const copied = await startTestCore(t, offline, [], undefined, { mapDataSources: server.sources });
  assert.deepEqual((await mapRequest(copied, '/map/style.json')).body, style.body);
  assert.deepEqual((await mapRequest(copied, '/map/tiles/terrain/0/0/0.webp')).body, t0);
});

test('Core fetches requested detail once and serves it offline in a new Run', async t => {
  const detail = Buffer.from('detail');
  const v0 = gzipSync('world');
  const server = await upstream(t, archive([v0, v0, v0], { vector: true }), archive([v0, v0, v0]));
  server.assets.set('/detail/7/34/65.pbf', detail);
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const path = '/map/tiles/vector/7/34/65.pbf';
  assert.equal((await mapRequest(core, path, {}, '')).status, 401);
  assert.equal((await mapRequest(core, '/map/tiles/vector/7/128/65.pbf')).status, 404);
  assert.deepEqual(server.requests.filter(({ path }) => path === '/planet' || path.startsWith('/detail/')), []);

  const [first, concurrent] = await Promise.all([mapRequest(core, path), mapRequest(core, path)]);
  assert.equal(first.status, 200);
  assert.equal(first.headers['content-encoding'], 'gzip');
  assert.deepEqual(first.body, gzipSync(detail));
  assert.deepEqual(concurrent.body, first.body);
  assert.equal(server.requests.filter(({ path }) => path === '/detail/7/34/65.pbf').length, 1);
  await server.close();
  assert.deepEqual((await mapRequest(core, path)).body, first.body);
  await core.close();

  const restarted = await startTestCore(t, core.dataDir, [], undefined, { mapDataSources: server.sources });
  assert.notEqual(restarted.eventLog, core.eventLog);
  const cached = await mapRequest(restarted, path);
  assert.equal(cached.status, 200);
  assert.deepEqual(cached.body, first.body);
});

test('Core keeps frequently used tiles when the cache fills and retains the world layer', async t => {
  const world = Buffer.alloc(16, 7);
  const detail = Buffer.alloc(16, 8);
  const server = await upstream(t, archive([world, world, world], { vector: true }), archive([world, world, world]));
  const dataDir = await createTestDirectory('atlas-cache-limit-');
  await mkdir(join(dataDir, 'map', 'world', 'tiles', 'terrain', '0', '0'), { recursive: true });
  await writeFile(join(dataDir, 'map', 'world', 'tiles', 'terrain', '0', '0', '0.webp'), world);
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 32 }));
  for (const x of [10, 11, 12]) server.assets.set(`/terrain/7/${x}/20.webp`, detail);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const tile = (x: number) => mapRequest(core, `/map/tiles/terrain/7/${x}/20.webp`);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(10)).status, 200);
  assert.equal((await tile(11)).status, 200);
  assert.equal((await tile(12)).status, 200);
  server.setOnline(false);
  assert.deepEqual((await tile(10)).body, detail);
  assert.deepEqual((await tile(12)).body, detail);
  assert.equal((await tile(11)).status, 404);
  assert.deepEqual((await mapRequest(core, '/map/tiles/terrain/0/0/0.webp')).body, world);
});

test('Core keeps a stale tile when refresh fails and replaces it after a successful refresh', async t => {
  const oldTile = Buffer.from('old terrain');
  const newTile = Buffer.from('new terrain');
  const server = await upstream(t, archive([oldTile, oldTile, oldTile], { vector: true }), archive([oldTile, oldTile, oldTile]));
  const sourcePath = '/terrain/7/64/64.webp';
  server.assets.set(sourcePath, oldTile);
  const core = await startTestCore(t, undefined, [], undefined, { mapDataSources: server.sources });
  const tile = () => mapRequest(core, '/map/tiles/terrain/7/64/64.webp');
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  assert.deepEqual((await tile()).body, oldTile);

  server.assets.set(sourcePath, newTile);
  clock.mock.mockImplementation(() => now + 30 * 24 * 60 * 60 * 1000);
  assert.deepEqual((await tile()).body, oldTile);
  assert.equal(server.requests.filter(({ path }) => path === sourcePath).length, 1);

  clock.mock.mockImplementation(() => now + 31 * 24 * 60 * 60 * 1000);
  server.setOnline(false);
  const stale = await tile();
  assert.equal(stale.status, 200);
  assert.deepEqual(stale.body, oldTile);
  assert.equal(server.requests.filter(({ path }) => path === sourcePath).length, 2);
  server.setOnline(true);
  assert.deepEqual((await tile()).body, newTile);
  server.setOnline(false);
  assert.deepEqual((await tile()).body, newTile);
});

test('Core refreshes stale prepared tiles and keeps them available offline', async t => {
  const server = await upstream(t, Buffer.alloc(0), Buffer.alloc(0));
  const dataDir = await createTestDirectory('atlas-area-refresh-');
  setupAdmin(dataDir, 'area-admin', areaPassword);
  await writeFile(join(dataDir, 'settings.json'), JSON.stringify({ mapCacheBytes: 1 }));
  const sourcePath = '/terrain/0/0/0.webp';
  const oldTile = Buffer.from('old prepared terrain');
  const newTile = Buffer.from('new prepared terrain');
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
  assert.deepEqual((await tile()).body, oldTile);
  server.assets.set(sourcePath, newTile);
  server.setOnline(true);
  assert.deepEqual((await tile()).body, newTile);
  server.setOnline(false);
  assert.deepEqual((await tile()).body, newTile);
});

test('Heights read cached terrain offline at the resolution Core holds', async t => {
  const dataDir = await createTestDirectory('atlas-cache-heights-');
  const geoid = join(dataDir, 'map', 'world', 'geoid');
  await mkdir(geoid, { recursive: true });
  await writeFile(join(geoid, 'egm2008.tif'), await readFile(new URL('./fixtures/test-geoid.tif', import.meta.url)));
  const terrain = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 131, g: 232, b: 0 } } })
    .webp({ lossless: true }).toBuffer();
  const server = await upstream(t, terrain, terrain);
  server.assets.set('/terrain/7/64/63.webp', terrain);
  const core = await startTestCore(t, dataDir, [], undefined, { mapDataSources: server.sources });
  const point = { latitude: 1 / 48, longitude: 1 / 48 };
  const heights = () => core.client().send('/map/heights', { points: [point] });
  assert.deepEqual(await heights(), { status: 200, body: { heights: [] } });
  assert.deepEqual(server.requests, []);

  assert.deepEqual((await mapRequest(core, '/map/tiles/terrain/7/64/63.webp')).body, terrain);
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
