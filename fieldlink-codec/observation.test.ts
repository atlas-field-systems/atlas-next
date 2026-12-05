import assert from 'node:assert/strict';
import test from 'node:test';
import { encode, decode, type FieldlinkRecord } from '@atlas/fieldlink-codec';
import type { ObservationMeasurement } from '@atlas/protocol';
import { DEG_TO_RAD } from '../shared/geodesy.ts';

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
test('area corners on the microdegree grid and altitude band round-trip exactly', () => {
  const area: ObservationMeasurement = { type: 'area', corners: [
    { latitude: 42.65301, longitude: -73.75702 }, { latitude: 42.65344, longitude: -73.75581 },
    { latitude: 42.65262, longitude: -73.75533 }, { latitude: 42.65219, longitude: -73.75659 }],
    altitudeBand: { bottom: -0, top: Math.PI } };
  assert.deepEqual(roundTrip(area), area);
});

test('an area fits one 51-byte payload with each corner within 8 cm of its original position in order', () => {
  const area = { type: 'area' as const, corners: [
    { latitude: 45.00100049, longitude: -75.00200049 }, { latitude: 45.00001051, longitude: -75.00225048 },
    { latitude: 44.99992951, longitude: -74.99899951 }, { latitude: 45.00094051, longitude: -74.99911949 },
  ] };
  const bytes = encode({ kind: 'observation', payload: { observedAt: '2026-11-29T22:41:09.502Z',
    detectedKind: 'unknown', sensor: 'camera', measurement: area } });
  assert.ok(bytes.length <= 51, `encoded area uses ${bytes.length} bytes`);
  const altitudeBand = { bottom: -0, top: Math.PI };
  const back = roundTrip({ ...area, altitudeBand });
  assert.equal(back.type, 'area');
  assert.deepEqual(back.altitudeBand, altitudeBand);
  assert.equal(back.corners.length, area.corners.length);
  assert.notDeepEqual(back.corners, area.corners);
  back.corners.forEach((corner, i) => {
    const original = area.corners[i];
    // 112 km per degree upper-bounds both WGS84 axes.
    assert.ok(Math.hypot(corner.latitude - original.latitude, corner.longitude - original.longitude) * 112000 <= 0.08);
  });
});

