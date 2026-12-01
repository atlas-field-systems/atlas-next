import { bearingArea } from './area-bearing.ts';
import { computeRangeArea } from './area-range.ts';
import type { ObservationArea, ObservationHorizontalError, ObservationLinearRing, ObservationMeasurement, ObservationPosition } from '@atlas/protocol';

export type HeightLookup = (points: readonly { latitude: number; longitude: number }[]) =>
  Promise<readonly ({ height: number } | undefined)[]>;

const EARTH_RADIUS_M = 6_371_008.8;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const ELLIPSE_SEGMENTS = 36;
const MIN_RADIUS_M = 0.01;
const GRID_STEPS = 24;

export type LocalPoint = [number, number]; // [eastMetres, northMetres]

function wrapLongitude(longitude: number): number {
  const wrapped = ((longitude + 180) % 360 + 360) % 360 - 180;
  return wrapped === -180 && longitude > 0 ? 180 : wrapped;
}

function clampLatitude(latitude: number): number {
  return Math.max(-90, Math.min(90, latitude));
}

export function localProjection(originLat: number, originLon: number) {
  const cosLat = Math.max(1e-6, Math.cos(originLat * DEG_TO_RAD));
  return {
    toLocal(latitude: number, longitude: number): LocalPoint {
      const dLon = wrapLongitude(longitude - originLon);
      const east = dLon * DEG_TO_RAD * EARTH_RADIUS_M * cosLat;
      const north = (latitude - originLat) * DEG_TO_RAD * EARTH_RADIUS_M;
      return [east, north];
    },
    toWgs84([east, north]: LocalPoint): ObservationPosition {
      const lat = clampLatitude(originLat + (north / EARTH_RADIUS_M) * RAD_TO_DEG);
      const lon = wrapLongitude(originLon + (east / (EARTH_RADIUS_M * cosLat)) * RAD_TO_DEG);
      return [lon, lat];
    }
  };
}

function signedArea(ring: readonly LocalPoint[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i];
    const [x2, y2] = ring[i + 1];
    sum += x1 * y2 - x2 * y1;
  }
  return sum / 2;
}

export function closeRing(points: readonly LocalPoint[]): LocalPoint[] {
  const ring = [...points];
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
  return ring;
}

