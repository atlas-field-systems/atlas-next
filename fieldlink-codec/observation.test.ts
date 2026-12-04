import assert from 'node:assert/strict';
import test from 'node:test';
import { encode, decode, type FieldlinkRecord } from '@atlas/fieldlink-codec';
import type { ObservationMeasurement } from '@atlas/protocol';

function roundTrip(measurement: ObservationMeasurement) {
  const payload = { observedAt: '2026-11-29T22:41:09.502Z', detectedKind: 'unknown', sensor: 'camera',
    confidence: Math.fround(0.91), description: '\uFEFF🌲', objectId: 'O999999999999999', threadId: 'P999999999999999.4294967296', measurement };
  const record: FieldlinkRecord = { kind: 'observation', payload };
  const bytes = encode(record);
  assert.equal(bytes[0] >> 4, 9);
  const decoded = decode(bytes);
  assert.equal(decoded.kind, 'observation');
  assert.deepEqual({ ...decoded.payload, measurement }, payload);
  for (let length = 0; length < bytes.length; length++) assert.throws(() => decode(bytes.subarray(0, length)));
  return decoded.payload.measurement;
}

// Coordinates and error readings from #110, bf9b3638, fieldlink-codec-d312/corpus.ts.
test('area corners and altitude band round-trip exactly', () => {
  const area: ObservationMeasurement = { type: 'area', corners: [
    { latitude: 42.65301, longitude: -73.75702 }, { latitude: 42.65344, longitude: -73.75581 },
    { latitude: 42.65262, longitude: -73.75533 }, { latitude: 42.65219, longitude: -73.75659 }],
    altitudeBand: { bottom: -0, top: Math.PI } };
  assert.deepEqual(roundTrip(area), area);
});

test('a rounded point and rotated ellipse still contain the original footprint', () => {
  const ellipse = { type: 'ellipse' as const, semiMajor: 14.27384756102938, semiMinor: 5.918273645102938, orientation: 47.38291028374651 };
  const point = { type: 'point' as const, latitude: 57.11902837465012, longitude: -4.712093847561234, horizontalError: ellipse };
  const back = roundTrip(point);
  assert.equal(back.type, 'point');
  const expanded = back.horizontalError;
  assert.equal(expanded.type, 'ellipse');
  const shift = Math.hypot(back.latitude - point.latitude, back.longitude - point.longitude) * 112000;
  const angle = Math.abs(ellipse.orientation - expanded.orientation);
  assert.ok(shift > 0 && angle > 0 && angle <= 0.125);
  const margin = 1 - (shift + angle * Math.PI / 180 * ellipse.semiMajor) / expanded.semiMinor;
  for (const axis of ['semiMajor', 'semiMinor'] as const) {
    assert.ok(expanded[axis] <= ellipse[axis] * 1.2 && ellipse[axis] <= expanded[axis] * margin);
  }
  const thin = { ...point, horizontalError: { ...ellipse, semiMajor: 10000 } };
  const narrow = roundTrip(thin);
  assert.equal(narrow.type, 'point');
  assert.equal(narrow.horizontalError.type, 'ellipse');
  assert.equal(narrow.horizontalError.orientation, ellipse.orientation);
});

test('observer and bearing-range readings keep the original intervals inside their bounds', () => {
  const observer = { latitude: -33.6012874, longitude: 150.2931556, horizontalError: { type: 'circle' as const, radius: 1.8 },
    altitude: { value: 744.913, error: 3 } };
  const azimuth = { value: 359.999, error: 0.5 }, elevation = { value: -12.73, error: 0.5 }, range = { value: 1243.6, error: 1 };
  const m = roundTrip({ type: 'bearing-range', observer, azimuth, elevation, range });
  assert.equal(m.type, 'bearing-range');
  assert.equal(m.observer.horizontalError.type, 'circle');
  const shift = Math.hypot(m.observer.latitude - observer.latitude, m.observer.longitude - observer.longitude) * 112000;
  assert.ok(shift + 1.8 <= m.observer.horizontalError.radius && m.observer.horizontalError.radius <= 1.8 * 1.2);
  assert.equal(m.azimuth.value, 0);
  for (const [from, to] of [[observer.altitude, m.observer.altitude], [azimuth, m.azimuth], [elevation, m.elevation!], [range, m.range]]) {
    const diff = Math.abs(from.value - to.value);
    assert.ok(to.error > from.error && to.error <= 1.2 * from.error);
    assert.ok((from === azimuth ? Math.min(diff, 360 - diff) : diff) <= to.error - from.error);
  }

  const precise = { type: 'range' as const, observer: { ...observer, horizontalError: { type: 'circle' as const, radius: 0 },
    altitude: { value: -0, error: 0 } }, range: { value: Number.MAX_VALUE, error: Number.MIN_VALUE } };
  assert.deepEqual(roundTrip(precise), precise);
});
