import assert from 'node:assert/strict';
import test from 'node:test';
import { isObservationArea, type ObservationMeasurement } from '@atlas/protocol';
import { createTestDirectory, startTestCore } from '../testing/harness.ts';
import { installTerrainFixtures } from './testing.ts';
import { isRecord } from '../../../shared/record.ts';

const observer = {
  latitude: 1 / 48, longitude: 1 / 48,
  altitude: { value: 721.5, error: 10 },
  horizontalError: { type: 'circle', radius: 15 },
} satisfies Extract<ObservationMeasurement, { type: 'range' }>['observer'];
const range = { type: 'range', observer, range: { value: 1000, error: 30 } } satisfies ObservationMeasurement;
const downward = {
  ...range, type: 'bearing-range', azimuth: { value: 90, error: 10 }, elevation: { value: -37, error: 2 },
} satisfies ObservationMeasurement;
const upward = { ...downward, elevation: { value: 37, error: 2 } } satisfies ObservationMeasurement;

for (const terrain of [true, false]) {
  test(`Core serves range areas beside raw Observations with ${terrain ? 'terrain fixtures' : 'offline fallback'}`, async t => {
    const dataDir = await createTestDirectory('atlas-range-area-');
    if (terrain) await installTerrainFixtures(dataDir);
    const core = await startTestCore(t, dataDir);
    const gateway = await core.registerGateway();
    const registration = await gateway.register({
      description: { type: 'sensor', reports: ['observation'], commands: [], settings: [] }, availableCommands: [],
    });
    assert.ok(isRecord(registration.body) && typeof registration.body.assetId === 'string');
    const { assetId } = registration.body;
    const records = [];
    const served = [];
    for (const measurement of [range, downward, upward]) {
      const payload = { observedAt: '2026-12-01T10:00:00.000Z', detectedKind: 'vehicle', sensor: 'radar', measurement };
      const response = await gateway.send('/assets/' + assetId + '/reports/observation', payload);
      assert.equal(response.status, 201);
      assert.ok(isRecord(response.body) && typeof response.body.observationId === 'string');
      const { observationId } = response.body;
      const record = { assetId, observationId, payload };
      records.push(record);

      const fetched = (await core.commandInterface.send('/observations/' + observationId)).body;
      assert.ok(isRecord(fetched));
      if (terrain && measurement === upward) {
        assert.deepEqual(fetched, record);
      } else {
        assert.ok(isObservationArea(fetched.area) && fetched.area.type === 'Polygon');
        assert.deepEqual(fetched, { ...record, area: fetched.area });
        if (measurement === range) {
          assert.equal(fetched.area.coordinates.length, 2);
          const [outer, hole] = fetched.area.coordinates;
          const easternEdge = Math.max(...outer.map(([lon]) => lon));
          if (terrain) assert.ok(easternEdge > 0.028);
          else {
            // Offline ground lies between the zero plane (hole) and the observer (outer).
            assert.ok(easternEdge > 0.03);
            assert.ok(Math.max(...hole.map(([lon]) => lon)) < 0.027);
          }
        }
      }
      served.push(fetched);
    }

    const picture = (await core.commandInterface.send('/picture')).body;
    assert.ok(isRecord(picture));
    assert.deepEqual(picture.observations, served);

    const latest = records.at(-1);
    assert.ok(latest);
    const events = await core.events(event => event.observationId === latest.observationId);
    const logged = events.filter(event => event.kind === 'observation');
    assert.deepEqual(logged.map(({ cursor: _cursor, ...event }) => event),
      records.map(record => ({ type: 'report', kind: 'observation', ...record })));
  });
}
