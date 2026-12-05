import { formatCoordinate, type CoordinateFormat } from '@ridgeline/map';
import { useCallback, useState } from 'react';
import type { BasemapKind } from './basemap';
import { isRecord } from '../../shared/record';

export type MapPreferences = {
  basemap: BasemapKind;
  customTileUrl: string;
  showAssetLabels: boolean;
  showOperatingArea: boolean;
  coordinateFormat: CoordinateFormat;
  projection: 'flat' | 'globe';
  terrain: boolean;
  showAircraft3d: boolean;
  cameraTerrainVisibility: boolean;
  cameraRanges: Readonly<Record<string, number>>;
};

export const defaultMapPreferences: MapPreferences = {
  basemap: 'topographic',
  customTileUrl: '',
  showAssetLabels: true,
  showOperatingArea: false,
  coordinateFormat: 'dd',
  projection: 'flat',
  terrain: true,
  showAircraft3d: true,
  cameraTerrainVisibility: false,
  cameraRanges: {}
};

const storageKey = 'atlas.mapPreferences';

function readCameraRanges(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result = new Map<string, number>();
  for (const [assetId, range] of Object.entries(value)) {
    if (typeof range === 'number' && Number.isFinite(range) && range > 0) result.set(assetId, range);
  }
  return Object.fromEntries(result);
}

function readPreferences(): MapPreferences {
  try {
    const raw = localStorage.getItem(storageKey);
    const value: unknown = raw ? JSON.parse(raw) : {};
    if (!isRecord(value)) return defaultMapPreferences;
    return {
      basemap: value.basemap === 'dark' || value.basemap === 'custom' ? value.basemap : 'topographic',
      customTileUrl: typeof value.customTileUrl === 'string' ? value.customTileUrl : '',
      showAssetLabels: value.showAssetLabels !== false,
      showOperatingArea: value.showOperatingArea === true,
      coordinateFormat: value.coordinateFormat === 'ddm' || value.coordinateFormat === 'dms' ? value.coordinateFormat : 'dd',
      projection: value.projection === 'globe' ? 'globe' : 'flat',
      terrain: typeof value.terrain === 'boolean' ? value.terrain : defaultMapPreferences.terrain,
      showAircraft3d: typeof value.showAircraft3d === 'boolean' ? value.showAircraft3d : defaultMapPreferences.showAircraft3d,
      cameraTerrainVisibility: value.cameraTerrainVisibility === true,
      cameraRanges: readCameraRanges(value.cameraRanges)
    };
  } catch {
    return defaultMapPreferences;
  }
}

export function useMapPreferences() {
  const [preferences, setPreferences] = useState<MapPreferences>(readPreferences);
  const update = useCallback((change: Partial<MapPreferences>) => {
    setPreferences(previous => {
      const next = { ...previous, ...change };
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* page-local preference still applies */ }
      return next;
    });
  }, []);
  return { preferences, update };
}

export function formatPosition(position: { latitude: number; longitude: number }, format: CoordinateFormat) {
  return formatCoordinate([position.longitude, position.latitude], {
    format,
    precision: format === 'dd' ? 5 : 2
  });
}
