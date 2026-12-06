import type { ObservationMeasurement } from '@atlas/protocol';
import { DEG_TO_RAD, MEAN_EARTH_RADIUS_M, RAD_TO_DEG } from '../geodesy.ts';
import { closeRing, localProjection, pointInRing, signedArea, wrapLongitude, type LocalPoint } from './area-geometry.ts';

type MarkerPosition = Pick<Extract<ObservationMeasurement, { type: 'point' }>, 'longitude' | 'latitude'>;

// Allow for floating-point error in the local projection and its inverse.
const EDGE_TOLERANCE_M = 1e-7;

function strictlyInside([x, y]: LocalPoint, ring: readonly LocalPoint[]): boolean {
  return pointInRing(x, y, ring) && !ring.slice(1).some(([bx, by], index) => {
    const [ax, ay] = ring[index];
    const dx = bx - ax, dy = by - ay;
    const length = Math.hypot(dx, dy);
    const unitX = dx / length, unitY = dy / length;
    const offsetX = x - ax, offsetY = y - ay;
    const alongEdge = Math.max(0, Math.min(length, offsetX * unitX + offsetY * unitY));
    return Math.hypot(offsetX - alongEdge * unitX, offsetY - alongEdge * unitY) <= EDGE_TOLERANCE_M;
  });
}

function widestInteriorSpan(ring: readonly LocalPoint[], y: number): LocalPoint | undefined {
  const crossings: number[] = [];
  for (let index = 1; index < ring.length; index++) {
    const [ax, ay] = ring[index - 1];
    const [bx, by] = ring[index];
    if ((ay > y) !== (by > y)) crossings.push(ax + (bx - ax) * (y - ay) / (by - ay));
  }
  crossings.sort((a, b) => a - b);

  let widest = 0;
  let point: LocalPoint | undefined;
  for (let index = 0; index + 1 < crossings.length; index += 2) {
    const left = crossings[index], right = crossings[index + 1];
    const width = right - left;
    if (width > widest) {
      widest = width;
      point = [left + width / 2, y];
    }
  }
  return point;
}

function areaMarkerPosition(corners: readonly MarkerPosition[]): MarkerPosition {
  const origin = corners[0];
  const projection = localProjection(origin.latitude, origin.longitude);
  const ring = closeRing(corners.map(({ latitude, longitude }) => projection.toLocal(latitude, longitude)));
  if (ring.length === 0) return origin;

  let xMoment = 0;
  let yMoment = 0;
  let south = 0;
  let north = 0;
  for (let index = 1; index < ring.length; index++) {
    const [ax, ay] = ring[index - 1];
    const [bx, by] = ring[index];
    const cross = ax * by - bx * ay;
    xMoment += (ax + bx) * cross;
    yMoment += (ay + by) * cross;
    south = Math.min(south, ay);
    north = Math.max(north, ay);
  }

  const area = signedArea(ring);
  const toPosition = (point: LocalPoint): MarkerPosition => {
    const [longitude, latitude] = projection.toWgs84(point);
    return { longitude, latitude };
  };

  // Concavity and cancellation between self-crossing lobes can put the centroid outside.
  const middleY = (south + north) / 2;
  const centroidY = area ? yMoment / (6 * area) : middleY;
  const scanY = centroidY > south && centroidY < north ? centroidY : middleY;
  if (area) {
    const preferred: LocalPoint = [xMoment / (6 * area), scanY];
    if (strictlyInside(preferred, ring)) return toPosition(preferred);
  }
  const span = widestInteriorSpan(ring, scanY);
  if (span && strictlyInside(span, ring)) return toPosition(span);

  // If the scan hit a crossing, look between vertex northings. Two rows in
  // each band avoid a crossing that pinches off an otherwise open span.
  const northings = [...new Set(ring.map(([, northing]) => northing))].sort((a, b) => a - b);
  for (let index = 1; index < northings.length; index++) {
    const low = northings[index - 1], high = northings[index];
    for (const fraction of [1 / 3, 2 / 3]) {
      const point = widestInteriorSpan(ring, low + (high - low) * fraction);
      if (point && strictlyInside(point, ring)) return toPosition(point);
    }
  }

  // A degenerate ring has no interior.
  return origin;
}

export function observationMarkerPosition(measurement: ObservationMeasurement): MarkerPosition {
  if (measurement.type === 'area') return areaMarkerPosition(measurement.corners);
  if (measurement.type === 'point') {
    const { longitude, latitude } = measurement;
    return { longitude, latitude };
  }

  const { longitude, latitude } = measurement.observer;
  if (measurement.type !== 'bearing-range' || measurement.azimuth.error >= 180 || Math.abs(latitude) === 90) {
    return { longitude, latitude };
  }

  const { azimuth, elevation, range } = measurement;
  const distance = range.value * Math.cos((elevation?.value ?? 0) * DEG_TO_RAD);
  if (distance === 0) return { longitude, latitude };

  // The nominal marker follows the great circle for the horizontal part of the range (D260).
  const angularDistance = distance / MEAN_EARTH_RADIUS_M;
  const bearing = azimuth.value * DEG_TO_RAD;
  const originLatitude = latitude * DEG_TO_RAD;
  const sinLatitude = Math.sin(originLatitude);
  const cosLatitude = Math.cos(originLatitude);
  const sinDistance = Math.sin(angularDistance);
  const cosDistance = Math.cos(angularDistance);
  const sinDestinationLatitude = sinLatitude * cosDistance + cosLatitude * sinDistance * Math.cos(bearing);
  const destinationLatitude = Math.asin(Math.max(-1, Math.min(1, sinDestinationLatitude)));
  const longitudeOffset = Math.atan2(Math.sin(bearing) * sinDistance * cosLatitude,
    cosDistance - sinLatitude * Math.sin(destinationLatitude));
  return {
    longitude: wrapLongitude(longitude + longitudeOffset * RAD_TO_DEG),
    latitude: destinationLatitude * RAD_TO_DEG,
  };
}
