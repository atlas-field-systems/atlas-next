import { useEffect, useMemo, useRef, useState } from 'react';
import { geographicDistance } from '@ridgeline/map';
import type { Map as ViewportMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import { feedKey, type Observation } from './picture';

import { observationColors as colors } from './observation-markers';
import { terrainAltitude } from './geoid';
import { destination, elevationGeometry } from './observation-geometry';
import { DEG_TO_RAD, WEB_MERCATOR_CIRCUMFERENCE_M } from '../../shared/geodesy.ts';
const sourceId = 'observations-areas';
const elevationLayer = sourceId + '-elevation';
const elevationDot = 'observation-elevation-dot';
const observerOrigin = 'observation-origin';
const shapeLayers = [sourceId + '-bearing', sourceId + '-edge', sourceId];

export function observationAt(map: ViewportMap, { x, y }: { x: number; y: number }) {
  if (!map.getLayer(sourceId)) return;
  const hit = map.queryRenderedFeatures([[x - 4, y - 4], [x + 4, y + 4]], { layers: shapeLayers })[0];
  const key: unknown = hit?.properties?.observationKey;
  return typeof key === 'string' ? key : undefined;
}

type Measurement = Observation['payload']['measurement'];

type Bearing = Extract<Measurement, { type: 'bearing' }>;

export function groundAreaFeature(row: Observation): FeatureCollection['features'][number] | undefined {
  if (!row.area) return;
  const { type } = row.payload.measurement;
  return {
    type: 'Feature', id: row.observationId, geometry: row.area,
    properties: { color: colors[type], type, observationKey: feedKey(row) }
  };
}

// These distances limit the artwork on screen. Neither is a measurement bound.
export function bearingGuide(map: ViewportMap, measurement: Bearing, focused: boolean): FeatureCollection['features'] {
  const { observer, azimuth } = measurement;
  if (azimuth.error >= 180) return []; // A full turn gives no directional information.
  const origin: [number, number] = [observer.longitude, observer.latitude];
  const metresPerPixel = WEB_MERCATOR_CIRCUMFERENCE_M * Math.cos(observer.latitude * DEG_TO_RAD) / (512 * 2 ** map.getZoom());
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

function elevationGuide(map: ViewportMap, row: Observation): FeatureCollection['features'] {
  const { measurement } = row.payload;
  if (!('azimuth' in measurement)) return [];
  const { observer } = measurement;
  // Ridgeline cannot compute offsets in a north-based direction from a pole.
  if (Math.abs(observer.latitude) === 90) return [];
  const altitude = terrainAltitude({ ...observer, altitude: observer.altitude.value });
  if (altitude === undefined) return [];
  const metresPerPixel = WEB_MERCATOR_CIRCUMFERENCE_M * Math.cos(observer.latitude * DEG_TO_RAD) / (512 * 2 ** map.getZoom());
  const terrain = map.getTerrain();
  const sampleTerrain = terrain && map.isSourceLoaded(terrain.source);
  if (terrain && !sampleTerrain && measurement.type === 'bearing-range') return [];
  const bounds = map.getBounds();
  return elevationGeometry(measurement, {
    altitude, metresPerPixel, key: feedKey(row), area: row.area,
    terrain: sampleTerrain
      ? position => bounds.contains(position) ? map.queryTerrainElevation(position) : null
      : undefined
  });
}

export function ObservationShapes({ map, rows: observations, focused, altitudeRevision }: {
  map: ViewportMap | null; rows: Observation[]; focused: readonly string[]; altitudeRevision: number;
}) {
  const [cameraRevision, setCameraRevision] = useState(0);
  const bearings = useMemo(() => observations.flatMap(row => {
    const { measurement } = row.payload;
    return measurement.type === 'bearing' && Math.abs(measurement.observer.latitude) < 90
      ? [{ id: feedKey(row), measurement }] : [];
  }), [observations]);
  const followingBearing = bearings.some(({ id }) => focused.includes(id));
  useEffect(() => {
    if (!map || (!bearings.length && !focused.length)) return;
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
    features: observations.flatMap(row => {
      const feature = groundAreaFeature(row);
      return feature ? [feature] : [];
    })
  }), [observations]);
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
      ...observations.flatMap(row => map && focused.includes(feedKey(row)) ? elevationGuide(map, row) : [])
    ]
  }), [map, observations, staticShapes, bearings, focused, cameraRevision, altitudeRevision]);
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
      viewport.addLayer({ id: sourceId, type: 'fill', source: sourceId, filter: ['in', ['geometry-type'], ['literal', ['Polygon', 'MultiPolygon']]],
        paint: { 'fill-color': ['get', 'color'], 'fill-opacity': ['coalesce', ['get', 'opacity'], ['case', ['==', ['get', 'focused'], true], 0.43, 0.30]] } }, before);
      for (const bearing of [false, true]) {
        viewport.addLayer({ id: sourceId + (bearing ? '-bearing' : '-edge'), type: 'line', source: sourceId,
          filter: bearing ? ['==', ['get', 'type'], 'bearing-guide']
            : ['!', ['in', ['get', 'type'], ['literal', ['bearing-guide', 'bearing-fill']]]],
          paint: { 'line-color': ['get', 'color'], 'line-width': ['case', ['==', ['get', 'focused'], true], 3, 2],
            ...(bearing && { 'line-dasharray': [3, 2] }) } }, before);
      }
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
      for (const suffix of ['-bearing', '-edge', '']) {
        if (viewport.getLayer(sourceId + suffix)) viewport.removeLayer(sourceId + suffix);
      }
      if (viewport.getSource(sourceId)) viewport.removeSource(sourceId);
    };
  }, [map]);
  return null;
}
