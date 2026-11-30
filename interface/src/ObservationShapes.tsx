import { useEffect, useMemo, useRef, useState } from 'react';
import { geographicDistance } from '@ridgeline/map';
import type { Map as ViewportMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { feedKey, type Observation } from './picture';

import { observationColors as colors } from './observation-markers';
import { terrainAltitude } from './geoid';
import { destination, elevationGeometry, measurementGeometry } from './observation-geometry';
const sourceId = 'observations-areas';
const elevationLayer = sourceId + '-elevation';
const elevationDot = 'observation-elevation-dot';
const observerOrigin = 'observation-origin';
const shapeLayers = [sourceId + '-dot', sourceId + '-bearing', sourceId + '-edge', sourceId];

export function observationAt(map: ViewportMap, { x, y }: { x: number; y: number }) {
  if (!map.getLayer(sourceId)) return;
  const hit = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: shapeLayers })[0];
  const key: unknown = hit?.properties?.observationKey;
  return typeof key === 'string' ? key : undefined;
}

type Measurement = Observation['payload']['measurement'];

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
      ...corners.map(corner => geographicDistance(origin, corner.wrap().toArray()))));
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
    const bands = [0.29, 0.22, 0.16, 0.1, 0.06, 0.028];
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

/** The observer's height above the loaded terrain, when the map has both. */
export function observerHeight(map: ViewportMap, observer: { longitude: number; latitude: number; altitude: { value: number } }) {
  const terrain = map.getTerrain();
  if (!terrain || !map.isSourceLoaded(terrain.source)) return;
  const altitude = terrainAltitude({ ...observer, altitude: observer.altitude.value });
  const ground = map.queryTerrainElevation([observer.longitude, observer.latitude]);
  return altitude === undefined || ground === null ? undefined : altitude - ground;
}

function elevationGuide(map: ViewportMap, row: Observation): FeatureCollection['features'] {
  const { measurement } = row.payload;
  if (!('azimuth' in measurement)) return [];
  const { observer } = measurement;
  const altitude = terrainAltitude({ ...observer, altitude: observer.altitude.value });
  if (altitude === undefined) return [];
  const metresPerPixel = 40_075_017 * Math.cos(observer.latitude * Math.PI / 180) / (512 * 2 ** map.getZoom());
  const terrain = map.getTerrain();
  const sampleTerrain = terrain && map.isSourceLoaded(terrain.source);
  if (terrain && !sampleTerrain && measurement.type === 'bearing-range') return [];
  const bounds = map.getBounds();
  return elevationGeometry(measurement, {
    altitude, metresPerPixel, key: feedKey(row),
    terrain: sampleTerrain
      ? position => bounds.contains(position) ? map.queryTerrainElevation(position) : null
      : undefined
  });
}

