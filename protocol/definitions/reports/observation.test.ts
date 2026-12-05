import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '../../index.ts';

const observedAt = '2026-11-29T12:34:56.789Z';
const shared = { observedAt, detectedKind: 'unknown', sensor: 'other' };
const location = { latitude: 18, longitude: 73 };
const circle = { type: 'circle', radius: 4 };
const ellipse = { type: 'ellipse', semiMajor: 5, semiMinor: 2, orientation: 90 };
const point = { type: 'point', ...location, horizontalError: circle };
const observer = {
  ...location, horizontalError: circle,
  altitude: { value: 120, error: 4 },
};
const azimuth = { value: 12, error: 2 };
const elevation = { value: -8, error: 1 };
const range = { value: 15, error: 2 };
const bearing = { type: 'bearing', azimuth };
const bearingRange = { type: 'bearing-range', azimuth, range };
const rangeOnly = { type: 'range', range };
const corners = [location, { latitude: 19, longitude: 73 }, { latitude: 18, longitude: 74 }];
const area = { type: 'area', corners };

function errors(measurement: unknown) {
  return validate('observation', { ...shared, measurement });
}

test('accepts all five Observation measurements and their optional fields', () => {
  for (const measurement of [
    point, { ...point, horizontalError: ellipse, altitude: { value: -3, error: 1 } },
    { ...bearing, observer }, { ...bearing, observer, elevation },
    { ...bearingRange, observer }, { ...bearingRange, observer, elevation },
    { ...rangeOnly, observer }, area, { ...area, altitudeBand: { bottom: 50, top: 100 } },
  ]) {
    assert.deepEqual(errors(measurement), []);
  }

  assert.deepEqual(validate('observation', {
    ...shared, measurement: point, confidence: 0, description: 'First sighting',
    objectId: 'O1', threadId: 'A7.12',
  }), []);
  assert.ok(validate('observation', { ...shared, measurement: point, description: 'smoke\u0004' }).length);
});

test('requires observed time, a known detected kind and a known sensor', () => {
  const record = { ...shared, measurement: point };
  for (const invalid of [
    { detectedKind: shared.detectedKind, sensor: shared.sensor, measurement: point },
    { observedAt, sensor: shared.sensor, measurement: point },
    { observedAt, detectedKind: shared.detectedKind, measurement: point }, shared,
    { ...record, detectedKind: 'unlisted' }, { ...record, sensor: 'unlisted' },
    { ...record, confidence: -0.1 }, { ...record, confidence: 1.1 },
    { ...record, extra: true },
  ]) {
    assert.ok(validate('observation', invalid).length, JSON.stringify(invalid));
  }
});

test('each observer-relative type requires a complete observer position with errors', () => {
  for (const measurement of [bearing, bearingRange, rangeOnly]) {
    assert.ok(errors(measurement).length, measurement.type);
    assert.deepEqual(errors({ ...measurement, observer: { ...observer, horizontalError: ellipse } }), []);
    for (const key of ['latitude', 'longitude', 'horizontalError', 'altitude'] as const) {
      const incomplete = { ...observer };
      Reflect.deleteProperty(incomplete, key);
      assert.ok(errors({ ...measurement, observer: incomplete }).length, key);
    }
    for (const invalid of [
      { ...observer, altitude: { value: 120 } },
      { ...observer, latitude: { value: 18, error: 0.001 } },
    ]) assert.ok(errors({ ...measurement, observer: invalid }).length);
  }
});

test('refuses incomplete errors, malformed Areas and fields from other measurements', () => {
  for (const measurement of [
    { type: 'point', ...location }, { ...point, horizontalError: { type: 'circle' } },
    { ...point, horizontalError: { type: 'ellipse', semiMajor: 5, semiMinor: 2 } },
    { ...point, altitude: { value: -3 } }, { ...point, velocity: 20 },
    { ...bearing, observer, azimuth: { value: 12 } }, { ...bearing, observer, elevation: { value: -8 } },
    { ...bearingRange, observer, azimuth: { value: 12 } },
    { ...bearingRange, observer, elevation: { value: -8 } },
    { ...bearingRange, observer, range: { value: 15 } }, { ...rangeOnly, observer, range: { value: 15 } },
    { ...bearing, observer, range }, { ...rangeOnly, observer, azimuth },
    { ...area, corners: corners.slice(0, 2) }, { ...area, corners: [location, location, location] },
    { ...area, holes: [corners] }, { ...area, altitudeBand: { top: 100 } },
  ]) {
    assert.ok(errors(measurement).length, JSON.stringify(measurement));
  }
});

test('thread IDs are the maker\'s short Asset or Plugin ID and its own counter', () => {
  const record = { ...shared, measurement: point };
  for (const threadId of ['A1.1', 'A7.12', 'P3.1', 'A999999999999999.999999999999999']) {
    assert.deepEqual(validate('observation', { ...record, threadId }), [], threadId);
  }
  for (const threadId of ['', 'series-1', 'A7', 'A7.', 'A7.0', 'A0.1', 'A07.1', 'T7.1', 'A7.12.1', 'A1000000000000000.1']) {
    assert.ok(validate('observation', { ...record, threadId }).length, threadId);
  }
  assert.ok(validate('observation', { ...record, objectId: 'T1' }).length);
});
