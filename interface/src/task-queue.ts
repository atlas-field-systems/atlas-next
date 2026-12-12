import { useMemo, useRef, useState } from 'react';
import type { Asset } from './picture';
import type { TaskRow, TaskQueue } from './task-picture';
import { coreFetch } from './auth';

export type NonPositionCommand = 'return-home' | 'takeoff' | 'land';

export interface Waypoint {
  id: string;
  number: number;
  latitude: number;
  longitude: number;
  altitude?: number;
  running: boolean;
  cancelling: boolean;
}
type Target = Pick<Waypoint, 'latitude' | 'longitude'>;
interface AssetQueue {
  order: TaskRow[];
  // The pending and queued Task IDs the panel shows, in Wanted order.
  wanted: string[];
  // The last readable Wanted order without Tasks known to have finished.
  waiting: string[];
  core: TaskQueue;
}

function projectQueues(tasks: readonly TaskRow[], queues: readonly TaskQueue[]) {
  const byId = new Map(tasks.map(row => [row.task.taskId, row]));
  const running = new Map<string, TaskRow[]>();
  for (const row of tasks) {
    if (row.task.state !== 'running') continue;
    const group = running.get(row.task.assetId) ?? [];
    group.push(row);
    running.set(row.task.assetId, group);
  }
  const byAsset = new Map<string, AssetQueue>();
  const routes: Record<string, Waypoint[]> = {};
  for (const core of queues) {
    const order = [...(running.get(core.assetId) ?? [])];
    for (const id of core.wanted) {
      const row = byId.get(id);
      if (row?.task.state === 'pending' || row?.task.state === 'queued') order.push(row);
    }
    const wanted = order.filter(row => row.task.state !== 'running').map(row => row.task.taskId);
    const finished = (id: string) => ['done', 'failed', 'cancelled'].includes(byId.get(id)?.task.state ?? '');
    byAsset.set(core.assetId, { core, order, wanted, waiting: core.wanted.filter(id => !finished(id)) });
    routes[core.assetId] = order.flatMap(({ task, requests }, index) =>
      task.command.name === 'move-to'
        ? [{ ...task.command, id: task.taskId, number: index + 1, running: task.state === 'running',
            cancelling: !!requests.cancelRequested }]
        : []);
  }
  return { byAsset, routes };
}

async function write(path: string, method: 'POST' | 'PUT', body: unknown) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (path === '/tasks') headers.set('Idempotency-Key', crypto.randomUUID());
  const response = await coreFetch(path, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000)
  });
  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);
    throw new Error(result && typeof result === 'object' && 'error' in result && typeof result.error === 'string'
      ? result.error : 'Core rejected the Task request (' + response.status + ')');
  }
}

function useAssetWrites(connected: boolean) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const pending = useRef(new Map<string, Promise<void>>());

  function send(assetId: string, path: string, method: 'POST' | 'PUT', body: unknown) {
    if (!connected) return;
    const writes = pending.current;
    const previous = writes.get(assetId);
    const next = (previous ?? Promise.resolve())
      .then(() => write(path, method, body))
      .catch((problem: unknown) => {
        const message = problem instanceof DOMException && problem.name === 'TimeoutError'
          ? 'No reply from Core after 10 seconds. Outcome unknown. Check the Task queue and Asset settings.'
          : problem instanceof Error ? problem.message : 'Core unavailable';
        setError(assetId + ' · ' + message);
      })
      .finally(() => {
        if (writes.get(assetId) !== next) return;
        writes.delete(assetId);
        setBusy(new Set(writes.keys()));
      });
    writes.set(assetId, next);
    if (!previous) setBusy(new Set(writes.keys()));
  }

  return { send, canEdit: (assetId: string) => connected && !busy.has(assetId), error, dismiss: () => setError('') };
}

export function useTaskQueue(tasks: readonly TaskRow[], queues: readonly TaskQueue[], connected: boolean,
  unreadable: { tasks: ReadonlyMap<string, string>; taskQueues: ReadonlyMap<string, string> }) {
  const projection = useMemo(() => projectQueues(tasks, queues), [tasks, queues]);
  const { send, canEdit, error, dismiss } = useAssetWrites(connected);
  const controls = {
    ...projection, canEdit, connected, unreadable,
    place(asset: Asset, point: Target) {
      const air = asset.description.type === 'fixed-wing' || asset.description.type === 'quadcopter';
      send(asset.assetId, '/tasks', 'POST', { assetId: asset.assetId,
        command: { name: 'move-to', ...point, altitude: air ? asset.reports.position?.altitude : undefined } });
    },
    command(assetId: string, name: NonPositionCommand) {
      send(assetId, '/tasks', 'POST', { assetId, command: { name } });
    },
    setSetting(assetId: string, name: 'pause', value: boolean) {
      send(assetId, '/assets/' + encodeURIComponent(assetId) + '/settings', 'POST', { name, value });
    },
    cancel(assetId: string, id: string) {
      send(assetId, '/tasks/' + encodeURIComponent(id) + '/cancel', 'POST', {});
    },
    reorder(assetId: string, id: string, step: -1 | 1) {
      const view = projection.byAsset.get(assetId);
      if (!view) return;
      // Pick neighbors among the Tasks the panel shows, but keep unreadable waiting Tasks in place.
      const shown = view.wanted.indexOf(id);
      const other = shown < 0 ? undefined : view.wanted[shown + step];
      if (other === undefined) return;
      const order = [...view.waiting];
      const index = order.indexOf(id);
      const neighbor = order.indexOf(other);
      if (index < 0 || neighbor < 0) return;
      [order[index], order[neighbor]] = [order[neighbor], order[index]];
      send(assetId, '/assets/' + encodeURIComponent(assetId) + '/queue', 'PUT', { queue: order });
    }
  };
  return { controls, error, dismiss };
}

export type TaskControls = ReturnType<typeof useTaskQueue>['controls'];
