import { useEffect, useState } from 'react';
import { latest, validate, validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import type { ElevationProvider } from '@ridgeline/map';
import type { StyleSpecification } from 'maplibre-gl';
import { coreFetch, coreHeaders, coreUrl, readSession } from './auth';

export function coreMapUrl(path: string) {
  // Keep template braces intact until MapLibre or Ridgeline fills them in.
  if (!path.startsWith('/map/') || path.includes('\\')) throw new Error('Expected a Core map data path');
  return coreUrl('/').origin + path;
}

export function transformCoreMapRequest(url: string) {
  const target = new URL(url, location.origin);
  if (target.origin === coreUrl('/').origin && target.pathname.startsWith('/map/'))
    return { url: target.href, headers: Object.fromEntries(coreHeaders(readSession())) };
}

export const fetchCoreElevation: typeof fetch = (input, init) => {
  const request = new Request(input, init);
  const transformed = transformCoreMapRequest(request.url);
  if (transformed) {
    new Headers(transformed.headers).forEach((value, name) => request.headers.set(name, value));
  }
  return fetch(request);
};

function isMapStyle(style: unknown): style is StyleSpecification {
  if (!style || typeof style !== 'object' || !('version' in style) || style.version !== 8) return false;
  const [error] = validate({ key: '', value: style, valueSpec: latest.$root, styleSpec: latest, style,
    objectElementValidators: { glyphs: validateStyleMin.glyphs, '*': () => [] }
  });
  if (error) throw new Error(error.message);
  return true;
}

function readMapData(json: string) {
  const style: unknown = JSON.parse(json);
  if (!isMapStyle(style)) throw new Error('Expected a MapLibre style v8');
  const { terrain, openmaptiles } = style.sources;
  if (openmaptiles?.type !== 'vector' || !openmaptiles.tiles?.length ||
    terrain?.type !== 'raster-dem' || !terrain.tiles?.length || !style.glyphs || typeof style.sprite !== 'string')
    throw new Error('Core map style is missing its sources, glyphs or sprite');
  // Ridgeline installs the DEM for hillshade and 3D terrain when enabled.
  const { type: terrainType, ...terrainSource } = terrain;
  const elevation: ElevationProvider = { ...terrainSource, tiles: terrain.tiles.map(coreMapUrl) };
  const basemap: StyleSpecification = {
    ...style,
    glyphs: coreMapUrl(style.glyphs),
    sprite: coreMapUrl(style.sprite),
    sources: { openmaptiles: { ...openmaptiles, tiles: openmaptiles.tiles.map(coreMapUrl) } }
  };
  return { basemap, elevation };
}

export function useCoreMapData() {
  const [data, setData] = useState<ReturnType<typeof readMapData>>();
  useEffect(() => {
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const response = await coreFetch('/map/style.json', { signal: controller.signal });
        if (response.ok) {
          const data = readMapData(await response.text());
          if (!controller.signal.aborted) setData(data);
          return;
        }
        if (response.status === 401 || response.status === 409) return;
      } catch {
        // Keep the map usable while Core connects or completes its first download.
      }
      if (!controller.signal.aborted) retry = setTimeout(() => void load(), 5000);
    }
    void load();
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, []);
  return data;
}
