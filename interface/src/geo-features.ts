import type { Picture } from '../../shared/picture-replica';
import { coreFetch } from './auth';

export type GeoFeature = Picture['geoFeatures'][number];
export type GeoGeometry = GeoFeature['geometry'];
export type GeoKind = GeoGeometry['kind'];

export function geoLabel(feature: GeoFeature) {
  const { name, kind } = feature.geometry;
  return name ?? kind[0].toUpperCase() + kind.slice(1) + ' ' + feature.featureId.slice(0, 8);
}

export async function saveGeometry(id: string | null, geometry: GeoGeometry | null, signal: AbortSignal): Promise<string> {
  const path = id ? '/geo-features/' + encodeURIComponent(id) : '/geo-features';
  const response = await coreFetch(path, {
    method: geometry ? (id ? 'PUT' : 'POST') : 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: geometry ? JSON.stringify(geometry) : undefined,
    signal
  });
  if (!response.ok) throw new Error('Core could not save the Geo feature (' + response.status + ')');
  if (id) return id;
  const created: unknown = await response.json();
  if (!created || typeof created !== 'object' || !('featureId' in created) || typeof created.featureId !== 'string')
    throw new Error('Core returned an invalid Geo feature ID');
  return created.featureId;
}
