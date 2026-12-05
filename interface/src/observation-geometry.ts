import { geographicBearing, geographicDestination, geographicDistance } from '@ridgeline/map';
import { LngLat } from 'maplibre-gl';
import type { Feature, Point } from 'geojson';
import type { ObservationArea, ObservationPosition } from '../../protocol/index';
import type { Observation } from './picture';
import { DEG_TO_RAD } from '../../shared/geodesy.ts';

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

function sectorEndpoints(area: ObservationArea, origin: ObservationPosition, azimuth: number) {
  type Endpoint = { corner: ObservationPosition; distance: number; angle: number };
  const sides: { nearest?: Endpoint; farthest?: Endpoint }[] = [{}, {}];
  const polygons = area.type === 'Polygon' ? [area.coordinates] : area.coordinates;
  // Use near and far vertices on either side of the reported direction, even when
  // terrain leaves a jagged or disconnected footprint.
  for (const [outline] of polygons) {
    for (const corner of outline) {
      const distance = geographicDistance(origin, corner);
      if (!distance) continue;
      const angle = geographicBearing(origin, corner);
      const side = sides[Math.sin((angle - azimuth) * DEG_TO_RAD) < 0 ? 0 : 1];
      const endpoint = { corner, distance, angle };
      if (!side.nearest || distance < side.nearest.distance) side.nearest = endpoint;
      if (!side.farthest || distance > side.farthest.distance) side.farthest = endpoint;
    }
  }
  return new Set(sides.flatMap(({ nearest, farthest }) => nearest && farthest ? [nearest, farthest] : []));
}

export function elevationGeometry(measurement: DirectionalMeasurement, {
  altitude, metresPerPixel, key, terrain, area
}: {
  altitude: number; metresPerPixel: number; key: string; area?: ObservationArea;
  terrain?: (position: [longitude: number, latitude: number]) => number | null;
}): ElevationFeature[] {
  const { observer, azimuth, elevation } = measurement;
  if (azimuth.error >= 180) return [];
  const origin: [number, number] = [observer.longitude, observer.latitude];
  const groundAt = (position: [number, number]) => terrain?.(position) ?? null;
  if (measurement.type === 'bearing-range') {
    const observerGround = groundAt(origin) ?? 0;
    if (!area || altitude <= observerGround) return [];
    const guide: ElevationFeature[] = [{
      type: 'Feature', geometry: { type: 'Point', coordinates: origin },
      properties: { type: 'elevation-guide', observationKey: key, altitude, opacity: 1, origin: true }
    }];
    for (const { corner, distance, angle } of sectorEndpoints(area, origin, azimuth.value)) {
      const ground = groundAt(corner);
      if (terrain && ground === null) continue;
      const endHeight = (ground ?? 0) + 0.25;
      // Solid-looking native symbols follow the edges in both map projections.
      const steps = Math.min(160, Math.max(2, Math.ceil(Math.hypot(distance, altitude - endHeight) / (2 * metresPerPixel))));
      for (let step = 1; step <= steps; step++) {
        const progress = step / steps;
        const coordinates = step === steps ? corner : destination(origin, distance * progress, angle);
        const height = altitude + (endHeight - altitude) * progress;
        const surface = groundAt(coordinates);
        // Terrain blocks the line of sight, so the guide ends at its first crossing.
        if (surface !== null && height < surface) break;
        guide.push({ type: 'Feature', geometry: { type: 'Point', coordinates },
          properties: { type: 'elevation-guide', observationKey: key, altitude: height, opacity: 0.92 } });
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
    const radians = angle * DEG_TO_RAD;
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
