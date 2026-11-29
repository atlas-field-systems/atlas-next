import { formatCoordinate, type CoordinateFormat } from '@ridgeline/map';
import { useCallback, useState } from 'react';
import type { BasemapKind } from './basemap';
import type { SelectionTreatment } from './selection';

export type MapPreferences = {
  basemap: BasemapKind;
  customTileUrl: string;
  showAssetLabels: boolean;
  coordinateFormat: CoordinateFormat;
  projection: 'flat' | 'globe';
  terrain: boolean;
  showAircraft3d: boolean;
  cameraTerrainVisibility: boolean;
  cameraRanges: Readonly<Record<string, number>>;
  selectionTreatment: SelectionTreatment;
};

export const defaultMapPreferences: MapPreferences = {
  basemap: 'topographic',
  customTileUrl: '',
  showAssetLabels: true,
  coordinateFormat: 'dd',
  projection: 'flat',
  terrain: true,
  showAircraft3d: true,
  cameraTerrainVisibility: false,
  cameraRanges: {},
  selectionTreatment: 'corners'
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
    if (!value || typeof value !== 'object' || Array.isArray(value)) return defaultMapPreferences;
    const record = value as Record<string, unknown>;
    return {
      basemap: record.basemap === 'dark' || record.basemap === 'custom' ? record.basemap : 'topographic',
      customTileUrl: typeof record.customTileUrl === 'string' ? record.customTileUrl : '',
      showAssetLabels: record.showAssetLabels !== false,
      coordinateFormat: record.coordinateFormat === 'ddm' || record.coordinateFormat === 'dms' ? record.coordinateFormat : 'dd',
      projection: record.projection === 'globe' ? 'globe' : 'flat',
      terrain: typeof record.terrain === 'boolean' ? record.terrain : defaultMapPreferences.terrain,
      showAircraft3d: typeof record.showAircraft3d === 'boolean' ? record.showAircraft3d : defaultMapPreferences.showAircraft3d,
      cameraTerrainVisibility: record.cameraTerrainVisibility === true,
      cameraRanges: readCameraRanges(record.cameraRanges),
      selectionTreatment: (record.selectionTreatment ?? localStorage.getItem('atlas.selectionTreatment')) === 'outline' ? 'outline' : 'corners'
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
