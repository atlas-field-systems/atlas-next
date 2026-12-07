import type { ObservationMeasurement } from '@atlas/protocol';
import { ellipseAxes, extractGridPolygons, localProjection, safeLookupHeights, type HeightLookup } from './area-geometry.ts';
import { DEG_TO_RAD } from '../geodesy.ts';

type RangeMeasurement = Extract<ObservationMeasurement, { type: 'range' | 'bearing-range' }>;
type Interval = { low: number; high: number };

const HALF_TURN = Math.PI;
const VERTICAL = HALF_TURN / 2;
const GRID_STEPS = 48;
const MIN_CELL_METRES = 0.01;

function groundDistance(range: number, height: number): number {
  return Math.sqrt(Math.max(0, range - height)) * Math.sqrt(range + height);
}

function clamp(value: number, { low, high }: Interval): number {
  return Math.max(low, Math.min(high, value));
}

// A horizontal terrain slice cuts the slant-range shell and elevation wedge.
// Treat upward and downward elevations separately so height is nonnegative.
function groundSlice(range: Interval, elevation: Interval, height: Interval): Interval | undefined {
  const low = Math.max(height.low, range.low * Math.sin(elevation.low));
  const high = Math.min(height.high, range.high * Math.sin(elevation.high));
  if (low > high || elevation.low > elevation.high) return undefined;

  const closest = clamp(range.low * Math.sin(elevation.high), { low, high });
  const farthest = clamp(range.high * Math.sin(elevation.low), { low, high });
  return {
    low: Math.max(groundDistance(range.low, closest),
      elevation.high === 0 ? 0 : closest / Math.tan(elevation.high)),
    high: Math.min(groundDistance(range.high, farthest),
      elevation.low === 0 ? Infinity : farthest / Math.tan(elevation.low)),
  };
}

function groundAtHeight(range: Interval, elevation: Interval, height: Interval): Interval[] {
  return [
    groundSlice(range, { low: Math.max(0, elevation.low), high: elevation.high }, height),
    groundSlice(range, { low: Math.max(0, -elevation.high), high: -elevation.low },
      { low: -height.high, high: -height.low }),
  ].filter(slice => slice !== undefined);
}

function angleDifference(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

// max-lines: 82
export async function computeRangeArea(measurement: RangeMeasurement, lookupHeights: HeightLookup) {
  const { observer } = measurement;
  const bearing = measurement.type === 'bearing-range' ? measurement : undefined;
  const azimuth = (bearing?.azimuth.value ?? 0) * DEG_TO_RAD;
  const azimuthError = Math.min(HALF_TURN, (bearing?.azimuth.error ?? 180) * DEG_TO_RAD);
  const range = {
    low: Math.max(0, measurement.range.value - measurement.range.error),
    high: measurement.range.value + measurement.range.error,
  };
  const elevation = bearing?.elevation ? {
    low: Math.max(-VERTICAL, (bearing.elevation.value - bearing.elevation.error) * DEG_TO_RAD),
    high: Math.min(VERTICAL, (bearing.elevation.value + bearing.elevation.error) * DEG_TO_RAD),
  } : { low: -VERTICAL, high: VERTICAL };

  const projection = localProjection(observer.latitude, observer.longitude);
  const { semiMajor, semiMinor, orientationRad } = ellipseAxes(observer.horizontalError);
  const support = (angle: number) => Math.hypot(
    semiMajor * Math.cos(angle - orientationRad), semiMinor * Math.sin(angle - orientationRad),
  );
  const atHeight = (low: number, high: number) => groundAtHeight(range, elevation, {
    low: low - observer.altitude.value - observer.altitude.error,
    high: high - observer.altitude.value + observer.altitude.error,
  });

  const projected = {
    low: range.low * Math.cos(Math.max(Math.abs(elevation.low), Math.abs(elevation.high))),
    high: range.high * Math.cos(clamp(0, elevation)),
  };
  const angles = [azimuth - azimuthError, azimuth + azimuthError,
    ...[0, VERTICAL, HALF_TURN, -VERTICAL].filter(angle => angleDifference(angle, azimuth) <= azimuthError)];
  const east = angles.flatMap(angle => [projected.low * Math.sin(angle), projected.high * Math.sin(angle)]);
  const north = angles.flatMap(angle => [projected.low * Math.cos(angle), projected.high * Math.cos(angle)]);
  const minX = Math.min(...east) - support(VERTICAL);
  const minY = Math.min(...north) - support(0);
  const maxX = Math.max(...east) + support(VERTICAL);
  const maxY = Math.max(...north) + support(0);
  const dx = Math.max(MIN_CELL_METRES, maxX - minX) / GRID_STEPS;
  const dy = Math.max(MIN_CELL_METRES, maxY - minY) / GRID_STEPS;

  // Share terrain samples between adjacent cells. The height span lets narrow
  // measurement bands intersect the slope between sampled vertices.
  const stride = GRID_STEPS + 1;
  const vertices = Array.from({ length: stride ** 2 }, (_, index) => {
    const point = [minX + (index % stride) * dx, minY + Math.floor(index / stride) * dy] satisfies [number, number];
    const [longitude, latitude] = projection.toWgs84(point);
    return { longitude, latitude };
  });
  const heights = await safeLookupHeights(vertices, lookupHeights);
  const offline = heights.every(height => height === undefined);
  // Without terrain, ground may lie anywhere from the WGS84 zero plane up to the
  // observer, so a short range from a high observer still has a flat-ground area (D308).
  // Use the reported elevation projection when the angle is known.
  const flat = bearing?.elevation ? [projected] : atHeight(Math.min(0, observer.altitude.value), Math.max(0, observer.altitude.value));
  const active = new Set<string>();

  for (let index = 0; index < GRID_STEPS ** 2; index++) {
    const ix = index % GRID_STEPS;
    const iy = Math.floor(index / GRID_STEPS);
    const x = minX + (ix + 0.5) * dx;
    const y = minY + (iy + 0.5) * dy;
    const vertex = iy * stride + ix;
    const samples = [heights[vertex], heights[vertex + 1], heights[vertex + stride], heights[vertex + stride + 1]]
      .flatMap(sample => sample === undefined ? [] : [sample.height]);
    const slices = offline ? flat : atHeight(Math.min(...samples), Math.max(...samples));
    if (slices.length === 0) continue;

    const angle = Math.atan2(x, y);
    const distance = Math.hypot(x, y);
    // Bound observer and cell offsets along and across this cell's azimuth.
    const along = support(angle) + (dx * Math.abs(Math.sin(angle)) + dy * Math.abs(Math.cos(angle))) / 2;
    const across = support(angle + VERTICAL) + (dx * Math.abs(Math.cos(angle)) + dy * Math.abs(Math.sin(angle))) / 2;
    const nearest = Math.max(0, distance - along);
    const farthest = Math.hypot(distance + along, across);
    const angleAllowance = distance <= along ? HALF_TURN : Math.atan2(across, nearest);
    if (angleDifference(angle, azimuth) <= azimuthError + angleAllowance
      && slices.some(slice => slice.low <= farthest && slice.high >= nearest)) {
      active.add(`${ix},${iy}`);
    }
  }

  return extractGridPolygons(active, minX, minY, dx, dy, projection);
}
