import assert from 'node:assert/strict';
import test from 'node:test';
import { isObservationArea, validate } from '../../index.ts';

const ring = [[-122.41, 37.77], [-122.40, 37.77], [-122.40, 37.78], [-122.41, 37.77]];
const hole = [[-122.408, 37.772], [-122.402, 37.772], [-122.402, 37.776], [-122.408, 37.772]];

test('accepts valid GeoJSON Polygon and MultiPolygon Observation areas', () => {
  for (const area of [
    { type: 'Polygon', coordinates: [ring] },
    { type: 'Polygon', coordinates: [ring, hole] },
    { type: 'MultiPolygon', coordinates: [[ring], [[[-122.39, 37.77], [-122.38, 37.77], [-122.38, 37.78], [-122.39, 37.77]]]] },
  ]) {
    assert.deepEqual(validate('observationArea', area), [], JSON.stringify(area));
  }
});

test('refuses non-polygon GeoJSON, empty rings, extra fields and out-of-range coordinates', () => {
  for (const invalid of [
    null,
    {},
    { type: 'Point', coordinates: [-122.41, 37.77] },
    { type: 'Polygon', coordinates: [] },
    { type: 'Polygon', coordinates: [ring.slice(0, 3)] },
    { type: 'Polygon', coordinates: [[[-122.41, 37.77], [-122.40, 37.77], [-122.40, 37.78], [-122.41, 37.78]]] },
    { type: 'Polygon', coordinates: [ring], extra: true },
    { type: 'Polygon', coordinates: [[[-181, 0], [0, 0], [0, 1], [-181, 0]]] },
    { type: 'Polygon', coordinates: [[[0, 91], [1, 0], [0, 1], [0, 91]]] },
    { type: 'Polygon', coordinates: [[[0, 0, 10], [1, 0, 10], [0, 1, 10], [0, 0, 10]]] },
    { type: 'MultiPolygon', coordinates: [] },
    { type: 'MultiPolygon', coordinates: [[]] },
  ]) {
    assert.ok(validate('observationArea', invalid).length, JSON.stringify(invalid));
    assert.equal(isObservationArea(invalid), false, JSON.stringify(invalid));
  }
});