export function ObservationShapes({ map, rows: observations, focused, altitudeRevision }: {
  map: ViewportMap | null; rows: Observation[]; focused: readonly string[]; altitudeRevision: number;
}) {
  const [cameraRevision, setCameraRevision] = useState(0);
  const rows = useMemo(() => observations.filter(({ payload: { measurement } }) => {
    if (measurement.type === 'area') return true;
    const origin = measurement.type === 'point' ? measurement : measurement.observer;
    // Ridgeline cannot compute offsets in a north-based direction from a pole.
    return Math.abs(origin.latitude) < 90;
  }), [observations]);
  const bearings = useMemo(() => rows.flatMap(row =>
    row.payload.measurement.type === 'bearing' ? [{ id: feedKey(row), measurement: row.payload.measurement }] : []
  ), [rows]);
  const followingBearing = bearings.some(({ id }) => focused.includes(id));
  useEffect(() => {
    if (!map || !rows.length) return;
    const update = () => setCameraRevision(value => value + 1);
    const event = followingBearing ? 'move' : 'zoom';
    map.on(event, update);
    const terrainLoaded = ({ sourceId, isSourceLoaded }: { sourceId?: string; isSourceLoaded?: boolean }) => {
      if (isSourceLoaded && sourceId && sourceId === map.getTerrain()?.source) update();
    };
    map.on('resize', update);
    map.on('terrain', update);
    map.on('sourcedata', terrainLoaded);
    return () => {
      map.off(event, update);
      map.off('resize', update);
      map.off('terrain', update);
      map.off('sourcedata', terrainLoaded);
    };
  }, [map, bearings.length, followingBearing, focused.length]);

  const staticShapes = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: rows.flatMap(row => {
      const { payload: { measurement }, observationId } = row;
      const properties = { color: colors[measurement.type], type: measurement.type, observationKey: feedKey(row) };
      const shapes: FeatureCollection['features'] = [];
      if (measurement.type !== 'point' && measurement.type !== 'bearing')
        shapes.push({ type: 'Feature', id: observationId, properties, geometry: measurementGeometry(measurement,
          map && measurement.type !== 'area' ? observerHeight(map, measurement.observer) : undefined) });
      if (measurement.type === 'point') {
        const geometry = horizontalFootprint(measurement);
        if (geometry) shapes.push({ type: 'Feature', id: observationId + ':position', geometry,
          properties: { ...properties, type: 'position-error' } });
      }
      return shapes;
    })
  }), [rows, map, cameraRevision, altitudeRevision]);
  const data = useMemo<FeatureCollection>(() => ({
    type: 'FeatureCollection',
    features: [
      ...staticShapes.features.map(feature => {
        const key: unknown = feature.properties?.observationKey;
        return { ...feature, properties: { ...feature.properties, focused: typeof key === 'string' && focused.includes(key) } };
      }),
      ...bearings.flatMap(({ id, measurement }) =>
        map ? bearingGuide(map, measurement, focused.includes(id)).map(feature => ({
          ...feature, properties: { ...feature.properties, observationKey: id }
        })) : []),
      ...rows.flatMap(row => map && focused.includes(feedKey(row)) ? elevationGuide(map, row) : [])
    ]
  }), [map, rows, staticShapes, bearings, focused, cameraRevision, altitudeRevision]);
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
      if (viewport.getSource(sourceId)) return;
      viewport.addSource(sourceId, { type: 'geojson', data: latest.current });
      const before = viewport.getStyle().layers.find(layer => layer.id.startsWith('rl:'))?.id;
      viewport.addLayer({ id: sourceId, type: 'fill', source: sourceId, filter: ['==', ['geometry-type'], 'Polygon'],
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', 'opacity'], ['case', ['==', ['get', 'focused'], true], 0.43, 0.30]] } }, before);
      for (const bearing of [false, true]) {
        viewport.addLayer({ id: sourceId + (bearing ? '-bearing' : '-edge'), type: 'line', source: sourceId,
          filter: bearing ? ['==', ['get', 'type'], 'bearing-guide']
            : ['!', ['in', ['get', 'type'], ['literal', ['bearing-guide', 'bearing-fill']]]],
          paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['==', ['get', 'focused'], true], 3, 2],
            ...(bearing && { 'line-dasharray': [3, 2] }) } }, before);
      }
      viewport.addLayer({ id: sourceId + '-dot', type: 'circle', source: sourceId, filter: ['all', ['==', ['geometry-type'], 'Point'], ['!=', ['get', 'type'], 'elevation-guide']],
        paint: { 'circle-color': ['get', 'color'], 'circle-radius': 3 } }, before);
      if (!viewport.hasImage(elevationDot)) {
        viewport.addImage(elevationDot, { width: 4, height: 4, data: new Uint8Array(Array.from({ length: 16 }, (_, index) =>
          [249, 244, 226, [0, 3, 12, 15].includes(index) ? 0 : 255]).flat()) });
      }
      if (!viewport.hasImage(observerOrigin)) {
        const pixels = [
          '...#...',
          '...#...',
          '...#...',
          '###.###',
          '...#...',
          '...#...',
          '...#...'
        ].join('');
        viewport.addImage(observerOrigin, { width: 7, height: 7, data: new Uint8Array([...pixels].flatMap(pixel =>
          [249, 244, 226, pixel === '#' ? 255 : 0])) });
      }
      viewport.addLayer({ id: elevationLayer, type: 'symbol', source: sourceId,
        filter: ['==', ['get', 'type'], 'elevation-guide'],
        layout: {
          'icon-image': ['case', ['==', ['get', 'origin'], true], observerOrigin, elevationDot],
          'icon-allow-overlap': true, 'icon-ignore-placement': true,
          'symbol-sort-key': ['case', ['==', ['get', 'origin'], true], 1, 0],
          'symbol-height-anchor': 'absolute', 'symbol-height-offset': ['get', 'altitude']
        },
        paint: { 'icon-opacity': ['get', 'opacity'] }
      }, before);
    }
    viewport.on('style.load', install);
    if (viewport.isStyleLoaded() || viewport.getLayer('rl:points')) install();
    return () => {
      viewport.off('style.load', install);
      if (viewport.getLayer(elevationLayer)) viewport.removeLayer(elevationLayer);
      if (viewport.hasImage(elevationDot)) viewport.removeImage(elevationDot);
      if (viewport.hasImage(observerOrigin)) viewport.removeImage(observerOrigin);
      for (const suffix of ['-dot', '-bearing', '-edge', '']) {
        if (viewport.getLayer(sourceId + suffix)) viewport.removeLayer(sourceId + suffix);
      }
      if (viewport.getSource(sourceId)) viewport.removeSource(sourceId);
    };
  }, [map]);
  return null;
}
