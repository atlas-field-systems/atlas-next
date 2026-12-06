import assert from 'node:assert/strict';
import { test } from 'node:test';
import { elevationGeometry } from '../src/observation-geometry.ts';

const observer = {
  longitude: -72.995, latitude: 42.0004,
  altitude: { value: 450, error: 1 }, horizontalError: { type: 'circle', radius: 5 }
};
const elevation = { value: -31, error: 4 };
const terrain = () => 400;

const azimuth = { value: 90, error: 7 };
const measurement = { type: 'bearing-range', observer, azimuth, range: { value: 170, error: 25 }, elevation };
const north = [[-72.994, 42.0005], [-72.993, 42.0005], [-72.993, 42.0006], [-72.994, 42.0006], [-72.994, 42.0005]];
const south = [[-72.994, 42.0003], [-72.993, 42.0003], [-72.993, 42.0002], [-72.994, 42.0002], [-72.994, 42.0003]];
const options = { altitude: 480, metresPerPixel: 2, key: 'sector', terrain };

test('bearing + range guides connect the elevated observer to Core area vertices', () => {
  const area = { type: 'MultiPolygon', coordinates: [[north], [south]] };
  const points = elevationGeometry(measurement, { ...options, area });
  const origins = points.filter(point => point.properties.origin);
  assert.equal(origins.length, 1);
  assert.deepEqual(origins[0].geometry.coordinates, [observer.longitude, observer.latitude]);
  assert.equal(origins[0].properties.altitude, 480);
  const endpoints = points.filter(point => point.properties.altitude === 400.25);
  assert.deepEqual(new Set(endpoints.map(point => point.geometry.coordinates)),
    new Set([north[0], north[2], south[0], south[2]]));
});

test('bearing + range with no Core area has no sector guide', () => {
  assert.deepEqual(elevationGeometry(measurement, options), []);
});

test('bearing + range with no terrain has no guide lines', () => {
  const area = { type: 'Polygon', coordinates: [north] };
  assert.deepEqual(elevationGeometry(measurement, { ...options, area, terrain: undefined }), []);
});

test('bearing + range guides stop where a ridge blocks the line of sight', () => {
  const ridgeEast = observer.longitude + 0.0008;
  const ridge = ([longitude]) => longitude > observer.longitude + 0.0005 && longitude < ridgeEast ? 600 : 400;
  const points = elevationGeometry(measurement, { ...options, area: { type: 'Polygon', coordinates: [north] }, terrain: ridge });
  assert.ok(points.length > 1, 'the guide starts at the observer');
  assert.ok(points.every(point => point.geometry.coordinates[0] < ridgeEast), 'no guide point resumes beyond the ridge');
});

test('descending bearing guides terminate at the surface without continuing underground', () => {
  const measurement = { type: 'bearing', observer, azimuth: { value: 294, error: 7 }, elevation };
  const points = elevationGeometry(measurement, { altitude: 480, metresPerPixel: 3, key: 'observation-1', terrain });
  assert.equal(points.filter(point => point.properties.altitude === 400.25).length, 3);
  assert.ok(points.every(point => point.properties.altitude >= 400));
});
