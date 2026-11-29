import { geoRows, type GeoFeature } from './geo-features';
import { useEffect, useState } from 'react';
import { isObservation } from '../../protocol/index';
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
  reports: { position?: AssetPosition; battery?: { percent: number }; settings?: Record<string, unknown> };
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
  const { position, battery } = value.reports;
  const settings = value.reports.settings;
  const validSettings = settings === undefined ||
    (record(settings) && Object.values(settings).every(setting => typeof setting === 'boolean'));
  return (
    (type === 'rover' || type === 'quadcopter' || type === 'fixed-wing' || type === 'sensor') &&
    (battery === undefined || (record(battery) && typeof battery.percent === 'number')) &&
    validSettings &&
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
type Observer = { latitude: number; longitude: number };
export const observationLabels = {
  point: 'Points', bearing: 'Bearing', 'bearing-range': 'Bearing + range', range: 'Range only', area: 'Area'
} as const;
export type ObservationType = keyof typeof observationLabels;
type Measurement =
  | { type: 'point'; latitude: number; longitude: number }
  | { type: 'bearing'; observer: Observer; azimuth: Reading }
  | { type: 'bearing-range'; observer: Observer; azimuth: Reading; range: Reading }
  | { type: 'range'; observer: Observer; range: Reading }
  | { type: 'area'; corners: { latitude: number; longitude: number }[] };

export interface Observation {
  observationId: string;
  assetId?: string;
  pluginId?: string;
  payload: {
    observedAt: string; detectedKind: string; sensor: string; measurement: Measurement;
    description?: string; objectId?: string; threadId?: string; confidence?: number;
  };
}

export function feedKey(row: Observation) {
  return row.payload.threadId
    ? JSON.stringify([row.assetId, row.pluginId, row.payload.threadId])
    : row.observationId;
}

export function observationRows(value: unknown): Observation[] {
  if (!Array.isArray(value) || !value.every((row: unknown): row is Observation =>
    record(row) && typeof row.observationId === 'string' &&
    (typeof row.assetId === 'string' || typeof row.pluginId === 'string') && isObservation(row.payload)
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
        let current: Map<string, Asset> | undefined;
        let assets: Asset[] = [];
        const geo = new Map<string, GeoFeature>();
        let geoFeatures: GeoFeature[] = [];
        const taskMap = new Map<string, TaskRow>();
        let tasks: TaskRow[] = [];
        const queueMap = new Map<string, TaskQueue>();
        let taskQueues: TaskQueue[] = [];
        const reports = new Map<string, Observation>();
        let observations: Observation[] = [];
        stream.onmessage = (event) => {
          if (controller.signal.aborted) return;
          try {
            const message: unknown = JSON.parse(String(event.data));
            if (!record(message)) throw new Error('Invalid Picture');
            if (message.type === 'picture') {
              geo.clear();
              for (const row of geoRows(message.geoFeatures ?? [])) geo.set(row.featureId, row);
              geoFeatures = [...geo.values()];
              taskMap.clear();
              for (const row of taskRows(message.tasks ?? [])) taskMap.set(row.task.taskId, row);
              tasks = [...taskMap.values()];
              queueMap.clear();
              for (const row of queueRows(message.taskQueues ?? [])) queueMap.set(row.assetId, row);
              taskQueues = [...queueMap.values()];
              reports.clear();
              for (const row of observationRows(message.observations ?? [])) reports.set(row.observationId, row);
              observations = [...reports.values()].sort((a, b) => b.payload.observedAt.localeCompare(a.payload.observedAt));
              assets = assetRows(message.assets);
              current = new Map(assets.map((asset) => [asset.assetId, asset]));
            } else if (
              current &&
              message.type === 'pictureChange' &&
              record(message.changed) &&
              record(message.removed)
            ) {
              const geoChanged = 'geoFeatures' in message.changed || 'geoFeatures' in message.removed;
              const assetsChanged = 'assets' in message.changed || 'assets' in message.removed;
              const tasksChanged = 'tasks' in message.changed || 'tasks' in message.removed;
              if (tasksChanged) {
                for (const row of taskRows(message.changed.tasks ?? [])) taskMap.set(row.task.taskId, row);
                const removed = message.removed.tasks ?? [];
                if (!Array.isArray(removed) || !removed.every((id: unknown) => typeof id === 'string')) throw new Error('Invalid Task IDs');
                for (const id of removed) taskMap.delete(id);
                tasks = [...taskMap.values()];
              }
              const queuesChanged = 'taskQueues' in message.changed || 'taskQueues' in message.removed;
              if (queuesChanged) {
                for (const row of queueRows(message.changed.taskQueues ?? [])) queueMap.set(row.assetId, row);
                const removed = message.removed.taskQueues ?? [];
                if (!Array.isArray(removed) || !removed.every((id: unknown) => typeof id === 'string')) throw new Error('Invalid Task queue IDs');
                for (const id of removed) queueMap.delete(id);
                taskQueues = [...queueMap.values()];
              }
              if (geoChanged) {
                for (const row of geoRows(message.changed.geoFeatures ?? [])) geo.set(row.featureId, row);
                const removed = message.removed.geoFeatures ?? [];
                if (!Array.isArray(removed) || !removed.every(id => typeof id === 'string')) throw new Error('Invalid Geo feature IDs');
                for (const id of removed) geo.delete(id);
                geoFeatures = [...geo.values()];
              }
              if ('observations' in message.changed || 'observations' in message.removed) {
                for (const row of observationRows(message.changed.observations ?? [])) reports.set(row.observationId, row);
                const removed = message.removed.observations ?? [];
                if (!Array.isArray(removed) || !removed.every(id => typeof id === 'string')) throw new Error('Invalid Observation IDs');
                for (const id of removed) reports.delete(id);
                observations = [...reports.values()].sort((a, b) => b.payload.observedAt.localeCompare(a.payload.observedAt));
              } else if (!geoChanged && !tasksChanged && !queuesChanged && !assetsChanged) return;
              if (assetsChanged) {
                for (const asset of assetRows(message.changed.assets ?? [])) current.set(asset.assetId, asset);
                const ids: unknown = message.removed.assets ?? [];
                if (!Array.isArray(ids) || !ids.every((id: unknown) => typeof id === 'string'))
                  throw new Error('Invalid Asset IDs');
                for (const id of ids) current.delete(id);
                assets = [...current.values()];
              }
            } else throw new Error('Expected a Picture snapshot');
            setState({ status: 'connected', observations, geoFeatures, tasks, taskQueues, assets });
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
