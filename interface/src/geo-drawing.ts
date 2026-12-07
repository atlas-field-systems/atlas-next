import { attachDrawing, RidgelineError, type DrawingPosition, type DrawingTool } from '@ridgeline/map';
import type { MapFeature, Viewport } from '@ridgeline/map';
import { LngLat } from 'maplibre-gl';
import { geoLabel, type GeoFeature, type GeoGeometry, saveGeometry } from './geo-features';

export type { GeoFeature, GeoGeometry, GeoKind } from './geo-features';

export type GeoProperties = { name?: string; kind?: 'geo' | 'asset' | 'observation'; unreadable?: string };

export type GeoTool = 'point' | 'area' | Exclude<DrawingTool, 'polygon'>;
export type GeoEditorState = {
  active: boolean;
  error?: string;
  canUndo: boolean;
  canRedo: boolean;
  length: number;
  area?: number;
};

export interface GeoEditor {
  start: (kind: GeoTool, name?: string, at?: DrawingPosition) => void;
  edit: (id: string, name?: string) => void;
  setName: (name: string) => void;
  cancel: () => void;
  finish: () => Promise<boolean>;
  remove: (id: string) => void;
  undo: () => void;
  redo: () => void;
  getState: () => GeoEditorState;
  subscribe: (listener: () => void) => () => boolean;
  sync: (features: readonly GeoFeature[], unreadable: ReadonlyMap<string, string>) => void;
  destroy: () => void;
}

export const geoMapStyle = {
  color: '#c9dbc4', fillColor: '#a5bd91', fillOpacity: 0.12, lineWidth: 2, dashed: true
};

export function mapGeometry(geometry: GeoGeometry): MapFeature<GeoProperties>['geometry'] {
  if (geometry.kind === 'point') {
    const [point] = geometry.vertices;
    return { type: 'Point', coordinates: [point.longitude, point.latitude] };
  }
  if (geometry.kind === 'line') {
    return {
      type: 'LineString',
      coordinates: geometry.vertices.map(point => [point.longitude, point.latitude])
    };
  }
  return {
    type: 'Polygon',
    coordinates: [[...geometry.vertices.map(point => [point.longitude, point.latitude]), [
      geometry.vertices[0].longitude,
      geometry.vertices[0].latitude
    ]]]
  };
}

function dateLineDrawing(geometry: GeoGeometry, label: string): MapFeature<GeoProperties>['drawing'] {
  if (geometry.kind === 'point') return;
  const vertices = geometry.vertices.map(({ longitude, latitude }): DrawingPosition => [longitude, latitude]);
  const crosses = vertices.some(([longitude], index) => {
    const next = vertices[index + 1] ?? (geometry.kind === 'area' ? vertices[0] : undefined);
    return next && Math.abs(longitude - next[0]) > 180;
  });
  if (crosses) return {
    version: 1,
    shape: { kind: geometry.kind === 'area' ? 'polygon' : 'line', vertices },
    style: { ...geoMapStyle, label }
  };
}

function geoGeometry(feature: MapFeature<GeoProperties>): GeoGeometry | null {
  const geometry = feature.geometry;
  if (geometry.type === 'Point') {
    return { kind: 'point', vertices: [{ longitude: geometry.coordinates[0], latitude: geometry.coordinates[1] }], name: feature.properties.name };
  }
  if (geometry.type === 'LineString') {
    return { kind: 'line', vertices: geometry.coordinates.map(([longitude, latitude]) => ({ longitude, latitude })), name: feature.properties.name };
  }
  if (geometry.type === 'Polygon') {
    const ring = geometry.coordinates[0] ?? [];
    return { kind: 'area', vertices: ring.slice(0, -1).map(([longitude, latitude]) => ({ longitude, latitude })), name: feature.properties.name };
  }
  return null;
}

