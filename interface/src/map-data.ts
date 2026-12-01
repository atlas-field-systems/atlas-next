import { useEffect, useState } from 'react';
import type { ElevationProvider } from '@ridgeline/map';
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import { isMapStyle } from '../../shared/map-style';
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

export function useCoreMapData(map?: MapLibreMap | null) {
  const [data, setData] = useState<ReturnType<typeof readMapData>>();
  useEffect(() => {
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let previous: string | undefined;
    let loading = false;
    let refreshPending = false;
    async function load() {
      if (controller.signal.aborted) return;
      if (loading) {
        refreshPending = true;
        return;
      }
      clearTimeout(retry);
      loading = true;
      try {
        const response = await coreFetch('/map/style.json', { signal: controller.signal, cache: 'no-cache' });
        if (response.ok) {
          const body = await response.text();
          if (!controller.signal.aborted && body !== previous) {
            const next = readMapData(body);
            previous = body;
            setData(next);
          }
          return;
        }
        if (response.status === 401 || response.status === 409) return;
      } catch {
        // Keep the map usable while Core connects or completes its first download.
      } finally {
        loading = false;
        if (refreshPending) {
          refreshPending = false;
          void load();
        }
      }
      if (!previous && !loading && !controller.signal.aborted) retry = setTimeout(() => void load(), 5000);
    }
    const visible = () => { if (!document.hidden) void load(); };
    map?.on('moveend', visible);
    document.addEventListener('visibilitychange', visible);
    void load();
    return () => {
      map?.off('moveend', visible);
      document.removeEventListener('visibilitychange', visible);
      controller.abort();
      clearTimeout(retry);
    };
  }, [map]);
  return data;
}
