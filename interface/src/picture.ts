import { useEffect, useMemo, useState } from 'react';
import { createPictureReplica, type Picture } from '../../shared/picture-replica';
import { isRecord } from '../../shared/record';
import { coreFetch, redirectToLogin } from './auth';

export type Asset = Picture['assets'][number];
export type AssetType = Asset['description']['type'];
export type Observation = Picture['observations'][number];

export function assetName(asset: Asset) {
  const type = asset.description.type.replace('-', ' ');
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
type PictureState = Pick<Picture, 'assets' | 'observations' | 'geoFeatures' | 'tasks' | 'taskQueues'> & {
  status: Status;
  error?: string;
  lastUpdatedAt?: number;
  unreadableAssets: ReadonlyMap<string, string>;
  unreadableMessage: boolean;
};

export function usePicture(): PictureState {
  const [state, setState] = useState<PictureState>({ assets: [], observations: [], geoFeatures: [], tasks: [], taskQueues: [],
    status: 'connecting', unreadableAssets: new Map(), unreadableMessage: false });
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
          // #179 extends per-record recovery to the other displayed collections.
          if (result.unreadable.some(({ collection }) => collection !== 'assets' && collection !== 'gateways' && collection !== 'objects')) {
            stream.close();
            return;
          }
          awaitingSnapshot = false;
          const { assets, observations, geoFeatures, tasks, taskQueues } = result.picture;
          const unreadableAssets = new Map<string, string>();
          for (const { collection, id, parts } of result.unreadable) {
            if (collection !== 'assets' || id === undefined) continue;
            unreadableAssets.set(id, parts.map(part =>
              part.replace(/^reports\./, '').replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase()) + ' unreadable'
            ).join(' · '));
          }
          setState({ status: 'connected', lastUpdatedAt: Date.now(), assets, observations, geoFeatures, tasks, taskQueues,
            unreadableAssets, unreadableMessage: false });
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
  return { ...state, observations };
}