// max-lines: 196
export function createGeoEditor(
  viewport: Viewport<GeoProperties>,
  persist: typeof saveGeometry,
  onSaved: (id: string | null) => void
): GeoEditor {
  let name = '';
  let error: string | undefined;
  let state: GeoEditorState = { active: false, canUndo: false, canRedo: false, length: 0 };
  let pointRelease: (() => void) | undefined;
  let pointRequest: AbortController | undefined;
  let latest: readonly GeoFeature[] = [];
  let latestWarnings: ReadonlyMap<string, string> = new Map();
  let appliedWarnings = latestWarnings;
  let applied = new Map<string, GeoFeature>();
  let tempId: string | undefined;
  let submitting = false;
  let cancelWhenSettled = false;
  let disposed = false;
  const listeners = new Set<() => void>();
  const drawing = attachDrawing(viewport, {
    tools: ['line', 'polygon', 'rectangle', 'circle', 'arrow'],
    snapping: { vertices: true, edges: true },
    defaults: { color: '#a5bd91', fillColor: '#a5bd91', fillOpacity: 0.16, lineWidth: 2 },
    createFeature() {
      tempId = crypto.randomUUID();
      return { id: tempId, properties: { kind: 'geo' as const } };
    },
    canEdit: feature => feature.properties.kind === 'geo',
    async submit(change, signal) {
      const id = change.before?.id ?? null;
      const geometry = change.after && geoGeometry(change.after);
      if (change.kind !== 'delete' && !geometry) return { accepted: false, reason: 'Unsupported geometry' };
      if (geometry) {
        if (name.trim()) geometry.name = name.trim();
        else delete geometry.name;
      }
      submitting = true;
      try {
        const saved = await persist(id, geometry ?? null, signal);
        if (!signal.aborted && !cancelWhenSettled) onSaved(change.kind === 'delete' ? null : saved);
        return { accepted: true };
      } catch (problem) {
        return { accepted: false, reason: problem instanceof Error ? problem.message : 'Save failed' };
      } finally {
        submitting = false;
      }
    }
  });

  function sync(features: readonly GeoFeature[], warnings: ReadonlyMap<string, string>) {
    latest = features;
    latestWarnings = warnings;
    if (submitting || drawing.getState().phase === 'pending' || disposed) return;
    const next = new Map(features.map(row => [row.featureId, row]));
    const changed = features.filter(row =>
      applied.get(row.featureId) !== row || appliedWarnings.get(row.featureId) !== warnings.get(row.featureId));
    const removed = [...applied.keys()].filter(id => !next.has(id));
    applied = next;
    appliedWarnings = warnings;
    const ordinary: MapFeature<GeoProperties>[] = [];
    for (const row of changed) {
      const name = geoLabel(row);
      const unreadable = warnings.get(row.featureId);
      const feature: MapFeature<GeoProperties> = {
        type: 'Feature', id: row.featureId, geometry: mapGeometry(row.geometry),
        properties: { kind: 'geo', name, unreadable }
      };
      const drawing = dateLineDrawing(row.geometry, unreadable ? name + ' · ' + unreadable : name);
      if (drawing) {
        try {
          viewport.upsert([{ ...feature, drawing }]);
          continue;
        } catch (problem) {
          // Core can contain shapes that Ridgeline's drawing editor rejects.
          if (!(problem instanceof RidgelineError) || problem.code !== 'INVALID_FEATURE' ||
            problem.context.featureId !== row.featureId) throw problem;
        }
      }
      ordinary.push(feature);
    }
    if (ordinary.length) viewport.upsert(ordinary);
    if (removed.length) viewport.remove(removed);
  }
  function emit() {
    if (disposed) return;
    const draft = drawing.getState();
    const active = !!pointRelease || draft.phase !== 'idle';
    const message = error ?? draft.message ?? draft.validation;
    const { length, area } = drawing.getMeasurements();
    const { canUndo, canRedo } = draft;
    if (active !== state.active || message !== state.error || length !== state.length || area !== state.area ||
      canUndo !== state.canUndo || canRedo !== state.canRedo) {
      state = { active, error: message, canUndo, canRedo, length, area };
      listeners.forEach(listener => listener());
    }
  }
  const unsubscribe = drawing.onChange(() => {
    const { phase } = drawing.getState();
    if (cancelWhenSettled && phase !== 'pending') {
      cancelWhenSettled = false;
      if (phase !== 'idle') {
        cancel();
        return;
      }
    }
    emit();
    if (phase === 'idle') {
      // Acceptance inserts Ridgeline's temporary ID. Core assigns the shared ID.
      const temporary = tempId;
      tempId = undefined;
      queueMicrotask(() => {
        if (disposed) return;
        if (temporary && viewport.getFeature(temporary)) viewport.remove([temporary]);
        sync(latest, latestWarnings);
      });
    }
  });
  const unsubscribePreview = drawing.onPreview(emit);
  function cancel() {
    if (drawing.getState().phase === 'pending') {
      cancelWhenSettled = true;
      return;
    }
    error = undefined;
    pointRelease?.(); pointRelease = undefined;
    pointRequest?.abort(); pointRequest = undefined;
    drawing.cancel();
    emit();
  }
  async function placePoint([longitude, latitude]: DrawingPosition) {
    if (!pointRelease || pointRequest) return;
    const controller = new AbortController();
    pointRequest = controller;
    try {
      const saved = await persist(null, { kind: 'point', vertices: [{ longitude: new LngLat(longitude, latitude).wrap().lng, latitude }],
        ...(name.trim() && { name: name.trim() }) }, controller.signal);
      if (!controller.signal.aborted) { cancel(); onSaved(saved); }
    } catch (problem) {
      if (!controller.signal.aborted) error = problem instanceof Error ? problem.message : 'Save failed';
    } finally {
      if (pointRequest === controller) pointRequest = undefined;
      emit();
    }
  }
  const pointClick = (event: { lngLat: { lng: number; lat: number } }) => {
    if (pointRelease) void placePoint([event.lngLat.lng, event.lngLat.lat]);
  };
  const escape = (event: KeyboardEvent) => { if (pointRelease && event.key === 'Escape') cancel(); };
  viewport.map.on('click', pointClick);
  viewport.container.addEventListener('keydown', escape);
  return {
    start(kind, requestedName, at) {
      if (drawing.getState().phase === 'pending') return;
      cancel();
      name = requestedName ?? '';
      if (kind === 'point') {
        pointRelease = viewport.acquireInteraction('geo-point');
        if (at) void placePoint(at);
      } else {
        drawing.start(kind === 'area' ? 'polygon' : kind);
        if (at) drawing.addPoint(at);
      }
      emit();
    },
    edit(id, requestedName) {
      if (drawing.getState().phase === 'pending' || !viewport.getFeature(id)) return;
      error = undefined;
      name = requestedName ?? latest.find(row => row.featureId === id)?.geometry.name ?? '';
      drawing.edit(id);
    },
    setName(value) { name = value; },
    cancel,
    finish: () => pointRelease || drawing.getState().phase === 'pending' ? Promise.resolve(false) : drawing.finish(),
    remove(id) {
      if (drawing.getState().phase === 'pending' || !viewport.getFeature(id)) return;
      drawing.edit(id);
      void drawing.delete();
    },
    undo() { if (drawing.getState().phase !== 'pending') drawing.undo(); },
    redo() { if (drawing.getState().phase !== 'pending') drawing.redo(); },
    getState: () => state,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    sync,
    destroy() {
      disposed = true;
      pointRelease?.();
      pointRequest?.abort();
      viewport.container.removeEventListener('keydown', escape);
      viewport.map.off('click', pointClick);
      unsubscribe();
      unsubscribePreview();
      drawing.destroy();
      listeners.clear();
    }
  };
}
