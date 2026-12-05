import assert from 'node:assert/strict';
import { copyFile, mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { get } from 'node:https';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { protocolVersion } from '@atlas/protocol';
import sharp from 'sharp';
import { createTestDirectory, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

function terrainTile(core: Awaited<ReturnType<typeof startTestCore>>, path: string) {
  return new Promise<Buffer>((resolve, reject) => {
    get(new URL(path, core.url), {
      ca: core.cert, headers: { authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion }
    }, response => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk)).on('error', reject).on('end', () => {
        if (response.statusCode !== 200 || response.headers['content-type'] !== 'image/webp')
          return reject(new Error('Expected a WebP terrain tile, got HTTP ' + response.statusCode));
        resolve(Buffer.concat(chunks));
      });
    }).on('error', reject);
  });
}

async function eventually<T>(read: () => Promise<T>, ready: (result: T) => boolean) {
  const deadline = AbortSignal.timeout(5000);
  let result = await read();
  while (!ready(result) && !deadline.aborted) {
    await setTimeout(25);
    result = await read();
  }
  return result;
}

test('Core blends downloaded terrain into tiles and height lookups as datasets arrive and leave', async t => {
  const dataDir = await createTestDirectory('atlas-terrain-datasets-');
  const terrainDir = join(dataDir, 'map', 'terrain');
  await mkdir(terrainDir, { recursive: true });
  for (const [path, fixture] of [
    ['world/tiles/terrain/0/0/0.webp', 'terrain-world.webp'],
    ['world/tiles/terrain/6/32/31.webp', 'terrain-detail.webp'],
    ['world/geoid/egm2008.tif', 'test-geoid.tif'],
    ['terrain/coarse-terrain.tif', 'coarse-terrain.tif']
  ]) {
    const destination = join(dataDir, 'map', path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(new URL('./fixtures/' + fixture, import.meta.url), destination);
  }
  await writeFile(join(dataDir, 'map', 'world', 'style.json'), JSON.stringify({
    version: 8, layers: [], sources: { terrain: {
      type: 'raster-dem', tiles: ['/map/tiles/terrain/{z}/{x}/{y}.webp'], maxzoom: 6,
      tileSize: 512, encoding: 'terrarium', attribution: 'Mapterhorn'
    } }
  }));
  const core = await startTestCore(t, dataDir);
  const points = [
    { latitude: 1 / 48, longitude: 1 / 48 },
    { latitude: 1 / 48, longitude: 0.05 },
    { latitude: 1 / 48, longitude: 2 }
  ];
  async function heights() {
    const { status, body } = await core.client().send('/map/heights', { points });
    assert.equal(status, 200);
    assert.ok(isRecord(body) && Array.isArray(body.heights));
    const samples: unknown[] = body.heights;
    assert.equal(samples.length, points.length);
    return samples.map(sample => {
      assert.ok(isRecord(sample) && typeof sample.resolution === 'number' && typeof sample.source === 'string' &&
        typeof sample.height === 'number');
      return { ...sample, height: sample.height, source: sample.source, resolution: Math.round(sample.resolution) };
    });
  }
  async function pixels(path = '/map/tiles/terrain/6/32/31.webp', row = 510) {
    const { data, info } = await sharp(await terrainTile(core, path)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.width, 512);
    assert.equal(info.height, 512);
    return [1, 4, 100].map(x => {
      const [red, green, blue, alpha] = data.subarray((512 * row + x) * 4, (512 * row + x) * 4 + 4);
      return alpha === 0 ? null : red * 256 + green + blue / 256 - 32768;
    });
  }
  async function terrainStyle() {
    const { status, body } = await core.client().send('/map/style.json');
    assert.equal(status, 200);
    assert.ok(isRecord(body) && isRecord(body.sources) && isRecord(body.sources.terrain));
    return body.sources.terrain;
  }
  async function drop(name: string) {
    const staged = join(terrainDir, name + '.part');
    await copyFile(new URL('./fixtures/' + name, import.meta.url), staged);
    await rename(staged, join(terrainDir, name));
  }

  assert.deepEqual(await pixels(), [89.5, 89.5, 89.5]);
  assert.deepEqual((await heights())[0], { ...points[0], height: 121.5, source: 'Mapterhorn', resolution: 1223 });
  await drop('regional-terrain.tif');
  await drop('state-terrain.tif');
  const active = await eventually(heights, result => result[0].source === 'state-terrain');
  assert.deepEqual(active[0], { ...points[0], height: 332.25, source: 'state-terrain', resolution: 100 });
  assert.deepEqual(active.map(sample => sample.source), ['state-terrain', 'regional-terrain', 'Mapterhorn']);
  assert.deepEqual(await pixels(), [300.25, 200, 89.5]);
  assert.deepEqual(await pixels('/map/tiles/terrain/7/64/63.webp', 509), [300.25, 300.25, 300.25]);
  assert.match(String((await terrainStyle()).attribution), /Mapterhorn.*State Survey &lt;2026&gt;/);

  await rm(join(terrainDir, 'state-terrain.tif'));
  const regional = await eventually(heights, result => result[0].source === 'regional-terrain');
  assert.deepEqual(regional[0], { ...points[0], height: 232, source: 'regional-terrain', resolution: 500 });
  assert.deepEqual(await pixels(), [200, 200, 89.5]);
  assert.deepEqual(await pixels('/map/tiles/terrain/7/64/63.webp', 509), [200, 200, 89.5]);
  const style = await eventually(terrainStyle, source => source.attribution === 'Mapterhorn');
  assert.equal(style.attribution, 'Mapterhorn');

  await rm(join(terrainDir, 'regional-terrain.tif'));
  const fallback = await eventually(heights, result => result[0].source === 'Mapterhorn');
  assert.equal(fallback[0].height, 121.5);
  assert.deepEqual(await pixels(), [89.5, 89.5, 89.5]);
  t.diagnostic(JSON.stringify({ active, regional, fallback }));
});
