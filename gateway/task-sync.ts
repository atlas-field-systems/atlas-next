import { json } from 'node:stream/consumers';
import { isUnknownGateway } from './outbox.ts';
import { WebSocket } from 'ws';
import { isDeepStrictEqual } from 'node:util';
import { isObject } from './json.ts';

export interface AssetState {
  wantedOrder: unknown[];
  tasks: unknown[];
  settings: unknown[];
}

// Subscribe before reading the initial snapshot. A change during a read schedules another
// read, so a reconnect or registration racing a Core update always converges.
export function taskSync(coreUrl: string, headers: () => Record<string, string>, contact: (online: boolean) => void,
  unknownGateway: (registeredGatewayId: string) => Promise<void>) {
  const listeners = new Map<string, Set<() => void>>();
  function listen() {
    const requestHeaders = headers();
    const events = new WebSocket(new URL('/events', coreUrl), { headers: requestHeaders });
    events.on('unexpected-response', async (_request, response) => {
      try {
        const registeredGatewayId = requestHeaders['atlas-gateway-id'];
        if (registeredGatewayId && response.statusCode === 404 && isUnknownGateway(await json(response))) {
          await unknownGateway(registeredGatewayId);
        }
      } catch (error) {
        console.error('Core event reconnect failed', error);
      } finally {
        response.destroy();
        events.terminate();
      }
    });
    const refreshAll = () => {
      for (const group of listeners.values()) for (const refresh of group) refresh();
    };
    events.on('open', () => { contact(true); refreshAll(); });
    events.on('error', () => events.terminate());
    events.on('close', () => {
      contact(false);
      setTimeout(listen, 500).unref();
    });
    events.on('message', data => {
      const event: unknown = JSON.parse(data.toString());
      if (!isObject(event)) return;
      // Core's cancellation event identifies only the Task.
      if (event.type === 'taskRequests') return refreshAll();
      if (!['task', 'wantedOrder', 'settingRequested'].some(type => type === event.type)) return;
      if (typeof event.assetId === 'string') {
        for (const refresh of listeners.get(event.assetId) ?? []) refresh();
      }
    });
  }
  listen();
  return (assetId: string, deliver: (state: AssetState) => void, signal: AbortSignal) => {
    let previous: AssetState | undefined;
    let dirty = true;
    let reading = false;
    async function refresh() {
      dirty = true;
      if (reading) return;
      reading = true;
      try {
        while (dirty && !signal.aborted) {
          dirty = false;
          const response = await fetch(new URL('/assets/' + assetId + '/state', coreUrl), {
            headers: headers(), signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
          });
          if (!response.ok) throw new Error('Core state read failed: ' + response.status);
          const record: unknown = await response.json();
          if (!isObject(record) || !Array.isArray(record.wantedOrder) || !Array.isArray(record.tasks)
              || !Array.isArray(record.settings)) throw new Error('Invalid Core Asset state');
          const tasks = record.tasks.map((entry: unknown) => {
            if (!isObject(entry) || !isObject(entry.task) || entry.task.assetId !== assetId) {
              throw new Error('Invalid Core Task');
            }
            // The Asset knows its link identity. The gateway owns its Core ID (D117).
            const { assetId: _assetId, ...task } = entry.task;
            return { task, requests: entry.requests };
          });
          const next = { wantedOrder: record.wantedOrder, tasks, settings: record.settings };
          if (!signal.aborted && !isDeepStrictEqual(previous, next)) deliver(next);
          previous = next;
        }
      } catch (error) {
        if (!signal.aborted) {
          console.error('Could not synchronize Asset', assetId, error);
          setTimeout(() => { if (!signal.aborted) void refresh(); }, 500).unref();
        }
      } finally {
        reading = false;
      }
    }
    const group = listeners.get(assetId) ?? new Set<() => void>();
    listeners.set(assetId, group);
    group.add(refresh);
    signal.addEventListener('abort', () => {
      group.delete(refresh);
      if (!group.size) listeners.delete(assetId);
    }, { once: true });
    void refresh();
  };
}
