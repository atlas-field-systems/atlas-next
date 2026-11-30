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

/**
 * The status line for the selected aircraft in 3D: a height conversion
 * failure first, otherwise its live camera coverage.
 */
export function useAircraftStatus<P extends Properties>(
  viewport: Viewport<P> | null,
  selected: Asset | undefined,
  showAircraft3d: boolean,
  cameraRange: number | undefined
): string {
  const [coverage, setCoverage] = useState('');
  const aircraft = showAircraft3d && selected && isAircraft(selected) ? selected : undefined;
  const cameraAssetId = aircraft?.inContact === true && aircraft.reports.camera && cameraRange ? aircraft.assetId : undefined;
  useEffect(() => {
    if (!viewport || !cameraAssetId) {
      setCoverage('');
      return;
    }
    const report = () => {
      const state = viewport.getEntityState(cameraAssetId);
      if (state?.coverage === 'unavailable' || state?.placement === 'below-terrain') setCoverage('Camera coverage unavailable');
      else if (state?.placement === 'airborne' && state.coverage === 'ready') setCoverage('Camera coverage');
      else setCoverage('Loading camera coverage…');
    };
    report();
    return viewport.on('entitychange', ({ ids }) => {
      if (ids.includes(cameraAssetId)) report();
    });
  }, [viewport, cameraAssetId]);
  const position = aircraft?.reports.position;
  if (position && altitudeConversionUnavailable(position)) return 'Aircraft height conversion unavailable';
  return cameraAssetId ? coverage : '';
}
