import type { StyleSpecification } from 'maplibre-gl';

export type BasemapKind = 'topographic' | 'dark' | 'custom';

export type BasemapPreference = {
  kind: BasemapKind;
  customTileUrl?: string;
};

// Keep the style local so a tile outage cannot prevent the Asset layers loading.
export const basemap: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    geography: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }
  },
  layers: [
    { id: 'ground', type: 'background', paint: { 'background-color': '#384039' } },
    {
      id: 'vegetation',
      type: 'fill',
      source: 'geography',
      'source-layer': 'landcover',
      paint: { 'fill-color': '#435144', 'fill-opacity': 0.8 }
    },
    {
      id: 'water',
      type: 'fill',
      source: 'geography',
      'source-layer': 'water',
      paint: { 'fill-color': '#304a4e' }
    },
    {
      id: 'streams',
      type: 'line',
      source: 'geography',
      'source-layer': 'waterway',
      paint: { 'line-color': '#4d6a6c', 'line-width': 1.3 }
    },
    {
      id: 'buildings',
      type: 'fill',
      source: 'geography',
      'source-layer': 'building',
      minzoom: 13,
      paint: { 'fill-color': '#484d46', 'fill-outline-color': '#51574f' }
    },
    {
      id: 'roads',
      type: 'line',
      source: 'geography',
      'source-layer': 'transportation',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: {
        'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], '#99927e', '#6a7064'],
        'line-width': ['interpolate', ['linear'], ['zoom'], 7, 0.5, 14, 1.5, 18, 5]
      }
    },
    {
      id: 'places',
      type: 'symbol',
      source: 'geography',
      'source-layer': 'place',
      layout: {
        'text-field': ['get', 'name'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 12,
        'symbol-sort-key': ['coalesce', ['get', 'rank'], 10]
      },
      paint: { 'text-color': '#bbc1ae', 'text-halo-color': '#343d36', 'text-halo-width': 1.5 }
    }
  ]
};

export const darkBasemap: StyleSpecification = {
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {},
  layers: [{ id: 'ground', type: 'background', paint: { 'background-color': '#202522' } }]
};

export function customRasterBasemap(tileUrl: string): StyleSpecification {
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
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

export function basemapFor(preference: BasemapPreference): StyleSpecification {
  if (preference.kind === 'dark') return darkBasemap;
  if (preference.kind === 'custom' && preference.customTileUrl && isTileTemplate(preference.customTileUrl.trim())) {
    return customRasterBasemap(preference.customTileUrl.trim());
  }
  return basemap;
}
