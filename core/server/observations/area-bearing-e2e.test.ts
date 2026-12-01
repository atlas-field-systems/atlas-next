import assert from 'node:assert/strict';
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { isObservationArea } from '@atlas/protocol';
import { createTestDirectory, isRecord, startTestCore } from '../testing/harness.ts';

for (const withTerrain of [true, false]) {
  test(`Core serves bearing ground areas ${withTerrain ? 'with terrain' : 'offline'}`, async t => {
    const dataDir = await createTestDirectory('atlas-obs-bearing-');
    if (withTerrain) {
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

    const core = await startTestCore(t, dataDir);
    const gateway = await core.registerGateway();
    const registration = await gateway.register({
      description: { type: 'sensor', reports: ['observation'], commands: [], settings: [] },
    });
    assert.ok(isRecord(registration.body) && typeof registration.body.assetId === 'string');
    const { assetId } = registration.body;
    // The bearing starts over 13.75 m terrain and points into the 121.5 m detail patch.
    const payload = {
      observedAt: '2026-12-01T10:00:00.000Z',
      detectedKind: 'vehicle',
      sensor: 'camera',
      measurement: {
        type: 'bearing',
        observer: {
          latitude: -0.005, longitude: 1 / 48,
          altitude: { value: 75, error: 2 },
          horizontalError: { type: 'circle', radius: 5 },
        },
        azimuth: { value: 0, error: 2 },
      },
    };
    const skyward = {
      ...payload,
      measurement: { ...payload.measurement, azimuth: { value: 180, error: 2 }, elevation: { value: 20, error: 1 } },
    };
    const reportPath = '/assets/' + assetId + '/reports/observation';

    const accepted = await gateway.send(reportPath, payload);
    assert.equal(accepted.status, 201);
    assert.ok(isRecord(accepted.body) && typeof accepted.body.observationId === 'string');
    const { observationId } = accepted.body;
    const acceptedSkyward = await gateway.send(reportPath, skyward);
    assert.equal(acceptedSkyward.status, 201);
    assert.ok(isRecord(acceptedSkyward.body) && typeof acceptedSkyward.body.observationId === 'string');
    const skywardId = acceptedSkyward.body.observationId;

    const fetched = await core.commandInterface.send('/observations/' + observationId);
    assert.equal(fetched.status, 200);
    assert.ok(isRecord(fetched.body) && isObservationArea(fetched.body.area));
    assert.deepEqual(fetched.body.payload, payload);
    assert.equal(fetched.body.area.type, 'Polygon');
    const maxLat = Math.max(...fetched.body.area.coordinates[0].map(point => point[1]));
    if (withTerrain) assert.ok(maxLat > -0.001 && maxLat < 0.002, `terrain edge latitude: ${maxLat}`);
    else assert.ok(maxLat > 0.44 && maxLat < 0.45, `cap latitude: ${maxLat}`);

    const fetchedSkyward = await core.commandInterface.send('/observations/' + skywardId);
    assert.equal(fetchedSkyward.status, 200);
    assert.ok(isRecord(fetchedSkyward.body));
    assert.deepEqual(fetchedSkyward.body.payload, skyward);
    assert.equal('area' in fetchedSkyward.body, false);

    const picture = await core.commandInterface.send('/picture');
    assert.equal(picture.status, 200);
    assert.ok(isRecord(picture.body));
    assert.deepEqual(picture.body.observations, [fetched.body, fetchedSkyward.body]);

    const events: unknown[] = (await readFile(core.eventLog, 'utf8')).trim().split('\n').map((line): unknown => JSON.parse(line));
    const observations = events.filter(isRecord).filter(event => event.kind === 'observation');
    assert.deepEqual(observations.map(({ cursor, ...record }) => record), [
      { type: 'report', kind: 'observation', assetId, observationId, payload },
      { type: 'report', kind: 'observation', assetId, observationId: skywardId, payload: skyward },
    ]);
  });
}
