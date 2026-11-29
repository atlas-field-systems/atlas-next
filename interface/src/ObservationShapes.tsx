import { useEffect, useMemo, useRef, useState } from 'react';
import { geographicDestination, geographicDistance } from '@ridgeline/map';
import type { Map as ViewportMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { feedKey, type Observation } from './picture';

const colors = { point: '#e3cd94', bearing: '#e4c58a', 'bearing-range': '#9ed8c7', range: '#b6bcdf', area: '#a5bd91' };
const sourceId = 'observations-areas';
type Measurement = Observation['payload']['measurement'];

function destination(origin: [number, number], metres: number, bearing: number): Position {
  const [lon, lat] = geographicDestination(origin, metres, bearing);
  // Keep shapes on the same copy of the map as their origin at the date line.
  return [lon + 360 * Math.round((origin[0] - lon) / 360), lat];
}

type Bearing = Extract<Measurement, { type: 'bearing' }>;

type MeasuredPosition = Extract<Measurement, { type: 'point' }>;

function horizontalFootprint({ latitude, longitude, horizontalError }: Omit<MeasuredPosition, 'type'>): Geometry | undefined {
  const origin: [number, number] = [longitude, latitude];
  const major = horizontalError.type === 'circle' ? horizontalError.radius : horizontalError.semiMajor;
  const minor = horizontalError.type === 'circle' ? horizontalError.radius : horizontalError.semiMinor;
  const orientation = horizontalError.type === 'ellipse' ? horizontalError.orientation : 0;
  if (!major && !minor) return;
  if (!major || !minor) {
    const bearing = major ? orientation : orientation + 90;
    const radius = major || minor;
    return { type: 'LineString', coordinates: [destination(origin, radius, bearing), destination(origin, radius, bearing + 180)] };
  }
  const ring = Array.from({ length: 90 }, (_, step) => {
    const angle = -step * Math.PI / 45;
    const along = major * Math.cos(angle), across = minor * Math.sin(angle);
    return destination(origin, Math.hypot(along, across), orientation + Math.atan2(across, along) * 180 / Math.PI);
  });
  return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
}

export function measurementGeometry(m: Exclude<Measurement, { type: 'point' | 'bearing' }>): Geometry {
  if (m.type === 'area') {
    const ring = m.corners.map(p => [p.longitude, p.latitude]);
    return { type: 'Polygon', coordinates: [[...ring, ring[0]]] };
  }
  const origin: [number, number] = [m.observer.longitude, m.observer.latitude];
  const halfAngle = 'azimuth' in m ? Math.min(180, m.azimuth.error) : 180;
  const start = ('azimuth' in m ? m.azimuth.value : 0) - halfAngle;
  const outer = m.range.value + m.range.error;
  const inner = Math.max(0, m.range.value - m.range.error);

  function at(radius: number, angle: number): Position {
    return destination(origin, radius, angle);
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

// These distances limit the artwork on screen. Neither is a measurement bound.
function bearingGuide(map: ViewportMap, measurement: Bearing, focused: boolean): FeatureCollection['features'] {
  const { observer, azimuth } = measurement;
  if (azimuth.error >= 180) return []; // A full turn gives no directional information.
  const origin: [number, number] = [observer.longitude, observer.latitude];
  const metresPerPixel = 40_075_017 * Math.cos(observer.latitude * Math.PI / 180) / (512 * 2 ** map.getZoom());
  const shortGuide = Math.max(0.1, 128 * metresPerPixel);
  let length = shortGuide;
  if (focused) {
    const bounds = map.getBounds();
    const corners = [bounds.getNorthEast(), bounds.getNorthWest(), bounds.getSouthEast(), bounds.getSouthWest()];
    length = Math.min(10_000_000, Math.max(shortGuide,
      ...corners.map(corner => geographicDistance(origin, [corner.lng, corner.lat]))));
  }
  const start = azimuth.value - azimuth.error;
  const end = azimuth.value + azimuth.error;
  const steps = Math.ceil(2 * azimuth.error / 4);
  const color = colors.bearing;
  const features: FeatureCollection['features'] = [];

  function arc(distance: number) {
    return Array.from({ length: steps + 1 }, (_, step) =>
      destination(origin, distance, start + (end - start) * step / steps));
  }
  if (steps > 0) {
    // Adjacent bands give the guide a soft tail without drawing an outer arc.
    const bands = [0.19, 0.14, 0.1, 0.065, 0.04, 0.018];
    bands.forEach((opacity, index) => {
      const outer = arc(length * (index + 1) / bands.length);
      const inner = index ? arc(length * index / bands.length).reverse() : [origin];
      features.push({ type: 'Feature', geometry: {
        type: 'Polygon', coordinates: [[...outer, ...inner, outer[0]].reverse()]
      }, properties: { type: 'bearing-fill', color, opacity } });
    });
  }

  const angles = steps ? [start, end] : [azimuth.value];
  for (const angle of angles) {
    const line = Array.from({ length: 13 }, (_, index) => destination(origin, length * index / 12, angle));
    features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: line },
      properties: { type: 'bearing-guide', color, focused } });
  }

  const arrowDistance = shortGuide * 0.43;
  const head = destination(origin, arrowDistance, azimuth.value);
  const tail = arrowDistance - 8 * metresPerPixel;
  features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [
    destination(origin, tail, azimuth.value - 5), head, destination(origin, tail, azimuth.value + 5)
  ] }, properties: { type: 'bearing-arrow', color } });
  return features;
}

