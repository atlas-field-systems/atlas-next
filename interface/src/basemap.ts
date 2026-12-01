import { coreMapUrl } from './map-data';
import type { StyleSpecification } from 'maplibre-gl';

export type BasemapKind = 'topographic' | 'dark' | 'custom';

export type BasemapPreference = {
  kind: BasemapKind;
  customTileUrl?: string;
};

export const darkBasemap: StyleSpecification = {
  version: 8,
  glyphs: coreMapUrl('/map/fonts/{fontstack}/{range}.pbf'),
  sources: {},
  layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#202522' } }]
};

export function customRasterBasemap(tileUrl: string): StyleSpecification {
  return {
    version: 8,
    glyphs: coreMapUrl('/map/fonts/{fontstack}/{range}.pbf'),
    sources: {
      custom: { type: 'raster', tiles: [tileUrl.startsWith('/') ? location.origin + tileUrl : tileUrl], tileSize: 256, attribution: 'Custom tiles' }
    },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#303a34' } },
      { id: 'custom-raster', type: 'raster', source: 'custom', paint: { 'raster-opacity': 0.92 } }
    ]
  };
}

export function isTileTemplate(value: string) {
  if (!['{z}', '{x}', '{y}'].every(token => value.includes(token))) return false;
  try {
    const url = new URL(value, location.origin);
    return ['http:', 'https:'].includes(url.protocol) && (/^https?:\/\//.test(value) || (value.startsWith('/') && !value.startsWith('//')));
  } catch {
    return false;
  }
}

export function basemapFor(preference: BasemapPreference, topographic = darkBasemap): StyleSpecification {
  if (preference.kind === 'dark') return darkBasemap;
  if (preference.kind === 'custom' && preference.customTileUrl && isTileTemplate(preference.customTileUrl.trim())) {
    return customRasterBasemap(preference.customTileUrl.trim());
  }
  return topographic;
}
