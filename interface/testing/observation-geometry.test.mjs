import assert from 'node:assert/strict';
import { test } from 'node:test';
import { areaCenter, elevationGeometry, measurementGeometry } from '../src/observation-geometry.ts';

const observer = {
  longitude: -72.995, latitude: 42.0004,
  altitude: { value: 450, error: 1 }, horizontalError: { type: 'circle', radius: 5 }
};
const elevation = { value: -31, error: 4 };
const terrain = () => 400;

for (const [name, azimuth, range] of [
  ['Meadow Trail', { value: 76, error: 7 }, { value: 170, error: 25 }],
  ['Tree Line', { value: 254, error: 7 }, { value: 240, error: 40 }]
]) {
  test(name + ' connects the elevated observer to all four sector corners', () => {
    const measurement = { type: 'bearing-range', observer, azimuth, range, elevation };
    const geometry = measurementGeometry(measurement);
    const points = elevationGeometry(measurement, { altitude: 480, metresPerPixel: 2, key: name, terrain });
    const origins = points.filter(point => point.properties.origin);
    assert.equal(origins.length, 1);
    assert.deepEqual(origins[0].geometry.coordinates, [observer.longitude, observer.latitude]);
    assert.equal(origins[0].properties.altitude, 480);
    const endpoints = points.filter(point => point.properties.altitude === 400.25);
    assert.equal(endpoints.length, 4);
    for (const point of endpoints) assert.ok(geometry.coordinates[0].some(([longitude, latitude]) =>
      Math.abs(longitude - point.geometry.coordinates[0]) < 1e-8 &&
      Math.abs(latitude - point.geometry.coordinates[1]) < 1e-8
    ));
  });
}

test('bearing + range guides stop where a ridge blocks the line of sight', () => {
  const measurement = { type: 'bearing-range', observer, azimuth: { value: 90, error: 7 }, range: { value: 170, error: 25 }, elevation };
  const ridgeEast = observer.longitude + 0.0008;
  const ridge = ([longitude]) => longitude > observer.longitude + 0.0005 && longitude < ridgeEast ? 600 : 400;
  const points = elevationGeometry(measurement, { altitude: 480, metresPerPixel: 2, key: 'ridge', terrain: ridge });
  assert.ok(points.length > 1, 'the guide starts at the observer');
  assert.ok(points.every(point => point.geometry.coordinates[0] < ridgeEast), 'no guide point resumes beyond the ridge');
});

test('descending bearing guides terminate at the surface without continuing underground', () => {
  const measurement = { type: 'bearing', observer, azimuth: { value: 294, error: 7 }, elevation };
  const points = elevationGeometry(measurement, { altitude: 480, metresPerPixel: 3, key: 'sighting', terrain });
  assert.equal(points.filter(point => point.properties.altitude === 400.25).length, 3);
  assert.ok(points.every(point => point.properties.altitude >= 400));
});

test('a schema-valid self-crossing Area still has a bounded marker', () => {
  const corners = [[-73, 42], [-72.99, 42.01], [-73, 42.01], [-72.9899999, 42]]
    .map(([longitude, latitude]) => ({ longitude, latitude }));
  const { longitude, latitude } = areaCenter(corners);
  assert.ok(longitude >= -73 && longitude <= -72.9899999);
  assert.ok(latitude >= 42 && latitude <= 42.01);
});

test('an antimeridian Area outline encloses its marker on either map copy', () => {
  const corners = [[179.9, 10], [-179.7, 10], [-179.7, 11], [179.9, 11]]
    .map(([longitude, latitude]) => ({ longitude, latitude }));
  for (const ring of [corners, corners.slice(1).concat(corners[0])]) {
    const outline = measurementGeometry({ type: 'area', corners: ring });
    const longitudes = outline.coordinates[0].map(([longitude]) => longitude);
    const west = Math.min(...longitudes);
    const east = Math.max(...longitudes);
    assert.ok(east - west < 0.5, 'the outline takes the short path across the date line');
    assert.deepEqual(outline.coordinates[0].at(-1), outline.coordinates[0][0]);
    const marker = areaCenter(ring);
    assert.ok([marker.longitude, marker.longitude + 360, marker.longitude - 360]
      .some(longitude => longitude > west && longitude < east));
  }
});
