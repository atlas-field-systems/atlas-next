import assert from 'node:assert/strict';
import test from 'node:test';
import { validate, type ObservationMeasurement } from '@atlas/protocol';
import { computeObservationArea, type HeightLookup } from './area.ts';

const bearing: Extract<ObservationMeasurement, { type: 'bearing' }> = {
  type: 'bearing',
  observer: {
    latitude: 0, longitude: 0, altitude: { value: 100, error: 0 },
    horizontalError: { type: 'circle', radius: 0 },
  },
  azimuth: { value: 0, error: 2 },
};
const flat: HeightLookup = async points => points.map(() => ({ height: 0 }));
const offline: HeightLookup = async points => points.map(() => undefined);

async function bounds(measurement: typeof bearing, lookup: HeightLookup = flat) {
  const area = await computeObservationArea(measurement, lookup);
  assert.ok(area);
  assert.deepEqual(validate('observationArea', area), []);
  const rings = area.type === 'Polygon' ? area.coordinates : area.coordinates.flat();
  for (const ring of rings) assert.deepEqual(ring[0], ring.at(-1));
  const metres = 111_195;
  const north = rings.flat().map(point => point[1] * metres);
  const east = rings.flat().map(point => point[0] * metres);
  return { min: Math.min(...north), max: Math.max(...north), width: Math.max(...east) - Math.min(...east) };
}

test('Downward bearing intersects a hillside in a strip', async () => {
  const slope: HeightLookup = async points =>
    points.map(point => ({ height: point.latitude * 11_119.5 }));
  const result = await bounds({ ...bearing, elevation: { value: -5, error: 1 } }, slope);
  assert.ok(result.min > 480 && result.min < 500);
  assert.ok(result.max > 580 && result.max < 600);
});

test('Bearing without elevation stops at the first ridge or reaches the cap', async () => {
  const ridge: HeightLookup = async points =>
    points.map(point => ({ height: point.latitude >= 0.01 && point.latitude <= 0.02 ? 200 : 0 }));
  const clipped = await bounds(bearing, ridge);
  assert.ok(clipped.max > 1000 && clipped.max < 1200);
  assert.ok(Math.abs((await bounds(bearing)).max - 50_000) < 1);
});

test('Skyward bearing omits area over flat terrain', async () => {
  const upward = { ...bearing, elevation: { value: 5, error: 1 } };
  assert.equal(await computeObservationArea(upward, flat), undefined);
  assert.equal(await computeObservationArea(upward, offline), undefined);
});

test('Azimuth and elevation error and observer altitude error widen the ground area', async () => {
  const downward = { ...bearing, elevation: { value: -5, error: 0.5 } };
  const original = await bounds(downward);
  const widerAzimuth = await bounds({ ...downward, azimuth: { value: 0, error: 5 } });
  assert.ok(widerAzimuth.width > original.width * 2);
  const widerElevation = await bounds({ ...downward, elevation: { value: -5, error: 1 } });
  assert.ok(widerElevation.min < original.min && widerElevation.max > original.max);
  const widerAltitude = await bounds({
    ...downward, observer: { ...bearing.observer, altitude: { value: 100, error: 20 } },
  });
  assert.ok(widerAltitude.min < original.min && widerAltitude.max > original.max);
});

test('Observer circle and oriented ellipse widen the ground area', async () => {
  const downward = { ...bearing, elevation: { value: -5, error: 0.5 } };
  const original = await bounds(downward);
  const circle = await bounds({
    ...downward, observer: { ...bearing.observer, horizontalError: { type: 'circle', radius: 50 } },
  });
  const ellipse = await bounds({
    ...downward, observer: {
      ...bearing.observer, horizontalError: { type: 'ellipse', semiMajor: 100, semiMinor: 10, orientation: 90 },
    },
  });
  assert.ok(circle.min < original.min - 45 && circle.max > original.max + 45);
  assert.ok(circle.width > original.width + 90);
  assert.ok(ellipse.width > circle.width + 90);
  assert.ok(ellipse.min > circle.min + 30 && ellipse.max < circle.max - 30);
});

test('Missing and failed terrain lookups fall back to a capped flat-ground Polygon', async () => {
  const area = await computeObservationArea(bearing, offline);
  assert.equal(area?.type, 'Polygon');
  assert.ok(Math.abs((await bounds(bearing, offline)).max - 50_000) < 1);
  assert.deepEqual(await computeObservationArea(bearing, async () => { throw new Error('offline'); }), area);
});

test('A skyward bearing can hit rising terrain', async () => {
  const slope: HeightLookup = async points =>
    points.map(point => ({ height: point.latitude * 33_358.5 }));
  const result = await bounds({ ...bearing, elevation: { value: 5, error: 1 } }, slope);
  assert.ok(result.min > 430 && result.min < 440);
  assert.ok(result.max > 510 && result.max < 520);
});

test('Bearing stops at a 40 m wide ridge between 100 m marks', async () => {
  const narrowRidge: HeightLookup = async points =>
    points.map(point => {
      const northMetres = point.latitude * 111_195;
      return { height: northMetres >= 1030 && northMetres <= 1070 ? 250 : 0 };
    });
  const clipped = await bounds(bearing, narrowRidge);
  assert.ok(clipped.max < 1200, `expected stop at narrow ridge, got ${clipped.max}`);
});

test('Bearing terrain trace checks observer horizontal error positions', async () => {
  // Ridge sits 60 m east of nominal ray at 1000 m north; nominal ray misses it,
  // but observer horizontal error circle (radius 80 m) hits it with a skyward bearing.
  const offsetRidge: HeightLookup = async points =>
    points.map(point => {
      const northMetres = point.latitude * 111_195;
      const eastMetres = point.longitude * 111_195;
      const onRidge = northMetres >= 950 && northMetres <= 1050 && eastMetres >= 50 && eastMetres <= 120;
      return { height: onRidge ? 300 : 0 };
    });
  const skyward = {
    ...bearing,
    azimuth: { value: 0, error: 0.5 },
    elevation: { value: 5, error: 1 },
    observer: { ...bearing.observer, horizontalError: { type: 'circle' as const, radius: 80 } },
  };
  const area = await computeObservationArea(skyward, offsetRidge);
  assert.ok(area, 'expected ridge hit from inside observer horizontal error circle');
  assert.deepEqual(validate('observationArea', area), []);
});

test('Offline sea-level bearing without elevation falls back to 50 km without terrain clipping', async () => {
  const seaLevel = {
    ...bearing,
    observer: { ...bearing.observer, altitude: { value: 0, error: 0 } },
  };
  const result = await bounds(seaLevel, offline);
  assert.ok(Math.abs(result.max - 50_000) < 1, `expected 50 km offline fallback, got ${result.max}`);
});