test('a rounded point and rotated ellipse still contain the original footprint', () => {
  const ellipse = { type: 'ellipse' as const, semiMajor: 14.27384756102938, semiMinor: 5.918273645102938, orientation: 47.38291028374651 };
  const point = { type: 'point' as const, latitude: 57.11902837465012, longitude: -4.712093847561234, horizontalError: ellipse };
  const back = roundTrip(point);
  assert.equal(back.type, 'point');
  const expanded = back.horizontalError;
  assert.equal(expanded.type, 'ellipse');
  const angle = Math.abs(ellipse.orientation - expanded.orientation);
  assert.ok(Math.min(angle, 360 - angle) <= 0.125);
  for (const axis of ['semiMajor', 'semiMinor'] as const) {
    assert.ok(ellipse[axis] <= expanded[axis] && expanded[axis] <= ellipse[axis] * 1.2);
  }
  // Express points on the original perimeter in the decoded ellipse's frame.
  const metresPerDegree = 6371008.8 * DEG_TO_RAD;
  const east = (point.longitude - back.longitude) * metresPerDegree * Math.cos(back.latitude * DEG_TO_RAD);
  const north = (point.latitude - back.latitude) * metresPerDegree;
  const before = ellipse.orientation * DEG_TO_RAD, after = expanded.orientation * DEG_TO_RAD;
  for (let degrees = 0; degrees < 360; degrees += 0.25) {
    const major = ellipse.semiMajor * Math.cos(degrees * DEG_TO_RAD);
    const minor = ellipse.semiMinor * Math.sin(degrees * DEG_TO_RAD);
    const x = east + major * Math.sin(before) + minor * Math.cos(before);
    const y = north + major * Math.cos(before) - minor * Math.sin(before);
    const u = (x * Math.sin(after) + y * Math.cos(after)) / expanded.semiMajor;
    const v = (x * Math.cos(after) - y * Math.sin(after)) / expanded.semiMinor;
    assert.ok(u * u + v * v <= 1, 'perimeter escaped at ' + degrees + ' degrees');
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

test('a thin triangle that rounds flat retains its exact corners and altitude band', () => {
  const area = { type: 'area' as const, corners: [
    { latitude: -0, longitude: 0 }, { latitude: 0.00000021, longitude: 0.001 }, { latitude: 0, longitude: 0.002 },
  ], altitudeBand: { bottom: 14.218, top: 31.715 } };
  assert.deepEqual(roundTrip(area), area);
});

test('two corners that round together retain the exact record even when the remaining triangle has area', () => {
  const area = { type: 'area' as const, corners: [
    { latitude: 0, longitude: 0 }, { latitude: 0.0000002, longitude: 0.0000001 },
    { latitude: 0.001, longitude: 0 }, { latitude: 0.001, longitude: 0.001 },
  ] };
  assert.deepEqual(roundTrip(area), area);
});

test('four exact corners survive when rounding crosses the opposite edge', () => {
  // At longitude 7 the first edge is at latitude 2.1 (in microdegrees).
  const corners = [[0, 0], [10, 3], [7, 2.49], [0, 4]].map(([x, y]) => ({
    longitude: x / 1e6, latitude: y / 1e6,
  }));
  const area = { type: 'area' as const, corners };
  assert.deepEqual(roundTrip(area), area);
});

test('a polar ellipse contains its original east tip in Core coordinates', () => {
  const latitude = 89.9746;
  const ellipse = { type: 'ellipse' as const, semiMajor: 4800, semiMinor: 4600, orientation: 90.12 };
  const back = roundTrip({ type: 'point', longitude: 0, latitude, horizontalError: ellipse });
  assert.equal(back.type, 'point');
  const expanded = back.horizontalError;
  assert.equal(expanded.type, 'ellipse');
  const before = ellipse.orientation * DEG_TO_RAD, after = expanded.orientation * DEG_TO_RAD;
  const east = ellipse.semiMajor * Math.sin(before) * Math.cos(back.latitude * DEG_TO_RAD) / Math.cos(latitude * DEG_TO_RAD);
  const north = ellipse.semiMajor * Math.cos(before) + (latitude - back.latitude) * 6371008.8 * DEG_TO_RAD;
  assert.ok(Math.hypot((east * Math.sin(after) + north * Math.cos(after)) / expanded.semiMajor,
    (east * Math.cos(after) - north * Math.sin(after)) / expanded.semiMinor) <= 1);
});

test('a sub-millimetre circle rounds within its own bound', () => {
  const point = { type: 'point' as const, latitude: 42.123456789123, longitude: -74.234567891234,
    horizontalError: { type: 'circle' as const, radius: 0.0002 } };
  const back = roundTrip(point);
  assert.equal(back.type, 'point');
  assert.equal(back.horizontalError.type, 'circle');
  assert.notEqual(back.latitude, point.latitude);
  const shift = Math.hypot(point.latitude - back.latitude, point.longitude - back.longitude) * 112000;
  assert.ok(shift + 0.0002 <= back.horizontalError.radius && back.horizontalError.radius <= 0.00024);
});

test('rounds a polygon whose exact edges already cross when the rounded polygon retains area', () => {
  const corners = [[0, 0], [10, 3], [7, 1.49], [0, 4]].map(([x, y]) => ({
    longitude: x / 1e6, latitude: y / 1e6,
  }));
  const back = roundTrip({ type: 'area', corners });
  assert.equal(back.type, 'area');
  assert.deepEqual(back.corners[2], { longitude: 7e-6, latitude: 1e-6 });
});

test('exact nearby corners fit one packet as offsets from the first corner', () => {
  const base = 42.12345678912345;
  const corners = Array.from({ length: 4 }, (_, i) => ({ latitude: base + (i % 2) * 2 ** -47,
    longitude: -base + Math.floor(i / 2) * 2 ** -47 }));
  const measurement = { type: 'area' as const, corners };
  const record = { kind: 'observation' as const, payload: { measurement, detectedKind: 'unknown', sensor: 'camera',
    observedAt: '2026-11-29T22:41:09.502Z' } };
  const bytes = encode(record);
  assert.deepEqual(decode(bytes), record);
  assert.ok(bytes.length <= 51);
});

test('exact corner offsets preserve subnormals and signed zero far from the origin', () => {
  const area = { type: 'area' as const, corners: [
    { latitude: 89.125, longitude: 180 }, { latitude: Number.MIN_VALUE, longitude: -0 },
    { latitude: -Number.MIN_VALUE, longitude: Number.MIN_VALUE }, { latitude: -89.125, longitude: -180 },
  ] };
  assert.deepEqual(roundTrip(area), area);
});
