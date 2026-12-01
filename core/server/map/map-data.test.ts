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
import { create } from 'tar';
import { createTestDirectory, isRecord, parseJson, startTestCore } from '../testing/harness.ts';

const retinaSprite = 'ofm@2x';

function mapRequest(core: Awaited<ReturnType<typeof startTestCore>>, path: string, headers: Record<string, string> = {}, key = core.apiKey) {
  return new Promise<{ status: number | undefined; headers: IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
    const req = request(new URL(path, core.url), { agent: false, ca: core.cert, headers: {
      ...(key && { authorization: 'Bearer ' + key }), 'atlas-protocol-version': protocolVersion, ...headers
    } }, res => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk)).on('error', reject).on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on('error', reject).end();
  });
}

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
  assert.equal((await mapRequest(core, '/map/tiles/vector/7/0/0.pbf')).status, 404);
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
  const directory = Buffer.from([3, 0, 1, 0xd4, 0x2a, 1, 2, 1,
    tiles[0].length, tiles[1].length, tiles[2].length, 1, 0, 0]);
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

async function upstream(t: TestContext, vector: Buffer, terrain: Buffer) {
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

  const requests: { path: string; range: string | undefined; agent: string | undefined }[] = [];
  const server = createServer((req, res) => {
    const path = req.url ?? '';
    const range = req.headers.range;
    requests.push({ path, range, agent: req.headers['user-agent'] });
    const body = assets.get(path);
    if (!body) return res.writeHead(404).end();
    const requestRange = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
    if (!requestRange) return res.end(body);
    const start = Number(requestRange[1]);
    const end = Math.min(body.length - 1, Number(requestRange[2]));
    return res.writeHead(206, { 'content-range': `bytes ${start}-${end}/${body.length}`, etag: '"fixture"' })
      .end(body.subarray(start, end + 1));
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
  return { requests, close, sources: {
    vectorIndex: base + '/archives/files.txt', terrainArchive: base + '/terrain.pmtiles',
    style: base + '/style', fonts: base + '/fonts.tar.gz', sprites: base + '/sprites.tar.gz', geoid: base + '/egm2008.tif'
  } };
}

test('a fresh Core extracts the world layer once and can serve the same copy offline', async t => {
  const high = Buffer.from('excluded');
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
      openmaptiles: { type: 'vector', tiles: ['/map/tiles/vector/{z}/{x}/{y}.pbf'], maxzoom: 6 },
      terrain: { type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 6, encoding: 'terrarium', tileSize: 512 }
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

  for (const [path, size] of [
    ['/archives/areas/planet/20260101_080001_pt/tiles.pmtiles', v0.length + v1.length],
    ['/terrain.pmtiles', t0.length + t1.length]
  ] as const) {
    const reads = server.requests.filter(request => request.path === path);
    assert.deepEqual(reads.map(request => request.range), ['bytes=0-16383', `bytes=16384-${16384 + size - 1}`]);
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
