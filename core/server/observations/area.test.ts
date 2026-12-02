import assert from 'node:assert/strict';
import test from 'node:test';
import { validate, type ObservationArea, type ObservationMeasurement } from '@atlas/protocol';
import { computeObservationArea, type HeightLookup } from './area.ts';
import { extractGridPolygons, localProjection } from './area-geometry.ts';

const flat = (height: number): HeightLookup => async points =>
  points.map(() => ({ height }));

const offline: HeightLookup = async points =>
  points.map(() => undefined);

// Sloped hillside rising east-west: 100 m at lon 0, +1000 m per 0.01 deg east.
const eastSlope: HeightLookup = async points =>
  points.map(point => ({ height: 100 + point.longitude * 100_000 }));

// Symmetric ridge peaking at 300 m along lon = 0, falling away on both sides.
const ridge: HeightLookup = async points =>
  points.map(point => ({ height: 300 - Math.abs(point.longitude) * 100_000 }));

function ringBounds(area: ObservationArea) {
  const rings = area.type === 'Polygon' ? area.coordinates : area.coordinates.flat();
  const points = rings.flat();
  return {
    minLon: Math.min(...points.map(p => p[0])),
    maxLon: Math.max(...points.map(p => p[0])),
    minLat: Math.min(...points.map(p => p[1])),
    maxLat: Math.max(...points.map(p => p[1])),
  };
}

function assertValidArea(area: ObservationArea | undefined): ObservationArea {
  assert.ok(area, 'Expected a ground area');
  assert.deepEqual(validate('observationArea', area), []);
  return area;
}

test('Point without altitude returns circle or rotated ellipse Polygon', async () => {
  const circle: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 0,
    horizontalError: { type: 'circle', radius: 1000 },
  };
  const circleArea = assertValidArea(await computeObservationArea(circle, offline));
  assert.equal(circleArea.type, 'Polygon');
  const cb = ringBounds(circleArea);
  assert.ok(cb.maxLon > 0.008 && cb.maxLon < 0.01);
  assert.ok(cb.minLon < -0.008 && cb.minLon > -0.01);
  assert.ok(cb.maxLat > 0.008 && cb.maxLat < 0.01);

  // Ellipse oriented east-west (90 deg clockwise from true north).
  const ellipse: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 0,
    horizontalError: { type: 'ellipse', semiMajor: 2000, semiMinor: 500, orientation: 90 },
  };
  const ellipseArea = assertValidArea(await computeObservationArea(ellipse, offline));
  assert.equal(ellipseArea.type, 'Polygon');
  const eb = ringBounds(ellipseArea);
  assert.ok(eb.maxLon - eb.minLon > 3 * (eb.maxLat - eb.minLat));
});

test('Point with altitude narrows to terrain inside the band and omits when empty', async () => {
  const point: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 0,
    horizontalError: { type: 'circle', radius: 1000 },
    altitude: { value: 120, error: 20 }, // band [100, 140] m
  };

  // All inside band -> full circle.
  const allIn = assertValidArea(await computeObservationArea(point, flat(120)));
  assert.equal(allIn.type, 'Polygon');
  assert.ok(ringBounds(allIn).minLon < -0.008);

  // Completely above terrain -> omitted.
  assert.equal(await computeObservationArea(point, flat(10)), undefined);

  // Sloped hillside: 100 m at lon 0, 140 m at lon +0.0004. West half (< 0) is below 100 m.
  const sloped = assertValidArea(await computeObservationArea(point, eastSlope));
  const sb = ringBounds(sloped);
  assert.ok(sb.minLon >= -0.001, `expected west side clipped, got minLon=${sb.minLon}`);
  assert.ok(sb.maxLon <= 0.002, `expected east side clipped, got maxLon=${sb.maxLon}`);

  // Ridge peaking at 300 m at lon 0: band [100, 140] hits two disconnected strips on each side -> MultiPolygon.
  const split = assertValidArea(await computeObservationArea({
    ...point,
    horizontalError: { type: 'circle', radius: 300 },
    altitude: { value: 150, error: 30 }, // [120, 180] -> |lon| in [0.0012, 0.0018]
  }, ridge));
  assert.equal(split.type, 'MultiPolygon');
  assert.equal(split.coordinates.length, 2);
});

test('Point with altitude falls back to unclipped flat-ground area when terrain is unavailable', async () => {
  const point: ObservationMeasurement = {
    type: 'point', latitude: 37.77, longitude: -122.41,
    horizontalError: { type: 'circle', radius: 200 },
    altitude: { value: 500, error: 10 },
  };
  const area = assertValidArea(await computeObservationArea(point, offline));
  assert.equal(area.type, 'Polygon');
});

