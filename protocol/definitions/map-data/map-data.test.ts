import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '../../index.ts';

const centre = { latitude: 45.1, longitude: 6.2 };
const bounds = { west: 6.136, south: 45.055, east: 6.264, north: 45.145 };
const area = { centre, side: 10000, bounds };

test('a heights request takes up to 1,000 latitude and longitude pairs', () => {
  const points = Array.from({ length: 1000 }, () => centre);
  assert.deepEqual(validate('heightsRequest', { points: [centre] }), []);
  assert.deepEqual(validate('heightsRequest', { points }), []);
  assert.ok(validate('heightsRequest', { points: [...points, centre] }).length);
  assert.ok(validate('heightsRequest', { points: [{ ...centre, latitude: 91 }] }).length);
  assert.ok(validate('heightsRequest', { points: [{ ...centre, longitude: -181 }] }).length);
  assert.ok(validate('heightsRequest', { points: [{ latitude: centre.latitude }] }).length);
  assert.ok(validate('heightsRequest', { points: [{ ...centre, height: 0 }] }).length);
  assert.ok(validate('heightsRequest', { points: centre }).length);
});

test('each returned height carries its location, source and resolution', () => {
  const height = { ...centre, height: 1874.3, source: 'Mapterhorn', resolution: 30 };
  const belowEllipsoid = { latitude: 31.5, longitude: 35.5, height: -410.5, source: 'Local terrain', resolution: 0.5 };
  assert.deepEqual(validate('heightsResponse', { heights: [height, belowEllipsoid] }), []);
  assert.ok(validate('heightsResponse', { heights: [centre] }).length);
  assert.ok(validate('heightsResponse', { heights: [{ ...height, source: '' }] }).length);
  assert.ok(validate('heightsResponse', { heights: [{ ...height, resolution: 0 }] }).length);
  assert.ok(validate('heightsResponse', { heights: [{ ...height, height: null }] }).length);
  assert.ok(validate('heightsResponse', { heights: [{ ...height, longitude: 181 }] }).length);
  assert.ok(validate('heightsResponse', { heights: [{ ...height, elevation: height.height }] }).length);
});

test('setting the operating area takes a centre and a positive side length in metres', () => {
  const request = { centre, side: 10000 };
  assert.deepEqual(validate('setOperatingAreaRequest', request), []);
  assert.ok(validate('setOperatingAreaRequest', { centre }).length);
  assert.ok(validate('setOperatingAreaRequest', { ...request, side: 0 }).length);
  assert.ok(validate('setOperatingAreaRequest', { ...request, centre: { ...centre, latitude: -91 } }).length);
  assert.ok(validate('setOperatingAreaRequest', { ...request, bounds: {} }).length);
});

test('the public operating area has geographic bounds or is explicitly absent', () => {
  assert.deepEqual(validate('operatingAreaResponse', { area }), []);
  assert.deepEqual(validate('operatingAreaResponse', { area: null }), []);
  assert.ok(validate('operatingAreaResponse', {}).length);
  assert.ok(validate('operatingAreaResponse', { area: { centre, side: area.side } }).length);
  assert.ok(validate('operatingAreaResponse', { area: { ...area, bounds: { ...bounds, north: 91 } } }).length);
  assert.ok(validate('operatingAreaResponse', { area, progress: {} }).length);
});

test('the Admin operating area response includes progress with a percent and tile counts', () => {
  const progress = { percent: 42, done: 1260, failed: 3, total: 3000 };
  assert.deepEqual(validate('adminOperatingAreaResponse', { area, progress }), []);
  assert.deepEqual(validate('adminOperatingAreaResponse', {
    area: null, progress: { percent: 0, done: 0, failed: 0, total: 0 }
  }), []);
  assert.ok(validate('adminOperatingAreaResponse', { area }).length);
  assert.ok(validate('adminOperatingAreaResponse', { area, progress: { ...progress, percent: 101 } }).length);
  assert.ok(validate('adminOperatingAreaResponse', { area, progress: { ...progress, failed: -1 } }).length);
  assert.ok(validate('adminOperatingAreaResponse', { area, progress: { ...progress, total: 0.5 } }).length);
  assert.ok(validate('adminOperatingAreaResponse', { area, progress: { ...progress, remaining: 1740 } }).length);
});
