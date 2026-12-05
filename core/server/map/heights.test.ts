import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createTestDirectory, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('Core returns the finest terrain it holds in WGS84 ellipsoid metres while offline', async t => {
  const dataDir = await createTestDirectory('atlas-heights-');
  for (const [path, fixture] of [
    ['tiles/terrain/0/0/0.webp', 'terrain-world.webp'],
    ['tiles/terrain/6/32/31.webp', 'terrain-detail.webp'],
    ['geoid/egm2008.tif', 'test-geoid.tif']
  ]) {
    const destination = join(dataDir, 'map', 'world', path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(new URL('./fixtures/' + fixture, import.meta.url), destination);
  }
  const core = await startTestCore(t, dataDir);
  const detail = { latitude: 1 / 48, longitude: 1 / 48 };
  const world = { latitude: 0, longitude: 0 };
  const antimeridian = { latitude: 1 / 48, longitude: 180 - 1 / 48 };
  const { status, body } = await core.client().send('/map/heights', { points: [detail, world, antimeridian] });

  assert.equal(status, 200);
  assert.ok(isRecord(body) && Array.isArray(body.heights));
  const heights: unknown[] = body.heights;
  // The fixture encodes 89.5 m in the detail patch and -12.25 m in the world tile.
  // The grid gives undulations of 32 m, 26 m and -32 m at these points.
  assert.deepEqual(heights.map(sample => {
    assert.ok(isRecord(sample) && typeof sample.resolution === 'number');
    return { ...sample, resolution: Math.round(sample.resolution) };
  }), [
    { ...detail, height: 121.5, source: 'Mapterhorn', resolution: 1223 },
    { ...world, height: 13.75, source: 'Mapterhorn', resolution: 78272 },
    { ...antimeridian, height: -44.25, source: 'Mapterhorn', resolution: 78272 }
  ]);
  t.diagnostic(JSON.stringify(body));
});

test('Core authenticates and validates height requests when no terrain is installed', async t => {
  const core = await startTestCore(t);
  const path = '/map/heights';
  const point = { latitude: 45, longitude: 6 };
  assert.equal((await core.client(null).send(path, { points: [point] })).status, 401);
  assert.equal((await core.client().send(path, { points: [{ ...point, latitude: 91 }] })).status, 400);
  assert.equal((await core.client().send(path, { points: Array(1001).fill(point) })).status, 400);
  assert.deepEqual(await core.client().send(path, { points: [point] }), { status: 200, body: { heights: [] } });
});
