import { geographicDestination } from '@ridgeline/map';
import { LngLat } from 'maplibre-gl';
import type { Feature, Geometry, Point, Position } from 'geojson';
import type { Observation } from './picture';

type Measurement = Observation['payload']['measurement'];
type DirectionalMeasurement = Extract<Measurement, { type: 'bearing' | 'bearing-range' }>;
type ElevationFeature = Feature<Point, {
  type: 'elevation-guide'; observationKey: string; altitude: number; opacity: number; origin?: true;
}>;

type AreaCorner = Extract<Measurement, { type: 'area' }>['corners'][number];

// Keep local geometry in the same world copy as its origin.
function longitudeNear(longitude: number, origin: number): number {
  return longitude + 360 * Math.round((origin - longitude) / 360);
}

export function areaCenter(corners: AreaCorner[]): AreaCorner {
  const origin = corners[0];
  const vertices = corners.map(point => ({
    x: longitudeNear(point.longitude, origin.longitude) - origin.longitude,
    y: point.latitude - origin.latitude
  }));
  const edges = vertices.map((start, index) => [start, vertices[(index + 1) % vertices.length]]);
  let area = 0, x = 0, y = 0;
  let south = 0, north = 0;
  for (const [a, b] of edges) {
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
    south = Math.min(south, a.y);
    north = Math.max(north, a.y);
  }
  if (!area) return origin;

  const centroidLatitude = y / (3 * area);
  // Signed areas can nearly cancel for a self-crossing ring.
  const scanLatitude = centroidLatitude > south && centroidLatitude < north
    ? centroidLatitude : (south + north) / 2;
  const centerX = x / (3 * area);
  // A concave Area's centroid can be outside. Pick the middle of its widest
  // interior span on the chosen latitude in that case.
  const intersections = edges.flatMap(([a, b]) => (a.y > scanLatitude) === (b.y > scanLatitude)
    ? [] : [a.x + (b.x - a.x) * (scanLatitude - a.y) / (b.y - a.y)]).sort((a, b) => a - b);
  let widest = -1;
  let inside = false;
  let middle = centerX;
  for (let index = 0; index + 1 < intersections.length; index += 2) {
    const left = intersections[index], right = intersections[index + 1];
    inside ||= centerX > left && centerX < right;
    if (right - left > widest) {
      widest = right - left;
      middle = (left + right) / 2;
    }
  }
  if (widest <= 0) return origin;
  const anchor = new LngLat(origin.longitude + (inside ? centerX : middle), origin.latitude + scanLatitude).wrap();
  return { longitude: anchor.lng, latitude: anchor.lat };
}

export function destination(origin: [number, number], metres: number, bearing: number): [number, number] {
  const [lon, lat] = geographicDestination(origin, metres, bearing);
  return [longitudeNear(lon, origin[0]), lat];
}

type RangedMeasurement = Extract<Measurement, { type: 'bearing-range' | 'range' }>;

/**
 * Range is the straight-line distance from the observer (D260). The map draws
 * the distance over the ground: from the elevation angle when one is reported,
 * otherwise from the observer's height above the terrain. Range, elevation and
 * observer altitude errors all widen the band (D261). With neither, the range
 * stands in for the ground distance.
 */
export function groundRange(m: RangedMeasurement, observerHeight?: number) {
  const { value, error } = m.range;
  const near = Math.max(0, value - error), far = value + error;
  const elevation = 'elevation' in m ? m.elevation : undefined;
  if (elevation) {
    const radians = (degrees: number) => Math.max(-90, Math.min(90, degrees)) * Math.PI / 180;
    const low = radians(elevation.value - elevation.error), high = radians(elevation.value + elevation.error);
    const level = low <= 0 && high >= 0 ? 1 : Math.max(Math.cos(low), Math.cos(high));
    const steep = Math.min(Math.cos(low), Math.cos(high));
    return { inner: near * steep, middle: value * Math.cos(radians(elevation.value)), outer: far * level };
  }
  if (observerHeight === undefined) return { inner: near, middle: value, outer: far };
  const height = Math.abs(observerHeight), heightError = m.observer.altitude.error;
  const across = (slant: number, drop: number) => Math.sqrt(Math.max(0, slant * slant - drop * drop));
  return {
    inner: across(near, height + heightError),
    middle: across(value, height),
    outer: across(far, Math.max(0, height - heightError))
  };
}

