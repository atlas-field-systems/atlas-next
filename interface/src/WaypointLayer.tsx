import { useEffect, useState } from 'react';
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { Asset } from './picture';
import type { Waypoint, TaskControls } from './task-queue';
import './waypoint-layer.css';

export type { Waypoint, TaskControls } from './task-queue';

type WaypointLayerProps = {
  map: MapLibreMap | null;
  assets: readonly Asset[];
  selectedAssetId?: string | null;
  controls?: TaskControls;
};
type ScreenPoint = { x: number; y: number };

function screenPoint(map: MapLibreMap, waypoint: Waypoint): ScreenPoint {
  return map.project([waypoint.longitude, waypoint.latitude]);
}
function assetPosition(asset: Asset) {
  const position = asset.reports.position;
  return position && ([position.longitude, position.latitude] as [number, number]);
}
function pointString(points: ScreenPoint[]) {
  return points.map((point) => `${point.x},${point.y}`).join(' ');
}

export function WaypointLayer({ map, assets, selectedAssetId, controls }: WaypointLayerProps) {
  const [, setRevision] = useState(0);
  useEffect(() => {
    if (!map) return;
    const update = () => setRevision((value) => value + 1);
    map.on('move', update);
    map.on('resize', update);
    return () => {
      map.off('move', update);
      map.off('resize', update);
    };
  }, [map]);
  if (!map || !controls) return null;
  const { routes } = controls;
  const selectedId = selectedAssetId ?? '';
  return (
    <svg className="atlas-waypoints" aria-label="Waypoint routes">
      {Object.entries(routes).map(([assetId, route]) => {
        const asset = assets.find((item) => item.assetId === assetId);
        const origin = asset && assetPosition(asset);
        if (!origin || route.length === 0) return null;
        const selectedRoute = assetId === selectedId;
        const shown = selectedRoute ? route : route.filter(point => point.running);
        if (!shown.length) return null;
        const points = [map.project(origin), ...shown.map(point => screenPoint(map, point))];
        return (
          <g key={assetId} className={'atlas-route ' +
            (selectedRoute ? 'atlas-route-selected' : 'atlas-route-muted') +
            (asset?.inContact === false ? ' stale' : '')}>
            <polyline points={pointString(points)} />
            {selectedRoute && shown.map(waypoint => {
              const p = screenPoint(map, waypoint);
              return <g key={waypoint.id} className="atlas-waypoint-marker" transform={`translate(${p.x} ${p.y})`}>
                <circle aria-label={`Waypoint ${waypoint.number}`} role="img" r="13"
                  onContextMenu={event => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (controls.connected && asset?.inContact && !controls.busy && !waypoint.cancelling)
                      controls.cancel(waypoint.id);
                  }} />
                <text textAnchor="middle" dy="4">{waypoint.number}</text>
              </g>;
            })}
          </g>
        );
      })}
    </svg>
  );
}
