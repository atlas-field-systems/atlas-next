import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { attachInteractions, attachMapControls, createViewport, parseCoordinate } from '@ridgeline/map';
import type { CoordinateFormat, Entity, MapFeature, Viewport } from '@ridgeline/map';
import { altitudeConversionUnavailable, useTerrainAltitudes, terrainAltitude } from './geoid';
import { attachEntities } from '@ridgeline/map/entities';
import { LngLat, LngLatBounds, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { renderSymbol } from 'sidc-kit';
import { assetName, type Asset, type AssetType } from './picture';
import { decorateSymbol, type SelectionState, type SelectionTreatment } from './selection';
import { basemapFor, type BasemapPreference } from './basemap';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@ridgeline/map/style.css';
import './map.css';
import { ObservationShapes, observationAt } from './ObservationShapes';
import { altitudeAnchor, observationColors, observationFeature, observationFeatureId, observationIcon, observationIconDefinition } from './observation-markers';
import { feedKey, type Observation, type ObservationType } from './picture';
import { WaypointLayer, type TaskControls } from './WaypointLayer';
import { createGeoEditor, type GeoEditor, type GeoFeature } from './geo-drawing';
import { saveGeometry } from './geo-features';

export interface AssetMapProps {
  geoFeatures?: readonly GeoFeature[];
  selectedGeoId?: string | null;
  onGeoSelect?: (featureId: string | null) => void;
  onGeoOpen?: () => void;
  onGeoEditor?: (editor: GeoEditor | null) => void;
  observations: Observation[];
  selectedObservation?: string | null;
  onObservationSelect: (key: string) => void;
  focusedObservations: readonly string[];
  assets: readonly Asset[];
  selectedAssetId?: string | null;
  onSelect: (assetId: string | null) => void;
  onOpenAsset?: (assetId: string) => void;
  onVisibleAssetIdsChange?: (assetIds: readonly string[]) => void;
  waypoints?: TaskControls;
  selectionTreatment?: SelectionTreatment;
  basemapPreference?: BasemapPreference;
  showAssetLabels?: boolean;
  coordinateFormat?: CoordinateFormat;
  projection?: 'flat' | 'globe';
  terrain?: boolean;
  showAircraft3d?: boolean;
  cameraTerrainVisibility?: boolean;
  selectedCameraRange?: number;
  attentionIds?: ReadonlySet<string>;
  className?: string;
}

export interface AssetMapHandle {
  centerOnAsset: (assetId: string) => void;
}

type AssetFeatureProperties = {
  name?: string;
  inContact?: boolean | null;
  attention?: boolean;
  icon?: string;
  kind?: 'asset' | 'geo' | 'observation';
  observationKey?: string;
};

// These are stable friendly SIDCs rendered through SIDC Kit. The map chooses
// the platform shape from Protocol's Asset type, while the application owns
// the Asset identity shown beside it.
const sidcs: Record<AssetType, string> = {
  quadcopter: '130301000011030000000000000000',
  'fixed-wing': '130301000011010000000000000000',
  rover: '130315000016040024000000000000',
  sensor: '130315000022010000000000000000'
};

const symbols = new Map<string, string>();
export function assetSymbolUrl(
  type: AssetType,
  stale = false,
  treatment: SelectionTreatment = 'corners',
  state?: SelectionState,
  attention = false
) {
  const key = symbolKey(type, stale, treatment, state, attention);
  const cached = symbols.get(key);
  if (cached) return cached;
  const symbol = renderSymbol(sidcs[type], { size: 52 });
  const { width, height } = symbol.size ?? { width: 64, height: 64 };
  const badge = `<g transform="translate(${width - 9} 0)"><path d="M7 0l7 14H0z" fill="#edb965"/><path d="M7 4v5m0 1v2" stroke="#292722" stroke-width="2"/></g>`;
  const base = stale
    ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 6}" height="${height}" viewBox="0 0 ${width + 6} ${height}"><g opacity=".5">${symbol.svg}</g>${badge}</svg>`
    : attention
      ? `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 6}" height="${height}" viewBox="0 0 ${width + 6} ${height}">${symbol.svg}${badge}</svg>`
      : symbol.svg;
  const svg = state ? decorateSymbol(base, width + (stale || attention ? 6 : 0), height, treatment, state) : base;
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  symbols.set(key, url);
  return url;
}

