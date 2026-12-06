import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { createServer } from 'vite';
import { geographicDistance } from '@ridgeline/map';
import { pointObservation } from '../../core/server/testing/point-observation.ts';

const ring = [[10, 30], [11, 30], [11, 31], [10, 30]];
const polygon = { type: 'Polygon', coordinates: [ring] };
const multiPolygon = { type: 'MultiPolygon', coordinates: [[ring], [ring.map(([x, y]) => [x + 2, y])]] };
const row = { observationId: 'observation-1', assetId: 'sensor', payload: pointObservation };
let vite, observationHistoryRows, groundAreaFeature, bearingGuide, observationFeature;
before(async () => {
  vite = await createServer({ configFile: false, server: { middlewareMode: true, ws: false } });
  ({ observationHistoryRows } = await vite.ssrLoadModule('/interface/src/Observations.tsx'));
  ({ groundAreaFeature, bearingGuide } = await vite.ssrLoadModule('/interface/src/ObservationShapes.tsx'));
  ({ observationFeature } = await vite.ssrLoadModule('/interface/src/observation-markers.ts'));
});
after(() => vite?.close());

test('Observation history accepts either ground-area shape and an omitted area', () => {
  const rows = [row, { ...row, area: polygon }, { ...row, area: multiPolygon }];
  assert.deepEqual(observationHistoryRows(rows), rows);
});

test('Observation history rejects invalid ground areas', () => {
  const openRing = [[10, 30], [11, 30], [11, 31], [10, 31]];
  for (const area of [null, { type: 'LineString', coordinates: ring }, { type: 'Polygon', coordinates: [] }, { type: 'Polygon', coordinates: [openRing] }]) {
    assert.throws(() => observationHistoryRows([{ ...row, area }]), /Invalid Observation in history/);
  }
});

test('ground-area features use the same geometry supplied by Core', () => {
  for (const area of [polygon, multiPolygon]) {
    const feature = groundAreaFeature({ ...row, area });
    assert.deepEqual(feature.geometry, area);
    assert.equal(feature.properties.observationKey, row.observationId);
  }
  assert.equal(groundAreaFeature(row), undefined);
});

test('open-ended Bearing artwork scales with zoom and retains its observer marker without an area', () => {
  const observer = { latitude: 30, longitude: 10, altitude: { value: 40, error: 1 },
    horizontalError: { type: 'circle', radius: 5 } };
  const measurement = { type: 'bearing', observer, azimuth: { value: 90, error: 0 } };
  const bearing = { ...row, payload: { ...row.payload, measurement } };
  const origin = [10, 30];
  assert.deepEqual(observationFeature(bearing, false).geometry.coordinates, origin);
  const lengthAt = zoom => {
    const line = bearingGuide({ getZoom: () => zoom }, measurement, false)
      .find(feature => feature.properties.type === 'bearing-guide');
    assert.deepEqual(line.geometry.coordinates[0], origin);
    return geographicDistance(origin, line.geometry.coordinates.at(-1));
  };
  assert.ok(Math.abs(lengthAt(12) / lengthAt(13) - 2) < 0.001);
});
