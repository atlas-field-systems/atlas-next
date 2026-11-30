import assert from 'node:assert/strict';
import { test } from 'node:test';
import { geographicDistance } from '@ridgeline/map';
import { areaCenter, elevationGeometry, groundRange, measurementGeometry } from '../src/observation-geometry.ts';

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

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} is not ${expected}`);
const cos = degrees => Math.cos(degrees * Math.PI / 180);

test('a downward camera range is a straight-line distance, so its ground distance is shorter', () => {
  const measurement = { type: 'bearing-range', observer, azimuth: { value: 76, error: 7 },
    range: { value: 170, error: 25 }, elevation: { value: -42, error: 4 } };
  const ground = groundRange(measurement);
  close(ground.middle, 170 * cos(42));
  close(ground.inner, 145 * cos(46));
  close(ground.outer, 195 * cos(38));
  const corners = measurementGeometry(measurement).coordinates[0];
  const farthest = Math.max(...corners.map(corner => geographicDistance([observer.longitude, observer.latitude], corner)));
  assert.ok(Math.abs(farthest - ground.outer) < 1, 'the sector ends at the outer ground distance');
});

test('an elevation band that crosses level keeps the full range as the far edge', () => {
  const measurement = { type: 'bearing-range', observer, azimuth: { value: 0, error: 5 },
    range: { value: 100, error: 10 }, elevation: { value: 2, error: 5 } };
  close(groundRange(measurement).outer, 110);
});

test('a range with no elevation uses the observer height above terrain and its altitude error', () => {
  const measurement = { type: 'range', observer: { ...observer, altitude: { value: 900, error: 5 } },
    range: { value: 500, error: 20 } };
  const ground = groundRange(measurement, 300);
  close(ground.middle, 400);
  close(ground.inner, Math.sqrt(480 ** 2 - 305 ** 2));
  close(ground.outer, Math.sqrt(520 ** 2 - 295 ** 2));
  assert.deepEqual(groundRange(measurement), { inner: 480, middle: 500, outer: 520 },
    'without terrain the range stands in for the ground distance');
});
