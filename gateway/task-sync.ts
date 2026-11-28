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

const heartbeatMs = 5000;

function assetState(assetId: string, record: unknown): AssetState {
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
  return { wantedOrder: record.wantedOrder, tasks, settings: record.settings };
}

export function taskSync(coreUrl: string, headers: () => Record<string, string>, contact: (online: boolean) => void,
  unknownGateway: (registeredGatewayId: string) => Promise<void>) {
  const listeners = new Map<string, (state: AssetState) => void>();
  let events: WebSocket;
  const pending = new Set<string>();
  let subscribing: string | undefined;
  // Request initial snapshots one at a time. A gateway can own several Assets
  // whose individual snapshots are each larger than Core's socket backlog.
  function subscribeNext() {
    if (events.readyState !== WebSocket.OPEN || subscribing) return;
    subscribing = pending.values().next().value;
    if (subscribing) {
      pending.delete(subscribing);
      events.send(subscribing);
    }
  }
  function listen() {
    const requestHeaders = headers();
    events = new WebSocket(new URL('/events', coreUrl), {
      headers: requestHeaders, maxPayload: 0, handshakeTimeout: 10000
    });
    let heartbeat: NodeJS.Timeout | undefined;
    let answered = true;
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
    events.on('open', () => {
      heartbeat = setInterval(() => {
        if (!answered) return events.terminate();
        answered = false;
        events.ping();
      }, heartbeatMs).unref();
      contact(true);
      for (const assetId of listeners.keys()) pending.add(assetId);
      subscribeNext();
    });
    events.on('pong', () => { answered = true; });
    events.on('error', () => events.terminate());
    events.on('close', () => {
      clearInterval(heartbeat);
      subscribing = undefined;
      pending.clear();
      contact(false);
      setTimeout(listen, 500).unref();
    });
    events.on('message', data => {
      try {
        const frame: unknown = JSON.parse(data.toString());
        if (!isObject(frame) || frame.type !== 'assetState') return;
        if (typeof frame.assetId !== 'string') throw new Error('Invalid Core state frame');
        if (frame.state !== null) listeners.get(frame.assetId)?.(assetState(frame.assetId, frame.state));
        if (frame.assetId === subscribing) {
          subscribing = undefined;
          subscribeNext();
        }
      } catch (error) {
        console.error('Could not synchronize Asset', error);
        events.terminate();
      }
    });
  }
  listen();
  return (assetId: string, deliver: (state: AssetState) => void, signal: AbortSignal) => {
    let previous: AssetState | undefined;
    listeners.set(assetId, next => {
      if (!isDeepStrictEqual(previous, next)) deliver(next);
      previous = next;
    });
    signal.addEventListener('abort', () => {
      listeners.delete(assetId);
      pending.delete(assetId);
    }, { once: true });
    pending.add(assetId);
    subscribeNext();
  };
}