function symbolKey(type: AssetType, stale: boolean, treatment: SelectionTreatment, state?: SelectionState, attention = false) {
  return type + (stale ? '-stale' : '') + (attention ? '-attention' : '') + (state ? '-' + treatment + '-' + state : '');
}

function featureFor(
  asset: Asset,
  treatment: SelectionTreatment,
  state?: SelectionState,
  attention = false,
  entity?: Entity
): MapFeature<AssetFeatureProperties> | undefined {
  const position = asset.reports.position;
  if (!position) return;
  const name = assetName(asset);
  const inContact = asset.inContact;
  return {
    type: 'Feature',
    id: asset.assetId,
    geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
    ...(entity && { entity }),
    properties: {
      name,
      inContact,
      icon: symbolKey(asset.description.type, inContact === false, treatment, state, attention),
      attention,
      kind: 'asset'
    }
  };
}

function aircraftEntity(asset: Asset, terrainVisibility: boolean, cameraRange?: number): Entity | undefined {
  const { position, camera } = asset.reports;
  const type = asset.description.type;
  if (!position || (type !== 'quadcopter' && type !== 'fixed-wing')) return;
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

function iconDefinition(
  type: AssetType,
  stale: boolean,
  treatment: SelectionTreatment,
  state?: SelectionState,
  attention = false
) {
  const image = new Image();
  image.src = assetSymbolUrl(type, stale, treatment, state, attention);
  return image.decode().then(() => ({ image, url: image.src, pixelRatio: 2 }));
}

/**
 * Map-only Asset surface. Selection and the details panel stay application
 * owned, while Ridgeline owns map interaction and its overlap picker.
 */
export const AssetMap = forwardRef<AssetMapHandle, AssetMapProps>(function AssetMap(
  {
    assets,
    observations,
    focusedObservations,
    selectedObservation,
    onObservationSelect,
    geoFeatures = [],
    selectedGeoId,
    onGeoSelect,
    onGeoEditor,
    onGeoOpen,
    selectedAssetId,
    onSelect,
    onOpenAsset,
    onVisibleAssetIdsChange,
    waypoints,
    selectionTreatment = 'corners',
    basemapPreference = { kind: 'topographic' },
    showAssetLabels = true,
    coordinateFormat = 'dd',
    projection = 'flat',
    terrain = false,
    showAircraft3d = false,
    cameraTerrainVisibility = false,
    selectedCameraRange,
    attentionIds = new Set<string>(),
    className
  },
  ref
) {
  const [hoveredId, setHoveredId] = useState<string | undefined>();
  const [coordinateError, setCoordinateError] = useState('');
  const [cameraStatus, setCameraStatus] = useState('');
  const hostRef = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<Viewport<AssetFeatureProperties> | null>(null);
  const selectedRef = useRef<string | null | undefined>(selectedAssetId);
  const openRef = useRef(onOpenAsset);
  const selectRef = useRef(onSelect);
  const visibleRef = useRef(onVisibleAssetIdsChange);
  const labelsRef = useRef(showAssetLabels);
  labelsRef.current = showAssetLabels;
  const framedRef = useRef(false);
  const [map, setMap] = useState<import('maplibre-gl').Map | null>(null);
  const geoEditorRef = useRef<GeoEditor | null>(null);
  const geoCallbacks = useRef({ onGeoOpen, onGeoSelect });
  geoCallbacks.current = { onGeoOpen, onGeoSelect };
  const selected = assets.find((asset) => asset.assetId === selectedAssetId);
  const observationSelectRef = useRef(onObservationSelect);
  observationSelectRef.current = onObservationSelect;
  const altitudePositions = useMemo(() => [
    ...observations.flatMap(row => {
      const anchor = altitudeAnchor(row);
      return anchor ? [anchor] : [];
    }),
    ...(showAircraft3d ? assets.flatMap(({ description, reports: { position } }) =>
      position && (description.type === 'quadcopter' || description.type === 'fixed-wing') ? [position] : []) : [])
  ], [assets, observations, showAircraft3d]);
  const altitudeRevision = useTerrainAltitudes(altitudePositions);
  const selectedPosition = selected?.reports.position;
  const heightUnavailable = showAircraft3d && selectedPosition &&
    (selected.description.type === 'quadcopter' || selected.description.type === 'fixed-wing') &&
    altitudeConversionUnavailable(selectedPosition);
  const cameraAssetId = showAircraft3d && selected?.inContact === true &&
    selected.reports.camera && selectedCameraRange &&
    (selected.description.type === 'quadcopter' || selected.description.type === 'fixed-wing')
    ? selected.assetId : undefined;
  const movable = selected?.inContact && selected.description.commands.includes('move-to')
    ? selected
    : undefined;
  const waypointRef = useRef({ movable, waypoints });
  waypointRef.current = { movable, waypoints };
  const closeWaypointMenu = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    closeWaypointMenu.current?.();
  }, [movable?.assetId]);
  selectedRef.current = selectedAssetId;
  openRef.current = onOpenAsset;
  selectRef.current = onSelect;
  visibleRef.current = onVisibleAssetIdsChange;

  useImperativeHandle(
    ref,
    () => ({
      centerOnAsset(assetId) {
        const feature = viewportRef.current?.getFeature(assetId);
        if (feature?.geometry.type === 'Point') {
          viewportRef.current?.setCamera(
            { center: feature.geometry.coordinates as [number, number] },
            { duration: 0 }
          );
        }
      }
    }),
    []
  );

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    setWorkerUrl(workerUrl);
    const viewport = createViewport<AssetFeatureProperties>({
      container: host,
      basemap: basemapFor(basemapPreference),
      terrain,
      projection,
      hillshade: true,
      hillshadeOptions: { intensity: 0.2, shadowColor: '#202b24', highlightColor: '#b1b6a3' },
      camera: { center: [-98.5795, 39.8283], zoom: 3.2 },
      name: (feature) => feature.properties.name ?? '',
      style: (feature) => ({
        ...(feature.properties.kind === 'geo' && {
          color: '#c9dbc4', fillColor: '#a5bd91', fillOpacity: 0.12, lineWidth: 2, dashed: true
        }),
        icon: feature.properties.icon ?? '',
        iconSize: 0.75,
        ...(feature.properties.kind !== 'geo' && { circleVisible: false, pickRadius: 12 }),
        ...(feature.properties.kind === 'observation' && { color: '#8bdccf' }),
        label: feature.properties.kind !== 'asset'
          ? feature.properties.name ?? ''
          : labelsRef.current ? `${feature.properties.inContact === false || feature.properties.attention ? '⚠ ' : ''}${feature.properties.name ?? ''}` : '',
        labelStyle: {
          size: 11,
          color: feature.properties.kind === 'observation' ? '#ddede7' : feature.properties.inContact === false ? '#e5b76a' : '#f5f2e9',
          haloColor: '#151918',
          haloWidth: 2,
          offset: [0, 1.4]
        },
        selected: {
          enabled: feature.properties.kind === 'geo',
          color: '#f5f2e9',
          lineWidth: 3,
          fillColor: '#a5bd91',
          fillOpacity: 0.22
        },
        hover: { enabled: false }
      }),
      onError: (error) => console.warn('Atlas map error', error)
    });
    attachEntities(viewport);
    viewportRef.current = viewport;
    const geoEditor = createGeoEditor(viewport, saveGeometry, id => geoCallbacks.current.onGeoSelect?.(id));
    geoEditorRef.current = geoEditor;
    onGeoEditor?.(geoEditor);
    setMap(viewport.map);
    const interactions = attachInteractions(viewport, {
      picker: true,
      hover: true,
      visualFeedback: true,
      contextMenu({ lngLat, originalEvent, features }) {
        const { movable: asset, waypoints: controls } = waypointRef.current;
        if (!selectedRef.current && !features.length && geoCallbacks.current.onGeoOpen) {
          const menu = document.createElement('div');
          menu.setAttribute('role', 'menu');
          for (const kind of ['point', 'line', 'area'] as const) {
            const button = document.createElement('button');
            button.setAttribute('role', 'menuitem');
            button.textContent = 'Draw ' + kind;
            button.onclick = () => {
              interactions.close();
              geoCallbacks.current.onGeoOpen?.();
              geoEditor.start(kind, undefined, [lngLat.lng, lngLat.lat]);
            };
            menu.append(button);
          }
          return { element: menu, anchor: 'geographic' };
        }
        if (!asset || !controls?.connected) return null;
        const point = { latitude: lngLat.lat, longitude: new LngLat(lngLat.lng, lngLat.lat).wrap().lng };
        if (originalEvent.shiftKey) {
          controls.place(asset, point);
          return null;
        }
        const menu = document.createElement('div');
        menu.setAttribute('role', 'menu');
        const button = document.createElement('button');
        button.setAttribute('role', 'menuitem');
        button.textContent = 'Move To';
        button.onclick = () => {
          const { movable, waypoints } = waypointRef.current;
          if (movable?.assetId === asset.assetId) waypoints?.place(movable, point);
          interactions.close();
        };
        menu.append(button);
        const pin = document.createElement('span');
        pin.className = 'atlas-destination-pin';
        pin.setAttribute('aria-hidden', 'true');
        const marker = new Marker({ element: pin }).setLngLat(lngLat).addTo(viewport.map);
        closeWaypointMenu.current = interactions.close;
        return {
          element: menu,
          anchor: 'geographic',
          dispose: () => {
            marker.remove();
            closeWaypointMenu.current = undefined;
          }
        };
      }
    });
    const reportVisible = () => {
      const canvas = viewport.map.getCanvas();
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (!width || !height) return;
      const ids = viewport
        .queryFeatures([
          { x: 0, y: 0 },
          { x: width, y: height }
        ])
        .features.filter(feature => feature.properties.kind === 'asset').map(feature => feature.id);
      visibleRef.current?.(ids);
    };
    const observer = new ResizeObserver(() => viewport.map.resize());
    observer.observe(host);
    const clearHover = () => setHoveredId(undefined);
    viewport.map.getCanvas().addEventListener('mouseleave', clearHover);
    const subscriptions = [
      viewport.on('hover', ({ features }) => setHoveredId(features[0]?.id)),
      viewport.on('selectionrequest', ({ ids }) => {
        const id = ids[0] ? String(ids[0]) : null;
        const properties = id ? viewport.getFeature(id)?.properties : undefined;
        if (properties?.observationKey) observationSelectRef.current(properties.observationKey);
        else if (properties?.kind === 'geo') geoCallbacks.current.onGeoSelect?.(id);
        else if (!id) {
          geoCallbacks.current.onGeoSelect?.(null);
          selectRef.current(null);
        } else selectRef.current(id);
      }),
      viewport.on('click', ({ point, features, attachments }) => {
        if (features.length || attachments.length || geoEditor.getState().active) return;
        const key = observationAt(viewport.map, point);
        if (key) observationSelectRef.current(key);
      }),
      viewport.on('camerachange', reportVisible),
      viewport.on('datachange', reportVisible)
    ];
    const doubleClick = (event: MouseEvent) => {
      if (event.target !== viewport.map.getCanvas()) return;
      const bounds = viewport.map.getCanvas().getBoundingClientRect();
      const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      const found = viewport.queryFeatures([
        { x: point.x - 8, y: point.y - 8 },
        { x: point.x + 8, y: point.y + 8 }
      ]).features;
      const assetId = found.length === 1 && found[0].properties.kind === 'asset' ? found[0].id : undefined;
      if (!assetId) return;
      event.preventDefault();
      openRef.current?.(assetId);
    };
    viewport.map.on('dblclick', (event) => {
      if (viewport.queryFeatures([event.point, event.point]).features.length) event.preventDefault();
    });
    viewport.map.getCanvas().addEventListener('dblclick', doubleClick);
    for (const type of Object.keys(observationColors) as ObservationType[]) {
      for (const focused of [false, true]) {
        void observationIconDefinition(type, focused).then(icon => {
          if (viewportRef.current === viewport) viewport.registerIcon(observationIcon(type, focused), icon);
        }).catch(console.error);
      }
    }
    const types = Object.keys(sidcs) as AssetType[];
    void Promise.all(
      types.flatMap((type) =>
        [false, true].flatMap((stale) =>
          [false, true].flatMap((attention) => {
          const register = async (treatment: SelectionTreatment, state?: SelectionState) => {
            const icon = await iconDefinition(type, stale, treatment, state, attention);
            if (viewportRef.current === viewport)
              viewport.registerIcon(symbolKey(type, stale, treatment, state, attention), icon);
          };
          return [
            register('corners'),
            ...(['corners', 'outline'] as const).flatMap((treatment) => [
              register(treatment, 'selected'),
              register(treatment, 'hover')
            ])
          ];
          })
        )
      )
    )
      .then(() => {
        if (viewportRef.current === viewport) reportVisible();
      })
      .catch(console.error);
    return () => {
      viewport.map.getCanvas().removeEventListener('mouseleave', clearHover);
      viewport.map.getCanvas().removeEventListener('dblclick', doubleClick);
      observer.disconnect();
      subscriptions.forEach((unsubscribe) => unsubscribe());
      interactions.destroy();
      geoEditor.destroy();
      viewport.destroy();
      geoEditorRef.current = null;
      onGeoEditor?.(null);
      viewportRef.current = null;
      setMap(null);
    };
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!map || !viewport) return;
    const controls = attachMapControls(viewport, {
      navigation: true, scale: true, fullscreen: true,
      coordinates: { format: coordinateFormat, precision: coordinateFormat === 'dd' ? 5 : 2 },
      positions: { navigation: 'top-right', fullscreen: 'top-right', coordinates: 'bottom-left' }
    });
    return () => controls.destroy();
  }, [map, coordinateFormat]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!map || !viewport || !cameraAssetId) {
      setCameraStatus('');
      return;
    }
    const reportCoverage = () => {
      const state = viewport.getEntityState(cameraAssetId);
      if (state?.coverage === 'unavailable' || state?.placement === 'below-terrain') {
        setCameraStatus('Camera coverage unavailable');
      } else if (state?.placement === 'airborne' && state.coverage === 'ready') {
        setCameraStatus('Camera coverage');
      } else {
        setCameraStatus('Loading camera coverage…');
      }
    };
    reportCoverage();
    return viewport.on('entitychange', ({ ids }) => {
      if (ids.includes(cameraAssetId)) reportCoverage();
    });
  }, [map, cameraAssetId]);

  useEffect(() => {
    viewportRef.current?.configure({ projection, terrain,
      entityVisibility: { footprints: true, zones: true, groundLines: true }
    });
  }, [projection, terrain]);

  useEffect(() => {
    viewportRef.current?.configure({ basemap: basemapFor(basemapPreference) });
  }, [basemapPreference.kind, basemapPreference.customTileUrl]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    geoEditorRef.current?.sync(geoFeatures);
  }, [geoFeatures, map]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const positioned = assets
      .map((asset) =>
        featureFor(
          asset,
          selectionTreatment,
          asset.assetId === selectedAssetId ? 'selected' : asset.assetId === hoveredId ? 'hover' : undefined,
          attentionIds.has(asset.assetId),
          showAircraft3d
            ? aircraftEntity(asset, cameraTerrainVisibility, asset.assetId === selectedAssetId ? selectedCameraRange : undefined)
            : undefined
        )
      )
      .filter((feature) => feature !== undefined);
    viewport.upsert(positioned);
    const validIds = new Set(positioned.map(feature => feature.id));
    const existing = viewport.getFeatures().filter(feature => feature.properties.kind === 'asset').map(feature => feature.id);
    viewport.remove(existing.filter((id) => !validIds.has(id)));
    if (!framedRef.current && positioned.length) {
      const bounds = new LngLatBounds();
      for (const asset of assets) {
        const point = asset.reports.position;
        if (point) bounds.extend([point.longitude, point.latitude]);
      }
      if (bounds.getWest() === bounds.getEast() && bounds.getNorth() === bounds.getSouth()) {
        viewport.setCamera({ center: bounds.getCenter().toArray(), zoom: 14 });
      } else {
        viewport.fitBounds(bounds, { padding: 96 });
      }
      framedRef.current = true;
    }
  }, [assets, selectionTreatment, selectedAssetId, hoveredId, attentionIds, showAssetLabels, showAircraft3d, cameraTerrainVisibility, selectedCameraRange, altitudeRevision]);

  const observationFeatures = useMemo(() => observations.map(row => observationFeature(row,
    focusedObservations.includes(feedKey(row)) || hoveredId === observationFeatureId(row)
  )), [observations, focusedObservations, hoveredId, altitudeRevision]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const valid = new Set(observationFeatures.map(feature => feature.id));
    viewport.remove(viewport.getFeatures().filter(feature =>
      feature.properties.kind === 'observation' && !valid.has(feature.id)).map(feature => feature.id));
    viewport.upsert(observationFeatures);
  }, [observationFeatures]);

  const selectedObservationId = selectedObservation
    ? observationFeatures.find(feature => feature.properties.observationKey === selectedObservation)?.id : undefined;
  useEffect(() => {
    viewportRef.current?.setSelection([selectedAssetId, selectedGeoId, selectedObservationId].filter((id): id is string => Boolean(id)));
  }, [selectedAssetId, selectedGeoId, selectedObservationId]);

  const mapObservationKey = hoveredId ? observationFeatures.find(feature => feature.id === hoveredId)?.properties.observationKey : undefined;
  const shapeFocus = useMemo(() => mapObservationKey ? [...focusedObservations, mapObservationKey] : focusedObservations,
    [focusedObservations, mapObservationKey]);
  return (
    <div ref={hostRef} className={['atlas-map', className].filter(Boolean).join(' ')} aria-label="Asset map">
      <form className="map-coordinate-entry" onSubmit={event => {
        event.preventDefault();
        const input = new FormData(event.currentTarget).get('coordinates');
        if (typeof input !== 'string') return;
        try {
          const center = parseCoordinate(input);
          const zoom = Math.max(map?.getZoom() ?? 0, 12);
          viewportRef.current?.setCamera({ center, zoom });
          setCoordinateError('');
        } catch {
          setCoordinateError('Enter longitude, latitude.');
        }
      }}>
        <input name="coordinates" aria-label="Go to coordinates" placeholder="Longitude, latitude" required
          onChange={() => setCoordinateError('')} />
        <button type="submit">Go</button>
        {coordinateError && <small role="alert">{coordinateError}</small>}
      </form>
      {(heightUnavailable || (cameraAssetId && cameraStatus)) && <output className="map-camera-status">
        {heightUnavailable ? 'Aircraft height conversion unavailable' : cameraStatus}
      </output>}
      <ObservationShapes map={map} rows={observations} focused={shapeFocus} altitudeRevision={altitudeRevision} />
      <WaypointLayer map={map} assets={assets} selectedAssetId={selectedAssetId} controls={waypoints} />
    </div>
  );
});
