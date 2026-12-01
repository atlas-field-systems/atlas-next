import type { ObservationArea, ObservationLinearRing, ObservationMeasurement } from '@atlas/protocol';
import { closeRing, ellipseAxes, localProjection, safeLookupHeights, type HeightLookup, type LocalPoint } from './area.ts';

const MAX_DISTANCE = 50_000;
// Interpolate contacts between terrain samples along each ray.
const SAMPLE_SPACING = 100;
const RADIANS = Math.PI / 180;
const MIN_WIDTH = 0.01;
const DISTANCES = Array.from({ length: MAX_DISTANCE / SAMPLE_SPACING + 1 }, (_, index) => index * SAMPLE_SPACING);

type Bearing = Extract<ObservationMeasurement, { type: 'bearing' }>;
type Sample = Awaited<ReturnType<HeightLookup>>[number];

function trace(samples: readonly Sample[], altitude: number, slope: number) {
  let previous: number | undefined;
  let highestSlope = -Infinity;
  let lastVisible = 0;
  for (const [index, distance] of DISTANCES.entries()) {
    const sample = samples[index];
    if (!sample) {
      previous = undefined;
      continue;
    }
    const clearance = altitude + distance * slope - sample.height;
    if (clearance <= 0) {
      const hit = previous === undefined ? distance : distance - SAMPLE_SPACING * (-clearance / (previous - clearance));
      return { hit, lastVisible: hit };
    }
    if (distance === 0) {
      previous = clearance;
      continue;
    }
    const terrainSlope = (sample.height - altitude) / distance;
    if (terrainSlope > highestSlope) {
      highestSlope = terrainSlope;
      lastVisible = distance;
    }
    previous = clearance;
  }
  return { hit: undefined, lastVisible };
}

function groundSpan(samples: readonly Sample[], { observer, elevation }: Bearing) {
  const { value, error } = observer.altitude;
  const low = elevation ? Math.max(-90, elevation.value - elevation.error) : 0;
  const high = elevation ? Math.min(90, elevation.value + elevation.error) : 0;
  const near = elevation ? trace(samples, value - error, Math.tan(low * RADIANS)).hit : 0;
  if (near === undefined || near === MAX_DISTANCE) return undefined;
  const far = trace(samples, value + error, Math.tan(high * RADIANS));
  // A skyward edge may miss the ground while shallower rays still hit visible terrain.
  const end = far.hit ?? (high > 0 ? far.lastVisible : MAX_DISTANCE);
  return { near, far: Math.min(MAX_DISTANCE, Math.max(near + MIN_WIDTH, end)) };
}

// Offset the ring in coordinates where the observer's error ellipse is a unit circle.
function widen(ring: LocalPoint[], error: Bearing['observer']['horizontalError']): LocalPoint[] {
  const { semiMajor, semiMinor, orientationRad } = ellipseAxes(error);
  const sin = Math.sin(orientationRad);
  const cos = Math.cos(orientationRad);
  const scaled = ring.map(([east, north]) => [
    (east * cos - north * sin) / semiMinor,
    (east * sin + north * cos) / semiMajor,
  ]);

  return scaled.flatMap(([x, y], index): LocalPoint[] => {
    const [px, py] = scaled[(index - 1 + scaled.length) % scaled.length];
    const [nx, ny] = scaled[(index + 1) % scaled.length];
    const start = Math.atan2(px - x, y - py);
    const end = Math.atan2(x - nx, ny - y);
    const turn = ((end - start + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const steps = turn > 0 ? Math.ceil(turn / (Math.PI / 12)) : 0;
    return Array.from({ length: steps + 1 }, (_, step): LocalPoint => {
      const angle = start + turn * (steps ? step / steps : 0.5);
      const scale = steps ? 1 : 1 / Math.max(0.5, Math.cos(turn / 2));
      const minor = (x + Math.cos(angle) * scale) * semiMinor;
      const major = (y + Math.sin(angle) * scale) * semiMajor;
      return [minor * cos + major * sin, major * cos - minor * sin];
    });
  });
}

export async function bearingArea(measurement: Bearing, lookupHeights: HeightLookup): Promise<ObservationArea | undefined> {
  const { observer, azimuth } = measurement;
  const { toWgs84 } = localProjection(observer.latitude, observer.longitude);
  const error = Math.min(180, Math.max(1e-6, azimuth.error));
  const steps = 2 * Math.ceil(error / 2);
  const pointAlong = Array.from({ length: steps + 1 }, (_, index) => {
    const azimuthRad = (azimuth.value + error * (2 * index / steps - 1)) * RADIANS;
    const east = Math.sin(azimuthRad);
    const north = Math.cos(azimuthRad);
    return (distance: number): LocalPoint => [distance * east, distance * north];
  });
  const points = pointAlong.flatMap(at => DISTANCES.map(distance => {
    const [longitude, latitude] = toWgs84(at(distance));
    return { longitude, latitude };
  }));
  const samples = await safeLookupHeights(points, lookupHeights);
  const offline = !samples.some(Boolean);
  const flat = offline ? DISTANCES.map(() => ({ height: 0 })) : [];
  const spans = pointAlong.map((at, index) => {
    const span = groundSpan(offline ? flat : samples.slice(index * DISTANCES.length, (index + 1) * DISTANCES.length), measurement);
    return span && { near: at(span.near), far: at(span.far), atOrigin: span.near === 0 };
  });

  const polygons: ObservationLinearRing[][] = [];
  const addStrip = (strip: NonNullable<(typeof spans)[number]>[]) => {
    if (strip.length < 2) return;
    const inner = strip.filter((point, index) => !(point.atOrigin && strip[index - 1]?.atOrigin));
    const ring = [...strip.map(point => point.far).reverse(), ...inner.map(point => point.near)];
    polygons.push([closeRing(widen(ring, observer.horizontalError)).map(toWgs84)]);
  };
  // A complete sweep has no radial edges. Preserve the inner hole when present.
  if (error === 180 && spans.every(span => span !== undefined)) {
    const circle = spans.slice(0, -1);
    const outer = closeRing(widen(circle.map(point => point.far).reverse(), observer.horizontalError)).map(toWgs84);
    const inner = circle.filter(point => !point.atOrigin);
    polygons.push(inner.length === circle.length
      ? [outer, closeRing(inner.map(point => point.near)).map(toWgs84)]
      : [outer]);
  } else {
    const gap = error === 180 ? spans.indexOf(undefined) : -1;
    const sweep = gap < 0 ? spans : [...spans.slice(gap + 1, -1), ...spans.slice(0, gap)];
    let strip: NonNullable<(typeof spans)[number]>[] = [];
    for (const span of [...sweep, undefined]) {
      if (span) strip.push(span);
      else {
        addStrip(strip);
        strip = [];
      }
    }
  }
  if (!polygons.length) return undefined;
  return polygons.length === 1
    ? { type: 'Polygon', coordinates: polygons[0] }
    : { type: 'MultiPolygon', coordinates: polygons };
}
