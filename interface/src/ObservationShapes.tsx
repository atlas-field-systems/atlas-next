import { useEffect, useMemo, useRef } from 'react';
import { geographicDestination } from '@ridgeline/map';
import type { Map as ViewportMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import type { Observation } from './picture';

const colors = { bearing: '#e4c58a', 'bearing-range': '#9ed8c7', range: '#b6bcdf', area: '#a5bd91' };
const sourceId = 'observations-areas';
// Only bounds the drawing of a direction with no reported distance.
const bearingDisplayMetres = 180;
type Measurement = Observation['payload']['measurement'];

export function measurementGeometry(m: Exclude<Measurement, { type: 'point' }>): Geometry {
  if (m.type === 'area') {
    const ring = m.corners.map(p => [p.longitude, p.latitude]);
    return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  }
  const origin: [number, number] = [m.observer.longitude, m.observer.latitude];
  const halfAngle = 'azimuth' in m ? Math.min(180, m.azimuth.error) : 180;
  const start = ('azimuth' in m ? m.azimuth.value : 0) - halfAngle;
  const outer = 'range' in m ? m.range.value + m.range.error : bearingDisplayMetres;
  const inner = 'range' in m ? Math.max(0, m.range.value - m.range.error) : 0;

  function at(radius: number, angle: number): Position {
    const [lon, lat] = geographicDestination(origin, radius, angle);
    // Keep a footprint crossing the date line on the observer's copy of the map.
    return [lon + 360 * Math.round((origin[0] - lon) / 360), lat];
  }
  function arc(radius: number) {
    const steps = Math.ceil(2 * halfAngle / 4);
    const points = Array.from({ length: steps + 1 }, (_, i) => at(radius, start + 2 * halfAngle * i / steps));
    if (halfAngle === 180) points[steps] = points[0];
    return points;
  }
  if (outer === 0 || (halfAngle === 0 && inner === outer))
    return { type: 'Point', coordinates: at(outer, start) };
  if (halfAngle === 0) return { type: 'LineString', coordinates: [at(inner, start), at(outer, start)] };
  const rim = arc(outer);
  if (inner === outer) return { type: 'LineString', coordinates: rim };
  if (halfAngle === 180) return { type: 'Polygon', coordinates: [rim.reverse(), ...(inner ? [arc(inner)] : [])] };
  const ring = [...rim, ...(inner ? arc(inner).reverse() : [origin]), rim[0]];
  return { type: 'Polygon', coordinates: [ring.reverse()] };
}

export function ObservationShapes({ map, rows }: { map: ViewportMap | null; rows: Observation[] }) {
  const data = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: rows.flatMap(({ payload: { measurement }, observationId }) =>
      measurement.type === 'point' ? [] : [{
        type: 'Feature', id: observationId, geometry: measurementGeometry(measurement),
        properties: { color: colors[measurement.type], type: measurement.type }
      }])
  }), [rows]);
  const latest = useRef(data);
  useEffect(() => {
    latest.current = data;
    const source = map?.getSource<GeoJSONSource>(sourceId);
    if (source) void source.setData(data);
  }, [map, data]);
  useEffect(() => {
    if (!map) return;
    const viewport = map;
    function install() {
      if (!viewport.isStyleLoaded() || viewport.getSource(sourceId)) return;
      viewport.addSource(sourceId, { type: 'geojson', data: latest.current });
      const before = viewport.getStyle().layers.find(layer => layer.id.startsWith('rl:'))?.id;
      viewport.addLayer({ id: sourceId, type: 'fill', source: sourceId, filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.24 } }, before);
      for (const bearing of [false, true]) {
        viewport.addLayer({ id: sourceId + (bearing ? '-bearing' : '-edge'), type: 'line', source: sourceId,
          filter: [bearing ? '==' : '!=', ['get', 'type'], 'bearing'],
          paint: { 'line-color': ['get', 'color'], 'line-width': 1.5, ...(bearing && { 'line-dasharray': [3, 2] }) } }, before);
      }
      viewport.addLayer({ id: sourceId + '-dot', type: 'circle', source: sourceId, filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': 3 } }, before);
    }
    viewport.on('idle', install);
    install();
    return () => {
      viewport.off('idle', install);
      for (const suffix of ['-dot', '-bearing', '-edge', '']) {
        if (viewport.getLayer(sourceId + suffix)) viewport.removeLayer(sourceId + suffix);
      }
      if (viewport.getSource(sourceId)) viewport.removeSource(sourceId);
    };
  }, [map]);
  return null;
}
