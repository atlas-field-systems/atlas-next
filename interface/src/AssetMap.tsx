import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { attachInteractions, createViewport } from '@ridgeline/map';
import type { MapFeature, Viewport } from '@ridgeline/map';
import { LngLat, LngLatBounds, Marker, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { renderSymbol } from 'sidc-kit';
import { assetName, type Asset, type AssetType } from './picture';
import { decorateSymbol, type SelectionState, type SelectionTreatment } from './selection';
import { basemapFor, type BasemapPreference } from './basemap';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@ridgeline/map/style.css';
import './map.css';
import { ObservationShapes } from './ObservationShapes';
import { ObservationPoints } from './Observations';
import type { Observation } from './picture';
import { WaypointLayer, type TaskControls } from './WaypointLayer';
import { createGeoEditor, type GeoEditor, type GeoFeature } from './geo-drawing';
import { saveGeometry } from './geo-features';

export interface AssetMapProps {
  geoFeatures?: readonly GeoFeature[];
  selectedGeoId?: string | null;
  onGeoSelect?: (featureId: string | null) => void;
  onGeoOpen?: () => void;
  onGeoEditor?: (editor: GeoEditor | null) => void;
  observations?: Observation[];
  assets: readonly Asset[];
  selectedAssetId?: string | null;
  onSelect: (assetId: string | null) => void;
  onOpenAsset?: (assetId: string) => void;
  onVisibleAssetIdsChange?: (assetIds: readonly string[]) => void;
  waypoints?: TaskControls;
  selectionTreatment?: SelectionTreatment;
  basemapPreference?: BasemapPreference;
  showAssetLabels?: boolean;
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
  kind?: 'asset' | 'geo';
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
  attention = false
): MapFeature<AssetFeatureProperties> | undefined {
  const position = asset.reports.position;
  if (!position) return;
  const name = assetName(asset);
  const inContact = asset.inContact;
  return {
    type: 'Feature',
    id: asset.assetId,
    geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
    properties: {
      name,
      inContact,
      icon: symbolKey(asset.description.type, inContact === false, treatment, state, attention),
      attention,
      kind: 'asset'
    }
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
    attentionIds = new Set<string>(),
    className
  },
  ref
) {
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
  const geoEditorRef = useRef<GeoEditor | null>(null);
  const geoCallbacks = useRef({ onGeoOpen, onGeoSelect });
  geoCallbacks.current = { onGeoOpen, onGeoSelect };
  const selected = assets.find((asset) => asset.assetId === selectedAssetId);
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
      terrain: false,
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
        radius: feature.properties.inContact === false ? 7 : 9,
          label: feature.properties.kind === 'geo'
            ? feature.properties.name ?? ''
            : labelsRef.current ? `${feature.properties.inContact === false || feature.properties.attention ? '⚠ ' : ''}${feature.properties.name ?? ''}` : '',
        labelStyle: {
          size: 11,
          color: feature.properties.inContact === false ? '#e5b76a' : '#f5f2e9',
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
    // Ridgeline draws its point layer beneath icons. Keep its picking radius
    // while letting the SIDC alone provide the visible marker.
    const hidePointPaint = () => {
      const map = viewport.map;
      if (!map.getLayer('rl:points')) return;
      for (const paint of ['circle-opacity', 'circle-stroke-opacity'] as const) {
        const opacity: import('maplibre-gl').ExpressionSpecification = ['case', ['all', ['==', ['get', '_rl_icon'], ''],
          ['!', ['boolean', ['feature-state', 'editing'], false]]], 1, 0];
        if (JSON.stringify(map.getPaintProperty('rl:points', paint)) !== JSON.stringify(opacity))
          map.setPaintProperty('rl:points', paint, opacity);
      }
    };
    viewport.map.on('styledata', hidePointPaint);
    hidePointPaint();
    viewportRef.current = viewport;
    const geoEditor = createGeoEditor(viewport, saveGeometry, id => geoCallbacks.current.onGeoSelect?.(id));
    geoEditorRef.current = geoEditor;
    onGeoEditor?.(geoEditor);
    setMap(viewport.map);
    const interactions = attachInteractions(viewport, {
      picker: true,
      hover: true,
      visualFeedback: true,
      anchorContextMenu: true,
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
          return menu;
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
        .features.map((feature) => feature.id);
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
        if (id && viewport.getFeature(id)?.properties.kind === 'geo') geoCallbacks.current.onGeoSelect?.(id);
        else if (!id) {
          geoCallbacks.current.onGeoSelect?.(null);
          selectRef.current(null);
        } else selectRef.current(id);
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
    const syncSelection = () => {
      viewport.setSelection(selectedRef.current ? [selectedRef.current] : []);
      reportVisible();
    };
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
        if (viewportRef.current === viewport) syncSelection();
      })
      .catch(console.error);
    return () => {
      viewport.map.getCanvas().removeEventListener('mouseleave', clearHover);
      viewport.map.getCanvas().removeEventListener('dblclick', doubleClick);
      viewport.map.off('styledata', hidePointPaint);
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
          attentionIds.has(asset.assetId)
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
        viewport.fitBounds(bounds, { padding: 64 });
      }
      framedRef.current = true;
    }
  }, [assets, selectionTreatment, selectedAssetId, hoveredId, attentionIds, showAssetLabels]);

  useEffect(() => {
    viewportRef.current?.setSelection([selectedAssetId, selectedGeoId].filter((id): id is string => Boolean(id)));
  }, [selectedAssetId, selectedGeoId]);

  return (
    <div ref={hostRef} className={['atlas-map', className].filter(Boolean).join(' ')} aria-label="Asset map">
      {observations && <ObservationShapes map={map} rows={observations} />}
      {observations && <ObservationPoints map={map} rows={observations} />}
      <WaypointLayer map={map} assets={assets} selectedAssetId={selectedAssetId} controls={waypoints} />
    </div>
  );
});