export function ObservationShapes({ map, rows, focused }: {
  map: ViewportMap | null; rows: Observation[]; focused: readonly string[];
}) {
  const [cameraRevision, setCameraRevision] = useState(0);
  const bearings = useMemo(() => rows.flatMap(row =>
    row.payload.measurement.type === 'bearing' ? [{ id: feedKey(row), measurement: row.payload.measurement }] : []
  ), [rows]);
  const followingBearing = bearings.some(({ id }) => focused.includes(id));
  useEffect(() => {
    if (!map || !bearings.length) return;
    const update = () => setCameraRevision(value => value + 1);
    const event = followingBearing ? 'move' : 'zoom';
    map.on(event, update);
    map.on('resize', update);
    return () => { map.off(event, update); map.off('resize', update); };
  }, [map, bearings.length, followingBearing]);

  const staticShapes = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: rows.flatMap(({ payload: { measurement }, observationId }) => {
      const properties = { color: colors[measurement.type], type: measurement.type };
      const shapes: FeatureCollection['features'] = [];
      if (measurement.type !== 'point' && measurement.type !== 'bearing')
        shapes.push({ type: 'Feature', id: observationId, geometry: measurementGeometry(measurement), properties });
      if (measurement.type !== 'area') {
        // Show uncertainty around the observer separately from uncertainty in its measurement.
        const geometry = horizontalFootprint(measurement.type === 'point' ? measurement : measurement.observer);
        if (geometry) shapes.push({ type: 'Feature', id: observationId + ':position', geometry,
          properties: { ...properties, type: 'position-error' } });
      }
      return shapes;
    })
  }), [rows]);
  const data = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: [...staticShapes.features, ...bearings.flatMap(({ id, measurement }) =>
      map ? bearingGuide(map, measurement, focused.includes(id)) : [])]
  }), [map, staticShapes, bearings, focused, cameraRevision]);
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
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', 'opacity'], 0.24] } }, before);
      for (const bearing of [false, true]) {
        viewport.addLayer({ id: sourceId + (bearing ? '-bearing' : '-edge'), type: 'line', source: sourceId,
          filter: bearing ? ['==', ['get', 'type'], 'bearing-guide']
            : ['!', ['in', ['get', 'type'], ['literal', ['bearing-guide', 'bearing-fill']]]],
          paint: { 'line-color': ['get', 'color'], 'line-width': bearing ? ['case', ['==', ['get', 'focused'], true], 2, 1.5] : 1.5,
            ...(bearing && { 'line-dasharray': [3, 2] }) } }, before);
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
