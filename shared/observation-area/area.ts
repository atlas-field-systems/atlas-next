import type { ObservationArea, ObservationHorizontalError, ObservationMeasurement } from '@atlas/protocol';
import { bearingArea } from './area-bearing.ts';
import {
  closeRing,
  ellipseAxes,
  extractGridPolygons,
  localProjection,
  pointInRing,
  polygonsToGeoJson,
  safeLookupHeights,
  signedArea,
  type HeightLookup,
  type LocalPoint,
  type LocalProjection,
} from './area-geometry.ts';
import { computeRangeArea } from './area-range.ts';

export type { HeightLookup } from './area-geometry.ts';

const ELLIPSE_SEGMENTS = 36;
const GRID_STEPS = 24;

function horizontalErrorRing(error: ObservationHorizontalError): LocalPoint[] | undefined {
  const { semiMajor: a, semiMinor: b, orientationRad: theta } = ellipseAxes(error);
  if (a <= 0 || b <= 0) return undefined;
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
  const closed = closeRing(ring);
  return closed.length >= 4 ? closed : undefined;
}

function pointInHorizontalError(x: number, y: number, error: ObservationHorizontalError): boolean {
  const { semiMajor: a, semiMinor: b, orientationRad: theta } = ellipseAxes(error);
  if (a <= 0 || b <= 0) return false;
  const sinT = Math.sin(theta);
  const cosT = Math.cos(theta);
  const alongMajor = x * sinT + y * cosT;
  const alongMinor = x * cosT - y * sinT;
  return (alongMajor / a) ** 2 + (alongMinor / b) ** 2 <= 1 + 1e-9;
}

async function narrowToAltitudeBand(
  ring: LocalPoint[],
  contains: (x: number, y: number) => boolean,
  low: number,
  high: number,
  projection: LocalProjection,
  lookupHeights: HeightLookup
): Promise<ObservationArea | undefined> {
  const ccw = signedArea(ring) < 0 ? [...ring].reverse() : ring;
  const unclipped = polygonsToGeoJson([[ccw]], projection);
  if (!unclipped) return undefined;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ccw) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const dx = width / GRID_STEPS;
  const dy = height / GRID_STEPS;
  if (dx <= 0 || dy <= 0) return undefined;

  // Sample shared grid corners so narrow altitude bands on slopes are not lost
  // between cell centres (D261).
  const stride = GRID_STEPS + 1;
  const vertices = Array.from({ length: stride ** 2 }, (_, index) => {
    const ix = index % stride;
    const iy = Math.floor(index / stride);
    const [longitude, latitude] = projection.toWgs84([minX + ix * dx, minY + iy * dy]);
    return { latitude, longitude };
  });

  const samples = await safeLookupHeights(vertices, lookupHeights);
  if (samples.every(sample => sample === undefined)) return unclipped;

  let insideCount = 0;
  const active = new Set<string>();
  for (let iy = 0; iy < GRID_STEPS; iy++) {
    const cy = minY + (iy + 0.5) * dy;
    for (let ix = 0; ix < GRID_STEPS; ix++) {
      const cx = minX + (ix + 0.5) * dx;
      if (!contains(cx, cy)) continue;
      insideCount++;
      const vertex = iy * stride + ix;
      const cornerHeights = [
        samples[vertex],
        samples[vertex + 1],
        samples[vertex + stride],
        samples[vertex + stride + 1],
      ].flatMap(sample => sample === undefined ? [] : [sample.height]);
      if (cornerHeights.length === 0) continue;
      const cellMin = Math.min(...cornerHeights);
      const cellMax = Math.max(...cornerHeights);
      if (cellMin <= high && cellMax >= low) active.add(`${ix},${iy}`);
    }
  }

  if (insideCount === 0) {
    // Very skinny polygon that missed cell centres: sample its vertices directly.
    const vertexPoints = ccw.slice(0, -1).map(point => {
      const [longitude, latitude] = projection.toWgs84(point);
      return { latitude, longitude };
    });
    const vertexSamples = await safeLookupHeights(vertexPoints, lookupHeights);
    if (vertexSamples.every(sample => sample === undefined)) return unclipped;
    const heights = vertexSamples.flatMap(sample => sample === undefined ? [] : [sample.height]);
    return heights.length > 0 && Math.min(...heights) <= high && Math.max(...heights) >= low
      ? unclipped : undefined;
  }

  if (active.size === 0) return undefined;
  if (active.size === insideCount) return unclipped;

  return extractGridPolygons(active, minX, minY, dx, dy, projection);
}

type AreaMeasurement = Extract<ObservationMeasurement, { type: 'area' }>;

export function computeCornerArea(corners: AreaMeasurement['corners']): ObservationArea | undefined;
export function computeCornerArea(corners: AreaMeasurement['corners'], altitudeBand: AreaMeasurement['altitudeBand'],
  lookupHeights: HeightLookup): ObservationArea | undefined | Promise<ObservationArea | undefined>;
export function computeCornerArea(corners: AreaMeasurement['corners'], altitudeBand?: AreaMeasurement['altitudeBand'],
  lookupHeights?: HeightLookup) {
  const origin = corners[0];
  const projection = localProjection(origin.latitude, origin.longitude);
  const ring = closeRing(corners.map(corner => projection.toLocal(corner.latitude, corner.longitude)));
  const area = signedArea(ring);
  if (ring.length < 4 || Math.abs(area) <= 1e-12) return undefined;
  const ccw = area < 0 ? [...ring].reverse() : ring;
  if (!altitudeBand || !lookupHeights) {
    return polygonsToGeoJson([[ccw]], projection);
  }
  const low = Math.min(altitudeBand.bottom, altitudeBand.top);
  const high = Math.max(altitudeBand.bottom, altitudeBand.top);
  return narrowToAltitudeBand(
    ccw,
    (x, y) => pointInRing(x, y, ccw),
    low,
    high,
    projection,
    lookupHeights
  );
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
    if (!ring) return undefined;
    if (!measurement.altitude) {
      return polygonsToGeoJson([[ring]], projection);
    }
    const low = measurement.altitude.value - measurement.altitude.error;
    const high = measurement.altitude.value + measurement.altitude.error;
    return narrowToAltitudeBand(
      ring,
      (x, y) => pointInHorizontalError(x, y, measurement.horizontalError),
      low,
      high,
      projection,
      lookupHeights
    );
  }

  return computeCornerArea(measurement.corners, measurement.altitudeBand, lookupHeights);
}