export function measurementGeometry(m: Exclude<Measurement, { type: 'point' | 'bearing' }>, observerHeight?: number): Geometry {
  if (m.type === 'area') {
    const origin = m.corners[0].longitude;
    const ring = m.corners.map(point => [longitudeNear(point.longitude, origin), point.latitude]);
    return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  }
  const origin: [number, number] = [m.observer.longitude, m.observer.latitude];
  const halfAngle = 'azimuth' in m ? Math.min(180, m.azimuth.error) : 180;
  const start = ('azimuth' in m ? m.azimuth.value : 0) - halfAngle;
  const { inner, outer } = groundRange(m, observerHeight);

  function at(radius: number, angle: number): Position {
    return destination(origin, radius, angle);
  }
  function arc(radius: number) {
    const steps = Math.ceil(2 * halfAngle / 4);
    const points = Array.from({ length: steps + 1 }, (_, i) => at(radius, start + 2 * halfAngle * i / steps));
    if (halfAngle === 180) points[steps] = points[0];
    return points;
  }
  if (outer === 0 || (halfAngle === 0 && inner === outer))
    return { type: 'Point', coordinates: at(outer, start) };
  if (halfAngle === 0) return { type: 'LineString', coordinates: [at(inner, start), at(outer, start)] };
  const rim = arc(outer);
  if (inner === outer) return { type: 'LineString', coordinates: rim };
  if (halfAngle === 180) return { type: 'Polygon', coordinates: [rim.reverse(), ...(inner ? [arc(inner)] : [])] };
  const ring = [...rim, ...(inner ? arc(inner).reverse() : [origin]), rim[0]];
  return { type: 'Polygon', coordinates: [ring.reverse()] };
}

export function elevationGeometry(measurement: DirectionalMeasurement, {
  altitude, metresPerPixel, key, terrain
}: {
  altitude: number; metresPerPixel: number; key: string;
  terrain?: (position: [longitude: number, latitude: number]) => number | null;
}): ElevationFeature[] {
  const { observer, azimuth, elevation } = measurement;
  if (azimuth.error >= 180) return [];
  const origin: [number, number] = [observer.longitude, observer.latitude];
  const groundAt = (position: [number, number]) => terrain?.(position) ?? null;
  if (measurement.type === 'bearing-range') {
    const observerGround = groundAt(origin);
    if (altitude <= (observerGround ?? 0)) return [];
    const { inner, outer } = groundRange(measurement, observerGround === null ? undefined : altitude - observerGround);
    const radii = new Set([inner, outer]);
    const bearings = new Set([azimuth.value - azimuth.error, azimuth.value + azimuth.error]);
    const guide: ElevationFeature[] = [{
      type: 'Feature', geometry: { type: 'Point', coordinates: origin },
      properties: { type: 'elevation-guide', observationKey: key, altitude, opacity: 1, origin: true }
    }];
    for (const distance of radii) {
      for (const angle of distance ? bearings : [azimuth.value]) {
        const corner = destination(origin, distance, angle);
        const ground = groundAt(corner);
        if (terrain && ground === null) continue;
        const endHeight = (ground ?? 0) + 0.25;
        // Solid-looking native symbols follow the edges in both map projections.
        const steps = Math.min(160, Math.max(2, Math.ceil(Math.hypot(distance, altitude - endHeight) / (2 * metresPerPixel))));
        for (let step = 1; step <= steps; step++) {
          const progress = step / steps;
          const coordinates = destination(origin, distance * progress, angle);
          const height = altitude + (endHeight - altitude) * progress;
          const surface = groundAt(coordinates);
          // Terrain blocks the line of sight, so the guide ends at its first crossing.
          if (surface !== null && height < surface) break;
          guide.push({ type: 'Feature', geometry: { type: 'Point', coordinates },
            properties: { type: 'elevation-guide', observationKey: key, altitude: height, opacity: 0.92 } });
        }
      }
    }
    return guide;
  }
  if (!elevation) return [];
  // A short angular guide shows direction and spread without implying range.
  const extent = Math.max(0.1, 100 * metresPerPixel);
  const angles = new Set([
    Math.max(-90, elevation.value - elevation.error),
    elevation.value,
    Math.min(90, elevation.value + elevation.error)
  ]);
  const features: ElevationFeature[] = [];
  for (const angle of angles) {
    const radians = angle * Math.PI / 180;
    const horizontal = Math.cos(radians), vertical = Math.sin(radians);
    let previous = 0;
    for (let index = 0; index <= 16; index++) {
      // The first point is the historical observer location, even when its
      // detection marker is placed in the range sector.
      const distance = extent * index / 16;
      const coordinates = destination(origin, distance * horizontal, azimuth.value);
      const height = altitude + distance * vertical;
      const ground = groundAt(coordinates);
      if (ground !== null && height <= ground) {
        if (!index) break;
        // Refine the first sampled crossing without extending the ray beyond it.
        let above = previous, below = distance;
        for (let step = 0; step < 8; step++) {
          const mid = (above + below) / 2;
          const midpoint = destination(origin, mid * horizontal, azimuth.value);
          const surface = groundAt(midpoint);
          if (surface !== null && altitude + mid * vertical <= surface) below = mid;
          else above = mid;
        }
        const contact = destination(origin, below * horizontal, azimuth.value);
        features.push({
          type: 'Feature', geometry: { type: 'Point', coordinates: contact },
          properties: { type: 'elevation-guide', observationKey: key,
            altitude: (groundAt(contact) ?? ground) + 0.25, opacity: 0.8 }
        });
        break;
      }
      if (index || angle === elevation.value) features.push({
        type: 'Feature', geometry: { type: 'Point', coordinates },
        properties: { type: 'elevation-guide', observationKey: key, altitude: height,
          opacity: (1 - index / 19) * (angle === elevation.value ? 0.93 : 0.66) }
      });
      previous = distance;
    }
  }
  return features;
}