function pointInRing(x: number, y: number, ring: readonly LocalPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function ellipseAxes(error: ObservationHorizontalError) {
  if (error.type === 'circle') {
    const r = Math.max(error.radius, MIN_RADIUS_M);
    return { semiMajor: r, semiMinor: r, orientationRad: 0 };
  }
  return {
    semiMajor: Math.max(error.semiMajor, MIN_RADIUS_M),
    semiMinor: Math.max(error.semiMinor, MIN_RADIUS_M),
    orientationRad: error.orientation * DEG_TO_RAD,
  };
}

function horizontalErrorRing(error: ObservationHorizontalError): LocalPoint[] {
  const { semiMajor: a, semiMinor: b, orientationRad: theta } = ellipseAxes(error);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const ring: LocalPoint[] = [];
  // Counter-clockwise in (east, north)
  for (let i = 0; i < ELLIPSE_SEGMENTS; i++) {
    const phi = (2 * Math.PI * i) / ELLIPSE_SEGMENTS;
    const major = a * Math.cos(phi);
    const minor = -b * Math.sin(phi);
    ring.push([major * sinT + minor * cosT, major * cosT - minor * sinT]);
  }
  return closeRing(ring);
}

function pointInHorizontalError(x: number, y: number, error: ObservationHorizontalError): boolean {
  const { semiMajor: a, semiMinor: b, orientationRad: theta } = ellipseAxes(error);
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const alongMajor = x * sinT + y * cosT;
  const alongMinor = x * cosT - y * sinT;
  return (alongMajor / a) ** 2 + (alongMinor / b) ** 2 <= 1 + 1e-9;
}

function simplifyGridLoop(loop: readonly [number, number][]): [number, number][] {
  if (loop.length <= 4) return [...loop];
  const open = loop.slice(0, -1);
  const kept: [number, number][] = [];
  for (let i = 0; i < open.length; i++) {
    const prev = open[(i - 1 + open.length) % open.length];
    const curr = open[i];
    const next = open[(i + 1) % open.length];
    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    if (dx1 * dy2 - dy1 * dx2 !== 0) kept.push(curr);
  }
  if (kept.length < 3) return [...loop];
  kept.push(kept[0]);
  return kept;
}

export function extractGridPolygons(
  active: ReadonlySet<string>,
  minX: number,
  minY: number,
  dx: number,
  dy: number,
  toWgs84: (point: LocalPoint) => ObservationPosition
): ObservationArea | undefined {
  if (active.size === 0) return undefined;

  type Edge = { from: [number, number]; to: [number, number]; dir: number };
  // Directions: 0=right (+x), 1=up (+y), 2=left (-x), 3=down (-y)
  const edgesByStart = new Map<string, Edge[]>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number, dir: number) => {
    const key = `${x1},${y1}`;
    const list = edgesByStart.get(key) ?? [];
    list.push({ from: [x1, y1], to: [x2, y2], dir });
    edgesByStart.set(key, list);
  };

  for (const key of active) {
    const [ix, iy] = key.split(',').map(Number);
    if (!active.has(`${ix},${iy - 1}`)) addEdge(ix, iy, ix + 1, iy, 0);
    if (!active.has(`${ix + 1},${iy}`)) addEdge(ix + 1, iy, ix + 1, iy + 1, 1);
    if (!active.has(`${ix},${iy + 1}`)) addEdge(ix + 1, iy + 1, ix, iy + 1, 2);
    if (!active.has(`${ix - 1},${iy}`)) addEdge(ix, iy + 1, ix, iy, 3);
  }

  const loops: LocalPoint[][] = [];
  while (edgesByStart.size > 0) {
    const firstKey = edgesByStart.keys().next().value;
    if (firstKey === undefined) break;
    const startEdges = edgesByStart.get(firstKey)!;
    let current = startEdges.pop()!;
    if (startEdges.length === 0) edgesByStart.delete(firstKey);

    const gridLoop: [number, number][] = [current.from];
    const startKey = firstKey;

    for (;;) {
      gridLoop.push(current.to);
      const nextKey = `${current.to[0]},${current.to[1]}`;
      if (nextKey === startKey) break;
      const candidates = edgesByStart.get(nextKey);
      if (!candidates || candidates.length === 0) break;
      // On degree-4 touch vertices, turn right (dir - 1) to keep loops non-crossing.
      let pick = 0;
      if (candidates.length > 1) {
        const preferred = (current.dir + 3) % 4;
        const idx = candidates.findIndex(edge => edge.dir === preferred);
        if (idx >= 0) pick = idx;
      }
      current = candidates.splice(pick, 1)[0];
      if (candidates.length === 0) edgesByStart.delete(nextKey);
    }

    const simplified = simplifyGridLoop(gridLoop);
    if (simplified.length >= 4) {
      loops.push(simplified.map(([gx, gy]) => [minX + gx * dx, minY + gy * dy]));
    }
  }

  const outers: { ring: LocalPoint[]; area: number; holes: LocalPoint[][] }[] = [];
  const holes: LocalPoint[][] = [];
  for (const loop of loops) {
    const area = signedArea(loop);
    if (area > 0) outers.push({ ring: loop, area, holes: [] });
    else if (area < 0) holes.push(loop);
  }
  if (outers.length === 0) return undefined;

  for (const hole of holes) {
    const [hx, hy] = hole[0];
    let owner: (typeof outers)[number] | undefined;
    for (const candidate of outers) {
      if (pointInRing(hx, hy, candidate.ring) && (!owner || candidate.area < owner.area)) {
        owner = candidate;
      }
    }
    if (owner) owner.holes.push(hole);
  }

  const polygons: ObservationLinearRing[][] = outers.map(outer => [
    outer.ring.map(toWgs84),
    ...outer.holes.map(hole => hole.map(toWgs84)),
  ]);

  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons };
}

export async function safeLookupHeights(
  points: readonly { latitude: number; longitude: number }[],
  lookupHeights: HeightLookup
): Promise<readonly ({ height: number } | undefined)[]> {
  try {
    return await lookupHeights(points);
  } catch {
    return points.map(() => undefined);
  }
}

