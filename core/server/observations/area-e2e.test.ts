import assert from 'node:assert/strict';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { isObservationArea } from '@atlas/protocol';
import { createTestDirectory, isRecord, startTestCore } from '../testing/harness.ts';

async function installTerrainFixtures(dataDir: string) {
  // Fixture encodes 121.5 m ellipsoid height in detail patch (zoom 6 tile 32/31)
  // and 13.75 m ellipsoid height in the world tile around (0, 0).
  for (const [path, fixture] of [
    ['tiles/terrain/0/0/0.webp', 'terrain-world.webp'],
    ['tiles/terrain/6/32/31.webp', 'terrain-detail.webp'],
    ['geoid/egm2008.tif', 'test-geoid.tif'],
  ]) {
    const destination = join(dataDir, 'map', 'world', path);
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(new URL('../map/fixtures/' + fixture, import.meta.url), destination);
  }
}

test('Core serves terrain-narrowed Observation areas beside raw payloads and omits them from the event log', async t => {
  const dataDir = await createTestDirectory('atlas-obs-area-');
  await installTerrainFixtures(dataDir);
  const core = await startTestCore(t, dataDir);
  const gateway = await core.registerGateway();
  const registration = await gateway.register({
    description: { type: 'sensor', reports: ['observation'], commands: [], settings: [] },
  });
  assert.ok(isRecord(registration.body) && typeof registration.body.assetId === 'string');
  const { assetId } = registration.body;
  const reportPath = '/assets/' + assetId + '/reports/observation';

  // 1. Point whose altitude band matches the 121.5 m detail terrain patch.
  const matchingPoint = {
    observedAt: '2026-12-01T10:00:00.000Z',
    detectedKind: 'vehicle',
    sensor: 'camera',
    threadId: 't1',
    measurement: {
      type: 'point',
      latitude: 1 / 48,
      longitude: 1 / 48,
      horizontalError: { type: 'circle', radius: 500 },
      altitude: { value: 120, error: 10 },
    },
  };
  const matchRes = await gateway.send(reportPath, matchingPoint);
  assert.equal(matchRes.status, 201);
  assert.ok(isRecord(matchRes.body) && typeof matchRes.body.observationId === 'string');
  const matchId = matchRes.body.observationId;

  const fetchedMatch = (await core.commandInterface.send('/observations/' + matchId)).body;
  assert.ok(isRecord(fetchedMatch));
  assert.deepEqual(fetchedMatch.payload, matchingPoint);
  assert.ok(isObservationArea(fetchedMatch.area));

  // 2. Point whose altitude band is completely above terrain -> area omitted.
  const highPoint = {
    ...matchingPoint,
    observedAt: '2026-12-01T10:01:00.000Z',
    threadId: 't2',
    measurement: {
      ...matchingPoint.measurement,
      altitude: { value: 500, error: 10 },
    },
  };
  const highRes = await gateway.send(reportPath, highPoint);
  assert.equal(highRes.status, 201);
  assert.ok(isRecord(highRes.body) && typeof highRes.body.observationId === 'string');
  const highId = highRes.body.observationId;

  const fetchedHigh = (await core.commandInterface.send('/observations/' + highId)).body;
  assert.ok(isRecord(fetchedHigh));
  assert.equal('area' in fetchedHigh, false);

  // 3. Area spanning both the low world tile (13.75 m at lat <= 0) and high detail patch (121.5 m at lat > 0).
  const areaObs = {
    observedAt: '2026-12-01T10:02:00.000Z',
    detectedKind: 'person',
    sensor: 'human',
    measurement: {
      type: 'area',
      corners: [
        { latitude: -0.04, longitude: 0.005 },
        { latitude: -0.04, longitude: 0.04 },
        { latitude: 0.04, longitude: 0.04 },
        { latitude: 0.04, longitude: 0.005 },
      ],
      altitudeBand: { bottom: 100, top: 140 },
    },
  };
  const areaRes = await gateway.send(reportPath, areaObs);
  assert.equal(areaRes.status, 201);
  assert.ok(isRecord(areaRes.body) && typeof areaRes.body.observationId === 'string');
  const areaId = areaRes.body.observationId;

  const fetchedArea = (await core.commandInterface.send('/observations/' + areaId)).body;
  assert.ok(isRecord(fetchedArea) && isObservationArea(fetchedArea.area));
  const rings = fetchedArea.area.type === 'Polygon' ? fetchedArea.area.coordinates : fetchedArea.area.coordinates.flat();
  const minLat = Math.min(...rings.flat().map(point => point[1]));
  assert.ok(minLat >= -0.005, `expected southern low-elevation half to be clipped, got minLat=${minLat}`);

  // History and /picture include area where present.
  const history = (await core.commandInterface.send('/observations/history?' + new URLSearchParams({ assetId, threadId: 't1' }))).body;
  assert.ok(Array.isArray(history) && history.length === 1 && isRecord(history[0]) && isObservationArea(history[0].area));

  // Raw event log never stores derived area (D305).
  const events = await core.events(event => event.observationId === areaId && event.kind === 'observation');
  const obsEvents = events.filter(event => event.kind === 'observation');
  assert.equal(obsEvents.length, 3);
  for (const event of obsEvents) {
    assert.equal('area' in event, false);
  }
});

test('Core falls back to unclipped flat-ground area when offline with no terrain installed', async t => {
  const core = await startTestCore(t);
  const plugin = (await core.client().send('/plugins/registrations', { actions: [] })).body;
  assert.ok(isRecord(plugin) && typeof plugin.pluginId === 'string');
  const { pluginId } = plugin;

  const highPoint = {
    observedAt: '2026-12-01T10:00:00.000Z',
    detectedKind: 'aircraft',
    sensor: 'radar',
    measurement: {
      type: 'point',
      latitude: 37.77,
      longitude: -122.41,
      horizontalError: { type: 'circle', radius: 300 },
      altitude: { value: 1500, error: 50 },
    },
  };
  const res = await core.client(undefined, { pluginId }).send('/plugins/observations', highPoint);
  assert.equal(res.status, 201);
  assert.ok(isRecord(res.body) && typeof res.body.observationId === 'string');

  const stored = (await core.commandInterface.send('/observations/' + res.body.observationId)).body;
  assert.ok(isRecord(stored) && isObservationArea(stored.area));
  assert.equal(stored.area.type, 'Polygon');
});
