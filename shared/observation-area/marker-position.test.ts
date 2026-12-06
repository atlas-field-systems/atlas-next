import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ObservationMeasurement } from '@atlas/protocol';
import { observationMarkerPosition } from './marker-position.ts';

const horizontalError = { type: 'circle', radius: 5 } as const;
const observer = { longitude: 179.995, latitude: 0, altitude: { value: 450, error: 1 }, horizontalError };
const azimuth = { value: 90, error: 7 };
const range = { value: 1000, error: 25 };
const bearingRange = { type: 'bearing-range', observer, azimuth, range } satisfies ObservationMeasurement;

test('a Point marker uses the reported position', () => {
  const point = { longitude: -73, latitude: 42 };
  assert.deepEqual(observationMarkerPosition({ type: 'point', ...point, horizontalError }), point);
});

test('Bearing and Range only markers use the observer position', () => {
  const measurements: ObservationMeasurement[] = [
    { type: 'bearing', observer, azimuth, elevation: { value: -30, error: 4 } },
    { type: 'range', observer, range },
  ];
  for (const measurement of measurements) {
    assert.deepEqual(observationMarkerPosition(measurement), { longitude: 179.995, latitude: 0 });
  }
});

test('a Bearing + range marker follows the reported azimuth and distance across the antimeridian', () => {
  const { longitude, latitude } = observationMarkerPosition(bearingRange);
  assert.ok(Math.abs(longitude - (-179.996006796)) < 1e-9);
  assert.ok(Math.abs(latitude) < 1e-9);
});

test('a Bearing + range marker uses the horizontal distance when elevation is reported', () => {
  const { longitude, latitude } = observationMarkerPosition({
    ...bearingRange, elevation: { value: -60, error: 4 },
  });
  assert.ok(Math.abs(longitude - 179.999496602) < 1e-9);
  assert.ok(Math.abs(latitude) < 1e-9);
});

test('a Bearing + range marker stays at the observer with full-circle azimuth error', () => {
  for (const error of [180, 200]) {
    assert.deepEqual(observationMarkerPosition({ ...bearingRange, azimuth: { ...azimuth, error } }),
      { longitude: 179.995, latitude: 0 });
  }
});

test('a Bearing + range marker stays at a pole observer', () => {
  for (const latitude of [-90, 90]) {
    assert.deepEqual(observationMarkerPosition({ ...bearingRange, observer: { ...observer, latitude } }),
      { longitude: 179.995, latitude });
  }
});

function areaMarker(coordinates: readonly [number, number][]) {
  const corners = coordinates.map(([longitude, latitude]) => ({ longitude, latitude }));
  return observationMarkerPosition({ type: 'area', corners });
}

test('a concave Area keeps its marker out of the cutout', () => {
  const { longitude, latitude } = areaMarker([[0, 0], [6, 0], [6, 6], [4, 6], [4, 2], [2, 2], [2, 6], [0, 6]]);
  assert.ok(longitude > 0 && longitude < 6 && latitude > 0 && latitude < 6);
  assert.ok(latitude < 2 || longitude < 2 || longitude > 4);
});

test('a concave Area places its marker strictly inside when its centroid is on a corner', () => {
  const { longitude, latitude } = areaMarker([[-1, 0], [2, 2], [-2, 0], [-2, -2]]);
  const west = latitude > 0 ? 2 * latitude - 2 : -2;
  const east = latitude > 0 ? 1.5 * latitude - 1 : latitude / 2 - 1;
  assert.ok(longitude > west && longitude < east, `expected (${longitude}, ${latitude}) inside the Area`);
});

test('a self-crossing Area with nearly cancelling lobes still has a bounded marker', () => {
  const { longitude, latitude } = areaMarker([[-73, 42], [-72.99, 42.01], [-73, 42.01], [-72.9899999, 42]]);
  assert.ok(longitude >= -73 && longitude <= -72.9899999);
  assert.ok(latitude > 42 && latitude < 42.01);
});

test('a symmetric self-crossing Area places its marker inside one lobe', () => {
  const { longitude, latitude } = areaMarker([[0, 0], [4, 4], [0, 4], [4, 0]]);
  assert.ok(latitude > 0 && latitude < 4);
  assert.ok(Math.abs(longitude - 2) < Math.abs(latitude - 2));
});

test('a self-crossing Area places its marker strictly inside a lobe when its centroid is at the crossing', () => {
  const { longitude, latitude } = areaMarker([[0, 0], [3, 5], [2, 5], [1, 0]]);
  const firstEdge = 3 * latitude / 5;
  const secondEdge = 1 + latitude / 5;
  assert.ok(latitude > 0 && latitude < 5);
  assert.ok(longitude > Math.min(firstEdge, secondEdge) && longitude < Math.max(firstEdge, secondEdge),
    `expected (${longitude}, ${latitude}) strictly inside a lobe`);
});

test('an antimeridian Area keeps its marker inside the reported corners', () => {
  const corners: [number, number][] = [[179.9, 10], [-179.7, 10], [-179.7, 11], [179.9, 11]];
  for (const ring of [corners, corners.slice(1).concat([corners[0]])]) {
    const { longitude, latitude } = areaMarker(ring);
    assert.ok(Math.abs(longitude + 179.9) < 1e-9);
    assert.ok(Math.abs(latitude - 10.5) < 1e-9);
  }
});
