import { useEffect, useMemo, useState } from 'react';
import { createPictureReplica, type Picture, type UnreadablePictureRecord } from '../../shared/picture-replica';
import { isRecord } from '../../shared/record';
import { coreFetch, redirectToLogin } from './auth';

export type Asset = Picture['assets'][number];
export type AssetType = Asset['description']['type'];
export type DisplayAsset = Pick<Asset, 'assetId' | 'reports'> &
  Partial<Pick<Asset, 'description' | 'inContact' | 'requestedSettings'>>;
export type Observation = Picture['observations'][number];

export function assetName(asset: DisplayAsset) {
  const type = asset.description?.type.replace('-', ' ') ?? 'Asset';
  return type[0].toUpperCase() + type.slice(1) + ' ' + asset.assetId;
}

export const observationLabels = {
  point: 'Points', bearing: 'Bearing', 'bearing-range': 'Bearing + range', range: 'Range only', area: 'Area'
} as const;
export type ObservationType = keyof typeof observationLabels;

export function observationName({ payload }: Observation) {
  return payload.detectedKind === 'unknown' ? payload.description ?? 'Unknown' : payload.detectedKind;
}

export function feedKey(row: Observation) {
  return row.payload.threadId
    ? JSON.stringify([row.assetId, row.pluginId, row.payload.threadId])
    : row.observationId;
}

type Status = 'connecting' | 'connected' | 'reconnecting' | 'error';
export type DisplayedUnreadableRecord = Exclude<UnreadablePictureRecord, { collection: 'gateways' | 'objects' }>;
type PictureState = Pick<Picture, 'assets' | 'observations' | 'geoFeatures' | 'tasks' | 'taskQueues'> & {
  status: Status;
  error?: string;
  lastUpdatedAt?: number;
  unreadable: readonly DisplayedUnreadableRecord[];
  unreadableMessage: boolean;
};

export const pictureRecordLabels = {
  assets: 'Asset', tasks: 'Task', taskQueues: 'Task queue', observations: 'Observation', geoFeatures: 'Geo feature'
} satisfies Record<DisplayedUnreadableRecord['collection'], string>;

// max-lines: 95
export function usePicture() {
  const [state, setState] = useState<PictureState>({ assets: [], observations: [], geoFeatures: [], tasks: [], taskQueues: [],
    status: 'connecting', unreadable: [], unreadableMessage: false });
  useEffect(() => {
    const controller = new AbortController();
    const replica = createPictureReplica();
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
        if (!isRecord(ticket) || typeof ticket.ticket !== 'string') throw new Error('Invalid Core ticket');
        if (controller.signal.aborted) return;
        const url = new URL('/events?stream=picture', String(import.meta.env.VITE_ATLAS_CORE_BASE_URL || location.origin));
        url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
        url.searchParams.set('ticket', ticket.ticket);
        const stream = new WebSocket(url);
        socket = stream;
        let awaitingSnapshot = true;
        stream.onmessage = (event) => {
          if (controller.signal.aborted || stream.readyState !== WebSocket.OPEN) return;
          let message: unknown;
          try {
            message = JSON.parse(String(event.data));
          } catch {
            // The replica handles invalid JSON as an unreadable message.
          }
          // Each connection starts with a snapshot, even when the replica has earlier values.
          const result = replica.apply(awaitingSnapshot && (!isRecord(message) || message.type !== 'picture') ? undefined : message);
          if (result.kind === 'unreadableMessage') {
            setState(previous => ({ ...previous, status: 'reconnecting', unreadableMessage: true }));
            stream.close();
            return;
          }
          awaitingSnapshot = false;
          const { assets, observations, geoFeatures, tasks, taskQueues } = result.picture;
          const issues = result.unreadable.filter(issue => issue.collection !== 'gateways' && issue.collection !== 'objects');
          const lastUpdatedAt = Date.now();
          setState(previous => {
            const sameIssues = issues.length === previous.unreadable.length &&
              issues.every((issue, index) => issue === previous.unreadable[index]);
            return { status: 'connected', lastUpdatedAt, assets, observations, geoFeatures, tasks, taskQueues,
              unreadable: sameIssues ? previous.unreadable : issues, unreadableMessage: false };
          });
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
  const observations = useMemo(() =>
    state.observations.toSorted((a, b) => b.payload.observedAt.localeCompare(a.payload.observedAt)), [state.observations]);
  const displayAssets = useMemo((): DisplayAsset[] => {
    const completeIds = new Set(state.assets.map(asset => asset.assetId));
    const partialAssets = state.unreadable.flatMap(issue => {
      if (issue.collection !== 'assets' || issue.id === undefined || completeIds.has(issue.id)) return [];
      return [{ ...issue.record, assetId: issue.id, reports: issue.record.reports ?? {} }];
    });
    return [...state.assets, ...partialAssets];
  }, [state.assets, state.unreadable]);
  const unreadableById = useMemo(() => {
    const warnings = { assets: new Map<string, string>(), tasks: new Map<string, string>(),
      taskQueues: new Map<string, string>(), observations: new Map<string, string>(), geoFeatures: new Map<string, string>() };
    for (const { collection, id, parts } of state.unreadable) {
      if (id === undefined) continue;
      const label = collection === 'assets' ? parts.map(part =>
        part.replace(/^reports\./, '').replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase()) + ' unreadable'
      ).join(' · ') : pictureRecordLabels[collection] + ' unreadable';
      warnings[collection].set(id, label);
    }
    return warnings;
  }, [state.unreadable]);
  return { ...state, displayAssets, observations, unreadableById };
}
