import { forwardRef, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { attachInteractions, attachMapControls, createViewport } from '@ridgeline/map';
import type { CoordinateFormat, Entity, MapFeature, Viewport } from '@ridgeline/map';
import { useTerrainAltitudes } from './geoid';
import { attachEntities } from '@ridgeline/map/entities';
import { LngLat, LngLatBounds, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { assetName, type Asset } from './picture';
import { assetSymbolKey, loadAssetSymbols, type SelectionState } from './asset-symbols';
import { aircraftEntity, aircraftStatusText, isAircraft, useAircraftStatus, type AircraftStatus } from './aircraft';
import { CoordinateEntry } from './CoordinateEntry';
import { basemapFor, darkBasemap, type BasemapPreference } from './basemap';
import { fetchCoreElevation, transformCoreMapRequest, useCoreMapData } from './map-data';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@ridgeline/map/style.css';
import './map.css';
import { ObservationShapes, observationAt } from './ObservationShapes';
import { altitudeAnchor, observationColors, observationFeature, observationFeatureId, observationIcon, observationIconDefinition } from './observation-markers';
import { feedKey, type Observation, type ObservationType } from './picture';
import { WaypointLayer, type TaskControls } from './WaypointLayer';
import { createGeoEditor, geoMapStyle, type GeoEditor, type GeoFeature } from './geo-drawing';
import { saveGeometry } from './geo-features';
import type { AreaCentre, OperatingArea } from '../../shared/map-geometry';

export interface AssetMapProps {
  geoFeatures?: readonly GeoFeature[];
  unreadableGeoFeatures: ReadonlyMap<string, string>;
  selectedGeoId?: string | null;
  onGeoSelect?: (featureId: string | null) => void;
  onGeoOpen?: () => void;
  onGeoEditor?: (editor: GeoEditor | null) => void;
  observations: Observation[];
  unreadableObservations: ReadonlyMap<string, string>;
  unreadableItems: readonly { label: string; position?: { longitude: number; latitude: number } }[];
  selectedObservation?: string | null;
  onObservationSelect: (key: string) => void;
  focusedObservations: readonly string[];
  assets: readonly Asset[];
  selectedAssetId?: string | null;
  onSelect: (assetId: string | null) => void;
  onOpenAsset?: (assetId: string) => void;
  onVisibleAssetIdsChange?: (assetIds: readonly string[]) => void;
  waypoints?: TaskControls;
  basemapPreference?: BasemapPreference;
  showAssetLabels?: boolean;
  coordinateFormat?: CoordinateFormat;
  projection?: 'flat' | 'globe';
  terrain?: boolean;
  showAircraft3d?: boolean;
  cameraTerrainVisibility?: boolean;
  selectedCameraRange?: number;
  /** Reports the selected aircraft's status whenever it changes. */
  onAircraftStatus?: (status: AircraftStatus | undefined) => void;
  attentionIds?: ReadonlySet<string>;
  operatingArea?: OperatingArea | null;
  onOperatingAreaPick?: (centre: AreaCentre) => OperatingArea | undefined;
  className?: string;
}

export interface AssetMapHandle {
  centerOnAsset: (assetId: string) => void;
  centerOn: (position: { longitude: number; latitude: number }) => void;
}

type AssetFeatureProperties = {
  name?: string;
  attention?: boolean;
  outOfContact?: boolean;
  icon?: string;
  kind?: 'asset' | 'geo' | 'observation';
  observationKey?: string;
  unreadable?: string;
};

function mapFeatureName({ name, unreadable, outOfContact, attention }: AssetFeatureProperties) {
  return [name, unreadable, outOfContact && 'Out of contact', attention && 'Needs attention'].filter(Boolean).join(' · ');
}

const outlineId = 'atlas-operating-area';

function outlineBounds({ bounds: { west, east, north, south }, centre }: OperatingArea) {
  if (east < west) {
    if (centre.longitude < 0) west -= 360;
    else east += 360;
  }
  return { west, east, north, south };
}

function featureFor(
  asset: Asset,
  state?: SelectionState,
  attention = false,
  entity?: Entity
): MapFeature<AssetFeatureProperties> | undefined {
  const position = asset.reports.position;
  if (!position) return;
  const outOfContact = asset.inContact === false;
  return {
    type: 'Feature',
    id: asset.assetId,
    geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
    ...(entity && { entity }),
    properties: {
      name: assetName(asset),
      outOfContact,
      icon: assetSymbolKey(asset.description.type, { stale: outOfContact, attention, state }),
      attention,
      kind: 'asset'
    }
  };
}

function frameAssets(viewport: Viewport<AssetFeatureProperties>, assets: readonly Asset[]) {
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
}

/**
 * Map-only Asset surface. Selection and the details panel stay application
 * owned, while Ridgeline owns map interaction and its overlap picker.
 */
export const AssetMap = forwardRef<AssetMapHandle, AssetMapProps>(/* max-lines: 431 */ function AssetMap(
  {
    assets,
    observations,
    unreadableObservations,
    unreadableItems,
    focusedObservations,
    selectedObservation,
    onObservationSelect,
    geoFeatures = [],
    unreadableGeoFeatures,
    selectedGeoId,
    onGeoSelect,
    onGeoEditor,
    onGeoOpen,
    selectedAssetId,
    onSelect,
    onOpenAsset,
    onVisibleAssetIdsChange,
    waypoints,
    basemapPreference = { kind: 'topographic' },
    showAssetLabels = true,
    coordinateFormat = 'dd',
    projection = 'flat',
    terrain = false,
    showAircraft3d = false,
    cameraTerrainVisibility = false,
    selectedCameraRange,
    onAircraftStatus,
    attentionIds = new Set<string>(),
    operatingArea,
    onOperatingAreaPick,
    className
  },
  ref
) {
  const [upsertAssets, setUpsertAssets] = useState<(features: MapFeature<AssetFeatureProperties>[]) => void>();
  const [hoveredId, setHoveredId] = useState<string | undefined>();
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
  const pickArea = useRef(onOperatingAreaPick);
  pickArea.current = onOperatingAreaPick;
  const placingArea = Boolean(onOperatingAreaPick);
  const mapData = useCoreMapData(map);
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
    ...(showAircraft3d ? assets.flatMap(asset => asset.reports.position && isAircraft(asset) ? [asset.reports.position] : []) : [])
  ], [assets, observations, showAircraft3d]);
  const altitudeRevision = useTerrainAltitudes(altitudePositions);
  const aircraftStatus = useAircraftStatus(map ? viewportRef.current : null, selected, showAircraft3d, selectedCameraRange);
  useEffect(() => onAircraftStatus?.(aircraftStatus), [onAircraftStatus, aircraftStatus]);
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
      centerOn({ longitude, latitude }) {
        viewportRef.current?.setCamera({ center: [longitude, latitude] }, { duration: 0 });
      },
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

  useEffect(/* max-lines: 191 */ () => {
    const host = hostRef.current;
    if (!host) return;
    setWorkerUrl(workerUrl);
    const viewport = createViewport<AssetFeatureProperties>({
      container: host,
      basemap: darkBasemap,
      terrain: false,
      projection,
      hillshade: false,
      elevation: { tiles: [] },
      fetchElevation: fetchCoreElevation,
      hillshadeOptions: { intensity: 0.2, shadowColor: '#202b24', highlightColor: '#b1b6a3' },
      camera: { center: [-98.5795, 39.8283], zoom: 3.2 },
      name: (feature) => mapFeatureName(feature.properties),
      style: (feature) => ({
        ...(feature.properties.kind === 'geo' && geoMapStyle),
        icon: feature.properties.icon ?? '',
        iconSize: 0.75,
        ...(feature.properties.kind !== 'geo' && { circleVisible: false, pickRadius: 12 }),
        ...(feature.properties.kind === 'observation' && { color: '#8bdccf' }),
        label: feature.properties.kind !== 'asset'
          ? mapFeatureName(feature.properties)
          : labelsRef.current ? `${feature.properties.attention ? '⚠ ' : ''}${feature.properties.name ?? ''}` : '',
        labelStyle: {
          size: 11,
          color: feature.properties.unreadable ? '#e5b76a'
            : feature.properties.kind === 'observation' ? '#ddede7' : '#f5f2e9',
          haloColor: '#151918',
          haloWidth: 3,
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
    viewport.map.setTransformRequest(transformCoreMapRequest);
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
    let lastVisible: string | undefined;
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
      const key = [...ids].sort().join(' ');
      if (key === lastVisible) return;
      lastVisible = key;
      visibleRef.current?.(ids);
    };
    // Rendered features can lag a data change by any amount (worker, fonts, tiles), so check
    // every drawn frame. reportVisible only notifies when the visible set changes.
    viewport.map.on('render', reportVisible);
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
        if (features.length || attachments.length || geoEditor.getState().active || pickArea.current) return;
        const key = observationAt(viewport.map, point);
        if (key) observationSelectRef.current(key);
      }),
      viewport.on('camerachange', reportVisible),
      viewport.on('datachange', reportVisible)
    ];
    const doubleClick = (event: MouseEvent) => {
      if (event.target !== viewport.map.getCanvas() || pickArea.current) return;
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
    loadAssetSymbols(viewport)
      .then(update => {
        if (viewportRef.current === viewport) setUpsertAssets(() => update);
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
    if (!map || !viewport || !placingArea) return;
    const release = viewport.acquireInteraction('operating-area');
    const click = ({ lngLat }: import('maplibre-gl').MapMouseEvent) => {
      const area = pickArea.current?.({ latitude: lngLat.lat, longitude: lngLat.wrap().lng });
      if (!area) return;
      const { west, east, north, south } = outlineBounds(area);
      const left = map.project([west, area.centre.latitude]);
      const right = map.project([east, area.centre.latitude]);
      if (left.dist(right) < 80) viewport.fitBounds([[west, south], [east, north]], { padding: 70, duration: 0 });
    };
    map.on('click', click);
    return () => { map.off('click', click); release(); };
  }, [map, placingArea]);

  const { west, east, north, south } = operatingArea ? outlineBounds(operatingArea) : {};
  useEffect(() => {
    if (!map || west === undefined || east === undefined || north === undefined || south === undefined) return;
    const data = {
      type: 'LineString' as const,
      coordinates: [[west, south], [east, south], [east, north], [west, north], [west, south]]
    };
    const draw = () => {
      if (map.getSource(outlineId)) return;
      map.addSource(outlineId, { type: 'geojson', data });
      map.addLayer({ id: outlineId, type: 'line', source: outlineId, paint: { 'line-color': '#b8d69d', 'line-width': 2 } });
    };
    map.on('style.load', draw);
    if (map.isStyleLoaded() || map.getLayer('rl:points')) draw();
    return () => {
      map.off('style.load', draw);
      if (map.getLayer(outlineId)) map.removeLayer(outlineId);
      if (map.getSource(outlineId)) map.removeSource(outlineId);
    };
  }, [map, west, east, north, south]);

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
    if (mapData) viewportRef.current?.configure({ elevation: mapData.elevation, hillshade: true });
  }, [mapData]);

  useEffect(() => {
    viewportRef.current?.configure({ projection, terrain: Boolean(mapData && terrain),
      entityVisibility: { footprints: true, zones: true, groundLines: true }
    });
  }, [projection, terrain, mapData]);

  useEffect(() => {
    viewportRef.current?.configure({ basemap: basemapFor(basemapPreference, mapData?.basemap) });
  }, [basemapPreference.kind, basemapPreference.customTileUrl, mapData]);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    geoEditorRef.current?.sync(geoFeatures, unreadableGeoFeatures);
  }, [geoFeatures, unreadableGeoFeatures, map]);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport || !upsertAssets) return;
    const positioned = assets
      .map((asset) =>
        featureFor(
          asset,
          asset.assetId === selectedAssetId ? 'selected' : asset.assetId === hoveredId ? 'hover' : undefined,
          attentionIds.has(asset.assetId),
          showAircraft3d
            ? aircraftEntity(asset, cameraTerrainVisibility, asset.assetId === selectedAssetId ? selectedCameraRange : undefined)
            : undefined
        )
      )
      .filter((feature) => feature !== undefined);
    upsertAssets(positioned);
    const validIds = new Set(positioned.map(feature => feature.id));
    const existing = viewport.getFeatures().filter(feature => feature.properties.kind === 'asset').map(feature => feature.id);
    viewport.remove(existing.filter((id) => !validIds.has(id)));
    if (!framedRef.current && positioned.length) {
      frameAssets(viewport, assets);
      framedRef.current = true;
    }
  }, [upsertAssets, assets, selectedAssetId, hoveredId, attentionIds, showAssetLabels, showAircraft3d, cameraTerrainVisibility, selectedCameraRange, altitudeRevision]);

  const observationFeatures = useMemo(() => observations.map(row => {
    const feature = observationFeature(row, focusedObservations.includes(feedKey(row)) || hoveredId === observationFeatureId(row));
    return { ...feature, properties: { ...feature.properties, unreadable: unreadableObservations.get(row.observationId) } };
  }), [observations, unreadableObservations, focusedObservations, hoveredId, altitudeRevision]);
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const valid = new Set(observationFeatures.map(feature => feature.id));
    viewport.remove(viewport.getFeatures().filter(feature =>
      feature.properties.kind === 'observation' && !valid.has(feature.id)).map(feature => feature.id));
    viewport.upsert(observationFeatures);
  }, [map, observationFeatures]);

  useEffect(() => {
    if (!map) return;
    const markers = unreadableItems.flatMap(({ label, position }) => {
      if (!position) return [];
      const element = document.createElement('span');
      element.className = 'unreadable-map-marker warning';
      element.textContent = label;
      element.setAttribute('role', 'img');
      element.setAttribute('aria-label', label);
      return [new Marker({ element, anchor: 'bottom' }).setLngLat([position.longitude, position.latitude]).addTo(map)];
    });
    return () => markers.forEach(marker => marker.remove());
  }, [map, unreadableItems]);

  const selectedObservationId = selectedObservation
    ? observationFeatures.find(feature => feature.properties.observationKey === selectedObservation)?.id : undefined;
  useEffect(() => {
    viewportRef.current?.setSelection([selectedAssetId, selectedGeoId, selectedObservationId].filter((id): id is string => Boolean(id)));
  }, [selectedAssetId, selectedGeoId, selectedObservationId]);

  const mapObservationKey = hoveredId ? observationFeatures.find(feature => feature.id === hoveredId)?.properties.observationKey : undefined;
  const shapeFocus = useMemo(() => mapObservationKey ? [...focusedObservations, mapObservationKey] : focusedObservations,
    [focusedObservations, mapObservationKey]);
  return (
    <div ref={hostRef} className={['atlas-map', placingArea && 'placing-operating-area', className].filter(Boolean).join(' ')} aria-label="Asset map">
      <CoordinateEntry onGo={center => viewportRef.current?.setCamera({ center, zoom: Math.max(map?.getZoom() ?? 0, 12) })} />
      {aircraftStatus && <output className={'map-camera-status is-' + aircraftStatus}>{aircraftStatusText[aircraftStatus]}</output>}
      <ObservationShapes map={map} rows={observations} focused={shapeFocus} altitudeRevision={altitudeRevision} />
      <WaypointLayer map={map} assets={assets} selectedAssetId={selectedAssetId} controls={waypoints} />
    </div>
  );
});