test('Area returns polygon, narrows to altitude band on terrain, handles inverted bands and offline fallback', async () => {
  const corners = [
    { latitude: -0.005, longitude: -0.005 },
    { latitude: -0.005, longitude: 0.005 },
    { latitude: 0.005, longitude: 0.005 },
    { latitude: 0.005, longitude: -0.005 },
  ];
  const plain: ObservationMeasurement = { type: 'area', corners };
  const plainArea = assertValidArea(await computeObservationArea(plain, offline));
  assert.equal(plainArea.type, 'Polygon');
  assert.equal(plainArea.coordinates[0].length, 5);

  const banded: ObservationMeasurement = {
    type: 'area', corners, altitudeBand: { bottom: 250, top: 150 }, // inverted band (D241)
  };
  const narrowed = assertValidArea(await computeObservationArea(banded, eastSlope));
  const nb = ringBounds(narrowed);
  // 150..250 m on eastSlope corresponds to lon 0.0005..0.0015
  assert.ok(nb.minLon >= 0, `expected clipped west, got ${nb.minLon}`);
  assert.ok(nb.maxLon <= 0.0025, `expected clipped east, got ${nb.maxLon}`);

  assert.equal(await computeObservationArea(banded, flat(10)), undefined);
  assertValidArea(await computeObservationArea(banded, offline));
});

test('Point near the antimeridian splits into a MultiPolygon without globe-spanning edges', async () => {
  const point: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 179.999,
    horizontalError: { type: 'circle', radius: 500 },
  };
  const area = assertValidArea(await computeObservationArea(point, offline));
  assert.equal(area.type, 'MultiPolygon');
  assert.equal(area.coordinates.length, 2);
  for (const polygon of area.coordinates) {
    for (const ring of polygon) {
      for (let i = 0; i < ring.length - 1; i++) {
        assert.ok(Math.abs(ring[i + 1][0] - ring[i][0]) < 1, 'edge must not span the globe');
      }
    }
  }
});

test('Zero-radius Point and degenerate Area omit area instead of serving invalid or inflated rings', async () => {
  const zeroPoint: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 0,
    horizontalError: { type: 'circle', radius: 0 },
  };
  assert.equal(await computeObservationArea(zeroPoint, offline), undefined);

  const degenerateArea: ObservationMeasurement = {
    type: 'area',
    corners: [
      { latitude: 1, longitude: -180 },
      { latitude: 2, longitude: -179 },
      { latitude: 1, longitude: 180 },
    ],
  };
  assert.equal(await computeObservationArea(degenerateArea, offline), undefined);
});

test('Point with a narrow 4 m altitude band on a 10% slope preserves the strip', async () => {
  // 10% slope rising east-west: 0.1 m per metre east (~11,132 m per degree).
  const tenPercentSlope: HeightLookup = async points =>
    points.map(point => ({ height: point.longitude * 11_132 }));
  const point: ObservationMeasurement = {
    type: 'point', latitude: 0, longitude: 0,
    horizontalError: { type: 'circle', radius: 120 },
    altitude: { value: 2, error: 2 }, // 4 m band [0, 4] m
  };
  const area = assertValidArea(await computeObservationArea(point, tenPercentSlope));
  assert.equal(area.type, 'Polygon');
});

test('terrain cells touching only at a corner become separate simple rings', () => {
  const grid = (rows: string[]) => new Set(rows.flatMap((row, y) =>
    [...row].flatMap((cell, x) => cell === '#' ? [`${x},${y}`] : [])));
  for (const [rows, parts, holes] of [
    [['#.', '.#'], 2, 0], [['#.#', '.#.', '#.#'], 5, 0], [['.#.', '#.#', '.#.'], 4, 0],
    [['####', '#.##', '##.#', '####'], 1, 2], [['###', '#.#', '##.'], 1, 1],
  ] as const) {
    const area = extractGridPolygons(grid([...rows]), 0, 0, 1, 1, localProjection(0, 0));
    assert.ok(area);
    assert.equal(area.type === 'MultiPolygon' ? area.coordinates.length : 1, parts, rows.join('/'));
    const polygons = area.type === 'MultiPolygon' ? area.coordinates : [area.coordinates];
    assert.equal(polygons.flatMap(polygon => polygon.slice(1)).length, holes, rows.join('/'));
    assert.deepEqual(validate('observationArea', area), []);
    for (const ring of polygons.flat()) {
      assert.equal(new Set(ring.slice(0, -1).map(String)).size, ring.length - 1, rows.join('/'));
    }
  }
});

test('every 4 by 4 terrain grid traces to simple rings covering exactly its cells', () => {
  const projection = localProjection(0, 0);
  const inside = (x: number, y: number, ring: number[][]) => {
    let crossings = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) crossings = !crossings;
    }
    return crossings;
  };
  for (let mask = 1; mask < 1 << 16; mask++) {
    const cells = Array.from({ length: 16 }, (_, index) => ({ x: index % 4, y: Math.floor(index / 4), active: (mask & 1 << index) !== 0 }));
    const area = extractGridPolygons(new Set(cells.filter(cell => cell.active).map(({ x, y }) => `${x},${y}`)), 0, 0, 1, 1, projection);
    assert.ok(area);
    const polygons = (area.type === 'MultiPolygon' ? area.coordinates : [area.coordinates])
      .map(polygon => polygon.map(ring => ring.map(([longitude, latitude]) => projection.toLocal(latitude, longitude))));
    for (const ring of polygons.flat()) {
      assert.equal(new Set(ring.slice(0, -1).map(String)).size, ring.length - 1, mask.toString(2));
    }
    for (const { x, y, active } of cells) {
      const covering = polygons.filter(([outer, ...holes]) =>
        inside(x + 0.5, y + 0.5, outer) && !holes.some(hole => inside(x + 0.5, y + 0.5, hole)));
      assert.equal(covering.length, active ? 1 : 0, mask.toString(2));
    }
  }
});