async function narrowToAltitudeBand(
  ring: LocalPoint[],
  contains: (x: number, y: number) => boolean,
  low: number,
  high: number,
  toWgs84: (point: LocalPoint) => ObservationPosition,
  lookupHeights: HeightLookup
): Promise<ObservationArea | undefined> {
  const unclipped: ObservationArea = {
    type: 'Polygon',
    coordinates: [(signedArea(ring) < 0 ? [...ring].reverse() : ring).map(toWgs84)],
  };

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  if (width <= MIN_RADIUS_M * 2.5 && height <= MIN_RADIUS_M * 2.5) {
    const [lon, lat] = toWgs84([(minX + maxX) / 2, (minY + maxY) / 2]);
    const [sample] = await safeLookupHeights([{ latitude: lat, longitude: lon }], lookupHeights);
    if (!sample) return unclipped;
    return sample.height >= low && sample.height <= high ? unclipped : undefined;
  }

  const dx = width / GRID_STEPS;
  const dy = height / GRID_STEPS;
  const cells: { ix: number; iy: number; latitude: number; longitude: number }[] = [];

  for (let iy = 0; iy < GRID_STEPS; iy++) {
    const cy = minY + (iy + 0.5) * dy;
    for (let ix = 0; ix < GRID_STEPS; ix++) {
      const cx = minX + (ix + 0.5) * dx;
      if (!contains(cx, cy)) continue;
      const [longitude, latitude] = toWgs84([cx, cy]);
      cells.push({ ix, iy, latitude, longitude });
    }
  }

  if (cells.length === 0) {
    // Very skinny polygon that missed cell centres: sample its vertices directly.
    const vertexPoints = ring.slice(0, -1).map(point => {
      const [longitude, latitude] = toWgs84(point);
      return { latitude, longitude };
    });
    const samples = await safeLookupHeights(vertexPoints, lookupHeights);
    if (samples.every(sample => sample === undefined)) return unclipped;
    return samples.some(sample => sample !== undefined && sample.height >= low && sample.height <= high)
      ? unclipped : undefined;
  }

  const samples = await safeLookupHeights(cells, lookupHeights);
  if (samples.every(sample => sample === undefined)) return unclipped;

  const active = new Set<string>();
  for (let i = 0; i < cells.length; i++) {
    const sample = samples[i];
    if (sample !== undefined && sample.height >= low && sample.height <= high) {
      active.add(`${cells[i].ix},${cells[i].iy}`);
    }
  }

  if (active.size === 0) return undefined;
  if (active.size === cells.length) return unclipped;

  return extractGridPolygons(active, minX, minY, dx, dy, toWgs84);
}

export async function computeObservationArea(
  measurement: ObservationMeasurement,
  lookupHeights: HeightLookup
): Promise<ObservationArea | undefined> {
  if (measurement.type === 'range' || measurement.type === 'bearing-range') {
    return computeRangeArea(measurement, lookupHeights);
  }
  if (measurement.type === 'bearing') {
    return bearingArea(measurement, lookupHeights);
  }

  if (measurement.type === 'point') {
    const projection = localProjection(measurement.latitude, measurement.longitude);
    const ring = horizontalErrorRing(measurement.horizontalError);
    if (!measurement.altitude) {
      return { type: 'Polygon', coordinates: [ring.map(projection.toWgs84)] };
    }
    const low = measurement.altitude.value - measurement.altitude.error;
    const high = measurement.altitude.value + measurement.altitude.error;
    return narrowToAltitudeBand(
      ring,
      (x, y) => pointInHorizontalError(x, y, measurement.horizontalError),
      low,
      high,
      projection.toWgs84,
      lookupHeights
    );
  }

  if (measurement.type === 'area') {
    const origin = measurement.corners[0];
    const projection = localProjection(origin.latitude, origin.longitude);
    const ring = closeRing(measurement.corners.map(corner => projection.toLocal(corner.latitude, corner.longitude)));
    const ccw = signedArea(ring) < 0 ? [...ring].reverse() : ring;
    if (!measurement.altitudeBand) {
      return { type: 'Polygon', coordinates: [ccw.map(projection.toWgs84)] };
    }
    const low = Math.min(measurement.altitudeBand.bottom, measurement.altitudeBand.top);
    const high = Math.max(measurement.altitudeBand.bottom, measurement.altitudeBand.top);
    return narrowToAltitudeBand(
      ccw,
      (x, y) => pointInRing(x, y, ccw),
      low,
      high,
      projection.toWgs84,
      lookupHeights
    );
  }

  return undefined;
}
