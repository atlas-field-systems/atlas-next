import { geoRows, type GeoFeature } from './geo-features';
import { useEffect, useState } from 'react';
import { isCameraReport, isObservation, isObservationArea, type CameraReport, type ObservationArea } from '../../protocol/index';
import { queueRows, taskRows, type TaskQueue, type TaskRow } from './task-picture';
import { coreFetch, redirectToLogin } from './auth';
export type { TaskQueue, TaskRow } from './task-picture';

export type AssetType = 'quadcopter' | 'fixed-wing' | 'rover' | 'sensor';
export type AssetPosition = { latitude: number; longitude: number; altitude: number; heading: number };
export interface AssetSettingRequest {
  name: 'pause';
  value: boolean;
  awaitingAsset: boolean;
}
export interface Asset {
  assetId: string;
  description: { type: AssetType; commands: string[]; settings?: string[]; reports?: string[] };
  reports: { position?: AssetPosition; camera?: CameraReport; battery?: { percent: number }; settings?: Record<string, unknown> };
  requestedSettings?: AssetSettingRequest[];
  inContact: boolean | null;
}

export function assetName(asset: Asset) {
  const type = asset.description.type.replace('-', ' ');
  return type[0].toUpperCase() + type.slice(1) + ' ' + asset.assetId.slice(0, 8);
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAsset(value: unknown): value is Asset {
  if (
    !record(value) ||
    typeof value.assetId !== 'string' ||
    !record(value.description) ||
    !Array.isArray(value.description.commands) || !value.description.commands.every((name: unknown) => typeof name === 'string') ||
    (value.description.settings !== undefined && (!Array.isArray(value.description.settings) ||
      !value.description.settings.every((name: unknown) => typeof name === 'string'))) ||
    (value.description.reports !== undefined && (!Array.isArray(value.description.reports) ||
      !value.description.reports.every((name: unknown) => typeof name === 'string'))) ||
    !record(value.reports) ||
    !(value.inContact === null || typeof value.inContact === 'boolean')
  )
    return false;
  const { type } = value.description;
  const { position, battery, camera } = value.reports;
  const settings = value.reports.settings;
  const validSettings = settings === undefined ||
    (record(settings) && Object.values(settings).every(setting => typeof setting === 'boolean'));
  return (
    (type === 'rover' || type === 'quadcopter' || type === 'fixed-wing' || type === 'sensor') &&
    (battery === undefined || (record(battery) && typeof battery.percent === 'number')) &&
    validSettings &&
    (camera === undefined || isCameraReport(camera)) &&
    (position === undefined ||
      (record(position) &&
        typeof position.latitude === 'number' &&
        typeof position.longitude === 'number' &&
        typeof position.altitude === 'number' &&
        typeof position.heading === 'number'))
    && (value.requestedSettings === undefined || (Array.isArray(value.requestedSettings) && value.requestedSettings.every((setting: unknown) =>
      record(setting) && setting.name === 'pause' && typeof setting.value === 'boolean' && typeof setting.awaitingAsset === 'boolean')))
  );
}

function assetRows(value: unknown): Asset[] {
  if (!Array.isArray(value) || !value.every(isAsset)) throw new Error('Invalid Asset in Picture');
  return value;
}

type Reading = { value: number; error: number };
type HorizontalError =
  | { type: 'circle'; radius: number }
  | { type: 'ellipse'; semiMajor: number; semiMinor: number; orientation: number };
type HorizontalPosition = { latitude: number; longitude: number; horizontalError: HorizontalError };
type Observer = HorizontalPosition & { altitude: Reading };
export const observationLabels = {
  point: 'Points', bearing: 'Bearing', 'bearing-range': 'Bearing + range', range: 'Range only', area: 'Area'
} as const;
export type ObservationType = keyof typeof observationLabels;
type Measurement =
  | ({ type: 'point'; altitude?: Reading } & HorizontalPosition)
  | { type: 'bearing'; observer: Observer; azimuth: Reading; elevation?: Reading }
  | { type: 'bearing-range'; observer: Observer; azimuth: Reading; elevation?: Reading; range: Reading }
  | { type: 'range'; observer: Observer; range: Reading }
  | { type: 'area'; corners: { latitude: number; longitude: number }[] };

export interface Observation {
  observationId: string;
  assetId?: string;
  pluginId?: string;
  area?: ObservationArea;
  payload: {
    observedAt: string; detectedKind: string; sensor: string; measurement: Measurement;
    description?: string; objectId?: string; threadId?: string; confidence?: number;
  };
}

export function observationName({ payload }: Observation) {
  return payload.detectedKind === 'unknown' ? payload.description ?? 'Unknown' : payload.detectedKind;
}

export function feedKey(row: Observation) {
  return row.payload.threadId
    ? JSON.stringify([row.assetId, row.pluginId, row.payload.threadId])
    : row.observationId;
}

export function observationRows(value: unknown): Observation[] {
  if (!Array.isArray(value) || !value.every((row: unknown): row is Observation =>
    record(row) && typeof row.observationId === 'string' &&
    (typeof row.assetId === 'string' || typeof row.pluginId === 'string') && isObservation(row.payload) &&
    (row.area === undefined || isObservationArea(row.area))
  )) throw new Error('Invalid Observation in Picture');
  return value;
}

type Status = 'connecting' | 'connected' | 'reconnecting' | 'error';
interface PictureState {
  geoFeatures: GeoFeature[];
  assets: Asset[];
  observations: Observation[];
  tasks: TaskRow[];
  taskQueues: TaskQueue[];
  status: Status;
  error?: string;
}

function pictureCollection<T>(key: string, parse: (value: unknown) => T[], id: (row: T) => string) {
  const rows = new Map<string, T>();
  let values: T[] = [];
  function apply(changed: unknown, removed: unknown) {
    const updates = parse(changed);
    if (!Array.isArray(removed) || !removed.every((value: unknown) => typeof value === 'string'))
      throw new Error('Invalid removed IDs for ' + key);
    for (const row of updates) rows.set(id(row), row);
    for (const id of removed) rows.delete(id);
    values = [...rows.values()];
  }
  return {
    snapshot(message: Record<string, unknown>, required = false) {
      rows.clear();
      apply(required ? message[key] : message[key] ?? [], []);
    },
    update(changed: Record<string, unknown>, removed: Record<string, unknown>) {
      if (!(key in changed || key in removed)) return false;
      apply(changed[key] ?? [], removed[key] ?? []);
      return true;
    },
    get values() { return values; }
  };
}

export function usePicture(): PictureState {
  const [state, setState] = useState<PictureState>({ assets: [], observations: [], geoFeatures: [], tasks: [], taskQueues: [], status: 'connecting' });
  useEffect(() => {
    const controller = new AbortController();
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout>;
    function reconnect(error?: string) {
      if (controller.signal.aborted) return;
      setState((previous) => ({ ...previous, status: error ? 'error' : 'reconnecting', error }));
      retry = setTimeout(connect, 1000);
    }
    async function connect() {
      try {
        const response = await coreFetch('/events/tickets', {
          method: 'POST',
          signal: controller.signal
        });
        if (response.status === 401) {
          redirectToLogin();
          return;
        }
        if (!response.ok) throw new Error('Core ticket request failed (' + response.status + ')');
        const ticket: unknown = await response.json();
        if (!record(ticket) || typeof ticket.ticket !== 'string') throw new Error('Invalid Core ticket');
        if (controller.signal.aborted) return;
        const url = new URL('/events?stream=picture', String(import.meta.env.VITE_ATLAS_CORE_BASE_URL || location.origin));
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('ticket', ticket.ticket);
        const stream = new WebSocket(url);
        socket = stream;
        let initialized = false;
        const assets = pictureCollection('assets', assetRows, row => row.assetId);
        const geo = pictureCollection('geoFeatures', geoRows, row => row.featureId);
        const tasks = pictureCollection('tasks', taskRows, row => row.task.taskId);
        const queues = pictureCollection('taskQueues', queueRows, row => row.assetId);
        const reports = pictureCollection('observations', observationRows, row => row.observationId);
        const collections = [assets, geo, tasks, queues, reports];
        let observations: Observation[] = [];
        stream.onmessage = (event) => {
          if (controller.signal.aborted) return;
          try {
            const message: unknown = JSON.parse(String(event.data));
            if (!record(message)) throw new Error('Invalid Picture');
            const previousReports = reports.values;
            if (message.type === 'picture') {
              for (const collection of collections) collection.snapshot(message, collection === assets);
              initialized = true;
            } else if (initialized && message.type === 'pictureChange' && record(message.changed) && record(message.removed)) {
              let updated = false;
              for (const collection of collections) {
                if (collection.update(message.changed, message.removed)) updated = true;
              }
              if (!updated) return;
            } else throw new Error('Expected a Picture snapshot');
            if (reports.values !== previousReports)
              observations = [...reports.values].sort((a, b) => b.payload.observedAt.localeCompare(a.payload.observedAt));
            setState({ status: 'connected', observations, assets: assets.values, geoFeatures: geo.values,
              tasks: tasks.values, taskQueues: queues.values });
          } catch {
            stream.close();
          }
        };
        stream.onclose = () => reconnect();
      } catch (error) {
        reconnect(error instanceof Error ? error.message : 'Core unavailable');
      }
    }
    void connect();
    return () => {
      controller.abort();
      clearTimeout(retry);
      socket?.close();
    };
  }, []);
  return state;
}
