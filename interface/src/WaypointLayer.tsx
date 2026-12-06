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

function screenPoint(map: MapLibreMap, { longitude, latitude }: Pick<Waypoint, 'longitude' | 'latitude'>, reference: number): ScreenPoint {
  return map.project([longitude + 360 * Math.round((reference - longitude) / 360), latitude]);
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
        const origin = asset?.reports.position;
        if (!origin || route.length === 0) return null;
        const selectedRoute = assetId === selectedId;
        const shown = selectedRoute ? route : route.filter(point => point.running);
        if (!shown.length) return null;
        const reference = map.getCenter().lng;
        const points = [screenPoint(map, origin, reference), ...shown.map(point => screenPoint(map, point, reference))];
        return (
          <g key={assetId} className={'atlas-route ' +
            (selectedRoute ? 'atlas-route-selected' : 'atlas-route-muted') +
            (asset?.inContact === false ? ' stale' : '')}>
            <polyline points={pointString(points)} />
            {shown.map((waypoint, index) => {
              const warning = controls.unreadable.tasks.get(waypoint.id);
              if (!selectedRoute && !warning) return null;
              const p = points[index + 1];
              return <g key={waypoint.id} className="atlas-waypoint-marker" transform={`translate(${p.x} ${p.y})`}>
                <circle className={warning ? 'unreadable' : undefined}
                  aria-label={`Waypoint ${waypoint.number}` + (warning ? ' · ' + warning : '')} role="img" r="13"
                  onContextMenu={selectedRoute ? event => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (controls.connected && !controls.busy && !waypoint.cancelling)
                      controls.cancel(waypoint.id);
                  } : undefined} />
                <text textAnchor="middle" dy="4">{waypoint.number}</text>
              </g>;
            })}
          </g>
        );
      })}
    </svg>
  );
}
