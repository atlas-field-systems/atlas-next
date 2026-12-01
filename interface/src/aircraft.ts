import type { Entity, Properties, Viewport } from '@ridgeline/map';
import { useEffect, useState } from 'react';
import { altitudeConversionUnavailable, terrainAltitude } from './geoid';
import type { Asset } from './picture';

export function isAircraft(asset: Asset) {
  return asset.description.type === 'quadcopter' || asset.description.type === 'fixed-wing';
}

/** The 3D entity for an aircraft, with its camera volume when a range is set. */
export function aircraftEntity(asset: Asset, terrainVisibility: boolean, cameraRange?: number): Entity | undefined {
  const { position, camera } = asset.reports;
  if (!position || !isAircraft(asset)) return;
  const altitude = terrainAltitude(position);
  if (altitude === undefined) return;
  const range = asset.inContact === true ? cameraRange : undefined;
  return {
    heading: position.heading,
    altitude: { meters: altitude, reference: 'sea-level' },
    ...(range && camera && {
      attachments: [{
        id: 'camera', name: 'Camera', type: 'camera',
        ...camera, range,
        outline: true, wireframe: true, color: '#9bd8d1', fillOpacity: 0.19,
        volumeOpacity: 0.12, terrainVisibility
      }]
    })
  };
}

export type AircraftStatus = 'height-unavailable' | 'coverage-unavailable' | 'coverage-loading' | 'coverage';

export const aircraftStatusText: Record<AircraftStatus, string> = {
  'height-unavailable': 'Aircraft height conversion unavailable',
  'coverage-unavailable': 'Camera coverage unavailable',
  'coverage-loading': 'Loading camera coverage…',
  coverage: 'Camera coverage'
};

/**
 * The status of the selected aircraft in 3D: a height conversion
 * failure first, otherwise its live camera coverage.
 */
export function useAircraftStatus<P extends Properties>(
  viewport: Viewport<P> | null,
  selected: Asset | undefined,
  showAircraft3d: boolean,
  cameraRange: number | undefined
): AircraftStatus | undefined {
  const [coverage, setCoverage] = useState<AircraftStatus>();
  const aircraft = showAircraft3d && selected && isAircraft(selected) ? selected : undefined;
  const cameraAssetId = aircraft?.inContact === true && aircraft.reports.camera && cameraRange ? aircraft.assetId : undefined;
  useEffect(() => {
    if (!viewport || !cameraAssetId) {
      setCoverage(undefined);
      return;
    }
    const report = () => {
      const state = viewport.getEntityState(cameraAssetId);
      if (state?.coverage === 'unavailable' || state?.placement === 'below-terrain') setCoverage('coverage-unavailable');
      else if (state?.placement === 'airborne' && state.coverage === 'ready') setCoverage('coverage');
      else setCoverage('coverage-loading');
    };
    report();
    return viewport.on('entitychange', ({ ids }) => {
      if (ids.includes(cameraAssetId)) report();
    });
  }, [viewport, cameraAssetId]);
  const position = aircraft?.reports.position;
  if (position && altitudeConversionUnavailable(position)) return 'height-unavailable';
  return cameraAssetId ? coverage : undefined;
}
