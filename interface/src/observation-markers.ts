import { geographicDestination, type MapFeature } from '@ridgeline/map';
import { LngLat } from 'maplibre-gl';
import { terrainAltitude } from './geoid';
import { feedKey, observationName, type Observation, type ObservationType } from './picture';

export const observationColors = {
  point: '#ecd097', bearing: '#e9be7b', 'bearing-range': '#8bdccf', range: '#c0b9ed', area: '#c5d995'
} satisfies Record<ObservationType, string>;

const glyphs = {
  point: '<circle cx="16" cy="16" r="3" fill="currentColor" stroke="none"/>',
  bearing: '<path d="m12 21 3-9 6 6-9 3Z"/>',
  'bearing-range': '<path d="m12 21 3-9 6 6m-6-3 3 3"/>',
  range: '<circle cx="16" cy="16" r="5"/>',
  area: '<path d="m11 18 2-6 7 1 1 6-7 2Z"/>'
} satisfies Record<ObservationType, string>;

export function observationIcon(type: ObservationType, focused = false) {
  return 'observation-' + type + (focused ? '-focused' : '');
}

export async function observationIconDefinition(type: ObservationType, focused: boolean) {
  const color = observationColors[type];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32">
    <path d="M16 2 30 16 16 30 2 16Z" fill="#171f20" stroke="#171f20" stroke-width="3"/>
    <path d="M16 2 30 16 16 30 2 16Z" fill="${focused ? color : '#243237'}" stroke="${focused ? '#fff6de' : color}" stroke-width="1.5"/>
    <g color="${focused ? '#171f20' : color}" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" fill="none">${glyphs[type]}</g>
  </svg>`;
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await image.decode();
  return { image, url: image.src, pixelRatio: 2 };
}

type Coordinates = { longitude: number; latitude: number };
type Measurement = Observation['payload']['measurement'];

export function altitudeAnchor({ payload: { measurement } }: Observation) {
  if (measurement.type === 'point' && measurement.altitude) return measurement;
  if ('azimuth' in measurement) {
    return measurement.observer;
  }
}

function areaCenter(corners: Coordinates[]): Coordinates {
  const origin = corners[0];
  const vertices = corners.map(point => ({
    x: point.longitude - origin.longitude + 360 * Math.round((origin.longitude - point.longitude) / 360),
    y: point.latitude - origin.latitude
  }));
  const edges = vertices.map((start, index) => [start, vertices[(index + 1) % vertices.length]]);
  let area = 0, x = 0, y = 0;
  for (const [a, b] of edges) {
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    x += (a.x + b.x) * cross;
    y += (a.y + b.y) * cross;
  }
  if (!area) return origin;

  const center = { x: x / (3 * area), y: y / (3 * area) };
  // A concave Area's centroid can be outside. Pick the middle of its widest
  // interior span at the centroid latitude in that case.
  const intersections = edges.flatMap(([a, b]) => (a.y > center.y) === (b.y > center.y)
    ? [] : [a.x + (b.x - a.x) * (center.y - a.y) / (b.y - a.y)]).sort((a, b) => a - b);
  let widest = -1;
  let inside = false;
  let middle = center.x;
  for (let index = 0; index + 1 < intersections.length; index += 2) {
    const left = intersections[index], right = intersections[index + 1];
    inside ||= center.x > left && center.x < right;
    if (right - left > widest) {
      widest = right - left;
      middle = (left + right) / 2;
    }
  }
  const anchor = new LngLat(origin.longitude + (inside ? center.x : middle), origin.latitude + center.y).wrap();
  return { longitude: anchor.lng, latitude: anchor.lat };
}

function observationAnchor(measurement: Measurement): Coordinates {
  if (measurement.type === 'area') return areaCenter(measurement.corners);
  if (measurement.type === 'point') return measurement;
  if (measurement.type !== 'bearing-range' || measurement.azimuth.error >= 180) return measurement.observer;
  const { observer, azimuth, range } = measurement;
  const [longitude, latitude] = geographicDestination(
    [observer.longitude, observer.latitude], range.value, azimuth.value
  );
  return { longitude, latitude };
}

export function observationFeatureId(row: Observation) {
  return 'observation:' + row.observationId;
}

export function observationFeature(row: Observation, focused: boolean): MapFeature<{
  kind: 'observation'; name: string; icon: string; observationKey: string;
}> {
  const { measurement } = row.payload;
  const position = observationAnchor(measurement);
  const reading = measurement.type === 'point' ? measurement.altitude
    : measurement.type === 'bearing' ? measurement.observer.altitude : undefined;
  const altitude = reading && terrainAltitude({ ...position, altitude: reading.value });
  return {
    type: 'Feature',
    id: observationFeatureId(row),
    geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
    properties: {
      kind: 'observation', name: observationName(row),
      icon: observationIcon(row.payload.measurement.type, focused), observationKey: feedKey(row)
    },
    ...(altitude === undefined ? {} : { entity: { altitude: { meters: altitude, reference: 'sea-level' } } })
  };
}
