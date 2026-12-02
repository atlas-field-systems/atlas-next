import assert from 'node:assert/strict';
import test from 'node:test';
import { validate, type ObservationMeasurement } from '@atlas/protocol';
import { computeObservationArea, type HeightLookup } from './area.ts';

const observer = {
  latitude: 0,
  longitude: 0,
  altitude: { value: 600, error: 0 },
  horizontalError: { type: 'circle', radius: 0 },
} satisfies Extract<ObservationMeasurement, { type: 'range' }>['observer'];
const range = { type: 'range', observer, range: { value: 1000, error: 30 } } satisfies ObservationMeasurement;
const bearingRange = { ...range, type: 'bearing-range', azimuth: { value: 90, error: 10 } } satisfies ObservationMeasurement;
const flat = (height: number): HeightLookup => async points => points.map(() => ({ height }));
const slope: HeightLookup = async points => points.map(({ longitude }) => ({ height: longitude * 45_000 }));
const offline: HeightLookup = async points => points.map(() => undefined);

async function polygon(measurement: ObservationMeasurement, heights: HeightLookup) {
  const area = await computeObservationArea(measurement, heights);
  assert.equal(area?.type, 'Polygon');
  assert.deepEqual(validate('observationArea', area), []);
  return area.coordinates;
}

function bounds(ring: Awaited<ReturnType<typeof polygon>>[number]) {
  const metresPerDegree = 111_195;
  return {
    west: Math.min(...ring.map(([lon]) => lon)) * metresPerDegree,
    east: Math.max(...ring.map(([lon]) => lon)) * metresPerDegree,
    north: Math.max(...ring.map(([, lat]) => lat)) * metresPerDegree,
  };
}

test('range forms an annulus at the projected slant distance and widens for range and observer errors', async () => {
  const [outer, hole] = await polygon(range, flat(0));
  assert.ok(hole);
  assert.ok(bounds(outer).east > 830 && bounds(outer).east < 890);
  assert.ok(bounds(hole).east > 690 && bounds(hole).east < 770);
  const [wider, smallerHole] = await polygon({
    ...range, range: { value: 1000, error: 75 },
    observer: { ...observer, altitude: { value: 600, error: 50 }, horizontalError: { type: 'circle', radius: 60 } },
  }, flat(0));
  assert.ok(bounds(wider).east > bounds(outer).east + 100);
  assert.ok(bounds(smallerHole).east < bounds(hole).east - 100);
  const [ellipse] = await polygon({
    ...range, observer: { ...observer, horizontalError: { type: 'ellipse', semiMajor: 200, semiMinor: 10, orientation: 90 } },
  }, flat(0));
  assert.ok(bounds(ellipse).east > bounds(ellipse).north + 130);
});

test('terrain slope shifts the range annulus and the bearing-range sector without elevation', async () => {
  const [outer] = await polygon(range, slope);
  assert.ok(bounds(outer).east > 970);
  assert.ok(bounds(outer).west > -700);
  const [sector] = await polygon(bearingRange, slope);
  assert.ok(bounds(sector).west > 850);
  assert.ok(bounds(sector).east > 970);
  assert.ok(bounds(sector).north < 240);
});

test('bearing-range checks elevation against terrain with observer altitude and elevation errors', async () => {
  const measurement = { ...bearingRange, elevation: { value: -12, error: 1 } };
  assert.equal(await computeObservationArea(measurement, flat(0)), undefined);
  const [intersection] = await polygon(measurement, slope);
  assert.ok(bounds(intersection).west > 900);
  const [expanded] = await polygon({
    ...measurement, elevation: { value: -12, error: 15 },
    azimuth: { value: 90, error: 25 },
    range: { value: 1000, error: 100 },
    observer: { ...observer, altitude: { value: 600, error: 150 }, horizontalError: { type: 'circle', radius: 40 } },
  }, flat(0));
  assert.ok(bounds(expanded).north > bounds(intersection).north + 150);
});

test('offline heights and failed lookups fall back to polygons without terrain clipping', async () => {
  // Offline ground may lie anywhere from the zero plane up to the observer.
  const [offlineOuter, offlineHole] = await polygon(range, offline);
  const [, zeroPlaneHole] = await polygon(range, flat(0));
  assert.deepEqual(offlineHole, zeroPlaneHole);
  assert.ok(bounds(offlineOuter).east > 1000 && bounds(offlineOuter).east < 1060);
  // A short range from a high observer still has an offline area.
  assert.equal((await computeObservationArea({ ...range, range: { value: 100, error: 5 } }, offline))?.type, 'Polygon');
  // Below the zero plane, ground 30 m under the observer puts a 50 m range 40 m away.
  const [, lowHole] = await polygon({
    ...range, observer: { ...observer, altitude: { value: -100, error: 0 } }, range: { value: 50, error: 2 },
  }, offline);
  assert.ok(!lowHole || bounds(lowHole).west > -40);
  const upward = { ...bearingRange, elevation: { value: 20, error: 3 } };
  assert.equal(await computeObservationArea(upward, flat(0)), undefined);
  const [sector] = await polygon(upward, async () => { throw new Error('offline'); });
  assert.ok(bounds(sector).west > 840 && bounds(sector).east > 960);
});

test('a narrow reading can intersect the slope between terrain samples', async () => {
  const area = await computeObservationArea({
    ...bearingRange, range: { value: 1000, error: 0 }, elevation: { value: -12, error: 0 },
  }, slope);
  assert.equal(area?.type, 'MultiPolygon');
  assert.deepEqual(validate('observationArea', area), []);
  assert.equal(area.coordinates.length, 2);
  for (const [outer] of area.coordinates) {
    assert.ok(bounds(outer).west > 950 && bounds(outer).east < 1000);
  }
});

test('bearing-range widens independently for azimuth and observer altitude error', async () => {
  const [base] = await polygon(bearingRange, flat(0));
  const [wideAzimuth] = await polygon({ ...bearingRange, azimuth: { value: 90, error: 25 } }, flat(0));
  const [wideAltitude] = await polygon({
    ...bearingRange, observer: { ...observer, altitude: { value: 600, error: 100 } },
  }, flat(0));
  assert.ok(bounds(wideAzimuth).north > bounds(base).north + 180);
  assert.ok(bounds(wideAltitude).east > bounds(base).east + 40);
  assert.ok(bounds(wideAltitude).west < bounds(base).west - 70);
});
