import { useEffect, useMemo, useRef, useState } from 'react';
import { geographicDestination, geographicDistance } from '@ridgeline/map';
import type { Map as ViewportMap, GeoJSONSource } from 'maplibre-gl';
import type { FeatureCollection, Geometry, Position } from 'geojson';
import { feedKey, type Observation } from './picture';

import { observationColors as colors } from './observation-markers';
import { terrainAltitude } from './geoid';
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

function destination(origin: [number, number], metres: number, bearing: number): [number, number] {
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
  const { observer, azimuth, elevation } = measurement;
  if (azimuth.error >= 180) return [];
  const altitude = terrainAltitude({ ...observer, altitude: observer.altitude.value });
  if (altitude === undefined) return [];
  const origin: [number, number] = [observer.longitude, observer.latitude];
  const metresPerPixel = 40_075_017 * Math.cos(observer.latitude * Math.PI / 180) / (512 * 2 ** map.getZoom());
  const terrain = map.getTerrain();
  const sampleTerrain = terrain && map.isSourceLoaded(terrain.source);
  const bounds = map.getBounds();
  const groundAt = (point: [number, number]) =>
    sampleTerrain && bounds.contains(point) ? map.queryTerrainElevation(point) : null;
  const key = feedKey(row);
  if (measurement.type === 'bearing-range') {
    if (terrain && !sampleTerrain) return [];
    const observerGround = groundAt(origin) ?? 0;
    if (altitude <= observerGround) return [];
    const radii = new Set([Math.max(0, measurement.range.value - measurement.range.error),
      measurement.range.value + measurement.range.error]);
    const bearings = new Set([azimuth.value - azimuth.error, azimuth.value + azimuth.error]);
    const guide: FeatureCollection['features'] = [{
      type: 'Feature', geometry: { type: 'Point', coordinates: origin },
      properties: { type: 'elevation-guide', observationKey: key, altitude, opacity: 1, origin: true }
    }];
    for (const distance of radii) {
      for (const angle of distance ? bearings : [azimuth.value]) {
        const corner = destination(origin, distance, angle);
        const ground = groundAt(corner);
        if (terrain && ground === null) continue;
        const endHeight = (ground ?? 0) + 0.25;
        // Solid-looking native symbols follow the edges in both map projections.
        const steps = Math.min(160, Math.max(2, Math.ceil(Math.hypot(distance, altitude - endHeight) / (2 * metresPerPixel))));
        for (let step = 1; step <= steps; step++) {
          const progress = step / steps;
          const coordinates = destination(origin, distance * progress, angle);
          const height = altitude + (endHeight - altitude) * progress;
          const surface = groundAt(coordinates);
          if (surface !== null && height < surface) continue;
          guide.push({ type: 'Feature', geometry: { type: 'Point', coordinates },
            properties: { type: 'elevation-guide', observationKey: key, altitude: height, opacity: 0.92 } });
        }
      }
    }
    return guide;
  }
  if (!elevation) return [];
  // A short angular guide shows direction and spread without implying range.
  const extent = Math.max(0.1, 100 * metresPerPixel);
  const angles = new Set([
    Math.max(-90, elevation.value - elevation.error),
    elevation.value,
    Math.min(90, elevation.value + elevation.error)
  ]);
  const features: FeatureCollection['features'] = [];
  for (const angle of angles) {
    const radians = angle * Math.PI / 180;
    const horizontal = Math.cos(radians), vertical = Math.sin(radians);
    let previous = 0;
    for (let index = 0; index <= 16; index++) {
      // The first point is the historical observer location, even when its
      // detection marker is placed in the range sector.
      const distance = extent * index / 16;
      const coordinates = destination(origin, distance * horizontal, azimuth.value);
      const height = altitude + distance * vertical;
      const ground = groundAt(coordinates);
      if (ground !== null && height <= ground) {
        if (!index) break;
        // Refine the first sampled crossing without extending the ray beyond it.
        let above = previous, below = distance;
        for (let step = 0; step < 8; step++) {
          const mid = (above + below) / 2;
          const midpoint = destination(origin, mid * horizontal, azimuth.value);
          const surface = groundAt(midpoint);
          if (surface !== null && altitude + mid * vertical <= surface) below = mid;
          else above = mid;
        }
        const contact = destination(origin, below * horizontal, azimuth.value);
        features.push({
          type: 'Feature', geometry: { type: 'Point', coordinates: contact },
          properties: { type: 'elevation-guide', observationKey: key,
            altitude: (groundAt(contact) ?? ground) + 0.25, opacity: 0.8 }
        });
        break;
      }
      if (index || angle === elevation.value) features.push({
        type: 'Feature', geometry: { type: 'Point', coordinates },
        properties: { type: 'elevation-guide', observationKey: key, altitude: height,
          opacity: (1 - index / 19) * (angle === elevation.value ? 0.93 : 0.66) }
      });
      previous = distance;
    }
  }
  return features;
}

export function ObservationShapes({ map, rows, focused, altitudeRevision }: {
  map: ViewportMap | null; rows: Observation[]; focused: readonly string[]; altitudeRevision: number;
}) {
  const [cameraRevision, setCameraRevision] = useState(0);
  const bearings = useMemo(() => rows.flatMap(row =>
    row.payload.measurement.type === 'bearing' ? [{ id: feedKey(row), measurement: row.payload.measurement }] : []
  ), [rows]);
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
    features: rows.flatMap(row => {
      const { payload: { measurement }, observationId } = row;
      const properties = { color: colors[measurement.type], type: measurement.type, observationKey: feedKey(row) };
      const shapes: FeatureCollection['features'] = [];
      if (measurement.type !== 'point' && measurement.type !== 'bearing')
        shapes.push({ type: 'Feature', id: observationId, geometry: measurementGeometry(measurement), properties });
      if (measurement.type === 'point') {
        const geometry = horizontalFootprint(measurement);
        if (geometry) shapes.push({ type: 'Feature', id: observationId + ':position', geometry,
          properties: { ...properties, type: 'position-error' } });
      }
      return shapes;
    })
  }), [rows]);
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
