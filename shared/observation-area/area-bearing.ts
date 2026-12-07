import type { ObservationArea, ObservationMeasurement } from '@atlas/protocol';
import {
  closeRing,
  ellipseAxes,
  localProjection,
  polygonsToGeoJson,
  safeLookupHeights,
  type HeightLookup,
  type LocalPoint,
} from './area-geometry.ts';
import { DEG_TO_RAD } from '../geodesy.ts';

const MAX_DISTANCE = 50_000;
const NEAR_DISTANCE = 5_000;
const NEAR_SPACING = 25;
const FAR_SPACING = 35;
const MIN_WIDTH = 0.01;

// Step spacing stays at most 35 m out to 50 km so narrow ridges cannot slip
// between terrain samples along a ray (D306).
const DISTANCES: readonly number[] = (() => {
  const distances: number[] = [];
  for (let d = 0; d < NEAR_DISTANCE; d += NEAR_SPACING) distances.push(d);
  for (let d = NEAR_DISTANCE; d < MAX_DISTANCE; d += FAR_SPACING) distances.push(d);
  distances.push(MAX_DISTANCE);
  return distances;
})();

type Bearing = Extract<ObservationMeasurement, { type: 'bearing' }>;
type Sample = Awaited<ReturnType<HeightLookup>>[number];

function trace(samples: readonly Sample[], altitude: number, slope: number) {
  let previous: number | undefined;
  let previousDistance = 0;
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
      const step = distance - previousDistance;
      const hit = previous === undefined ? distance : distance - step * (-clearance / (previous - clearance));
      return { hit, lastVisible: hit };
    }
    if (distance === 0) {
      previous = clearance;
      previousDistance = 0;
      continue;
    }
    const terrainSlope = (sample.height - altitude) / distance;
    if (terrainSlope > highestSlope) {
      highestSlope = terrainSlope;
      lastVisible = distance;
    }
    previous = clearance;
    previousDistance = distance;
  }
  return { hit: undefined, lastVisible };
}

function groundSpan(samples: readonly Sample[], { observer, elevation }: Bearing) {
  const { value, error } = observer.altitude;
  const low = elevation ? Math.max(-90, elevation.value - elevation.error) : 0;
  const high = elevation ? Math.min(90, elevation.value + elevation.error) : 0;
  const near = elevation ? trace(samples, value - error, Math.tan(low * DEG_TO_RAD)).hit : 0;
  if (near === undefined || near === MAX_DISTANCE) return undefined;
  const far = trace(samples, value + error, Math.tan(high * DEG_TO_RAD));
  // A skyward edge may miss the ground while shallower rays still hit visible terrain.
  const end = far.hit ?? (high > 0 ? far.lastVisible : MAX_DISTANCE);
  return { near, far: Math.min(MAX_DISTANCE, Math.max(near + MIN_WIDTH, end)) };
}

// Sample the nominal observer position plus the four extreme points of the
// observer's horizontal error ellipse so terrain hits from any plausible
// observer location are accounted for (#132, D309).
function observerOrigins(error: Bearing['observer']['horizontalError']): LocalPoint[] {
  const { semiMajor, semiMinor, orientationRad } = ellipseAxes(error);
  const origins: LocalPoint[] = [[0, 0]];
  const sin = Math.sin(orientationRad);
  const cos = Math.cos(orientationRad);
  if (semiMajor > 0) {
    origins.push([semiMajor * sin, semiMajor * cos], [-semiMajor * sin, -semiMajor * cos]);
  }
  if (semiMinor > 0) {
    origins.push([semiMinor * cos, -semiMinor * sin], [-semiMinor * cos, semiMinor * sin]);
  }
  return origins;
}

// Offset the ring in coordinates where the observer's error ellipse is a unit circle.
function widen(ring: LocalPoint[], error: Bearing['observer']['horizontalError']): LocalPoint[] {
  const { semiMajor, semiMinor, orientationRad } = ellipseAxes(error);
  if (semiMajor <= 0 || semiMinor <= 0) return ring;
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

// max-lines: 86
export async function bearingArea(measurement: Bearing, lookupHeights: HeightLookup): Promise<ObservationArea | undefined> {
  const { observer, azimuth, elevation } = measurement;
  const projection = localProjection(observer.latitude, observer.longitude);
  const error = Math.min(180, Math.max(1e-6, azimuth.error));
  const steps = 2 * Math.ceil(error / 2);
  const directions = Array.from({ length: steps + 1 }, (_, index) => {
    const azimuthRad = (azimuth.value + error * (2 * index / steps - 1)) * DEG_TO_RAD;
    return [Math.sin(azimuthRad), Math.cos(azimuthRad)] as const;
  });
  const origins = observerOrigins(observer.horizontalError);

  const points = directions.flatMap(([east, north]) =>
    origins.flatMap(([ox, oy]) =>
      DISTANCES.map(distance => {
        const [longitude, latitude] = projection.toWgs84([ox + distance * east, oy + distance * north]);
        return { longitude, latitude };
      })
    )
  );
  const samples = await safeLookupHeights(points, lookupHeights);
  const offline = !samples.some(Boolean);

  type RaySpan = { near: LocalPoint; far: LocalPoint; atOrigin: boolean } | undefined;
  let spans: RaySpan[];

  if (offline) {
    // Offline fallback omits terrain clipping (D308) and caps at 50 km (D306).
    if (elevation && elevation.value - elevation.error > 0) return undefined;
    spans = directions.map(([east, north]) => ({
      near: [0, 0],
      far: [MAX_DISTANCE * east, MAX_DISTANCE * north],
      atOrigin: true,
    }));
  } else {
    const perOrigin = DISTANCES.length;
    const perRay = origins.length * perOrigin;
    spans = directions.map(([east, north], rayIndex) => {
      let minNear = Infinity;
      let maxFar = -Infinity;
      for (let originIndex = 0; originIndex < origins.length; originIndex++) {
        const start = rayIndex * perRay + originIndex * perOrigin;
        const span = groundSpan(samples.slice(start, start + perOrigin), measurement);
        if (!span) continue;
        if (span.near < minNear) minNear = span.near;
        if (span.far > maxFar) maxFar = span.far;
      }
      if (minNear === Infinity) return undefined;
      return {
        near: [minNear * east, minNear * north],
        far: [maxFar * east, maxFar * north],
        atOrigin: minNear === 0,
      };
    });
  }

  const localPolygons: LocalPoint[][][] = [];
  const addStrip = (strip: NonNullable<RaySpan>[]) => {
    if (strip.length < 2) return;
    const inner = strip.filter((point, index) => !(point.atOrigin && strip[index - 1]?.atOrigin));
    const ring = [...strip.map(point => point.far).reverse(), ...inner.map(point => point.near)];
    const outer = closeRing(widen(ring, observer.horizontalError));
    if (outer.length >= 4) localPolygons.push([outer]);
  };
  // A complete sweep has no radial edges. Preserve the inner hole when present.
  if (error === 180 && spans.every(span => span !== undefined)) {
    const circle = spans.slice(0, -1);
    const outer = closeRing(widen(circle.map(point => point.far).reverse(), observer.horizontalError));
    const inner = circle.filter(point => !point.atOrigin);
    if (outer.length >= 4) {
      const hole = inner.length === circle.length ? closeRing(inner.map(point => point.near)) : [];
      localPolygons.push(hole.length >= 4 ? [outer, hole] : [outer]);
    }
  } else {
    const gap = error === 180 ? spans.indexOf(undefined) : -1;
    const sweep = gap < 0 ? spans : [...spans.slice(gap + 1, -1), ...spans.slice(0, gap)];
    let strip: NonNullable<RaySpan>[] = [];
    for (const span of [...sweep, undefined]) {
      if (span) strip.push(span);
      else {
        addStrip(strip);
        strip = [];
      }
    }
  }
  return polygonsToGeoJson(localPolygons, projection);
}
