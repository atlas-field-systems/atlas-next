import { json } from 'node:stream/consumers';
import { isUnknownGateway } from './outbox.ts';
import { WebSocket } from 'ws';
import { isDeepStrictEqual } from 'node:util';
import { isRecord } from '../shared/record.ts';
import { object } from './json.ts';

export interface AssetState {
  wantedOrder: unknown[];
  tasks: unknown[];
  settings: unknown[];
}

const heartbeatMs = 5000;

// Cache frames even before registration replies arrive. Core can publish the new
// Asset before the gateway knows which link identity to associate with its ID.
function gatewayPicture() {
  const settings = new Map<string, unknown[]>();
  const orders = new Map<string, unknown[]>();
  const tasks = new Map<string, { assetId: string; row: object }>();

  function records(group: Record<string, unknown>, collection: string): unknown[] {
    const entries = group[collection] ?? [];
    if (!Array.isArray(entries)) throw new Error('Invalid Picture collection: ' + collection);
    return entries;
  }
  function id(value: unknown) {
    if (typeof value !== 'string') throw new Error('Invalid Picture record ID');
    return value;
  }
  function apply(rows: Record<string, unknown>, removed: Record<string, unknown>) {
    const affected = new Set<string>();
    for (const entry of records(removed, 'tasks')) {
      const taskId = id(entry);
      const task = tasks.get(taskId);
      if (task) affected.add(task.assetId);
      tasks.delete(taskId);
    }
    for (const entry of records(removed, 'assets')) settings.delete(id(entry));
    for (const entry of records(removed, 'taskQueues')) orders.delete(id(entry));
    for (const entry of records(rows, 'tasks')) {
      const row = object(entry);
      const { assetId, ...task } = object(row.task);
      const owner = id(assetId);
      tasks.set(id(task.taskId), { assetId: owner, row: { task, requests: row.requests } });
      affected.add(owner);
    }
    for (const entry of records(rows, 'assets')) {
      const row = object(entry);
      const assetId = id(row.assetId);
      if (!Array.isArray(row.requestedSettings)) throw new Error('Invalid Core settings');
      settings.set(assetId, row.requestedSettings.map((setting: unknown) => {
        const { name, value } = object(setting);
        return { name, value };
      }));
      affected.add(assetId);
    }
    for (const entry of records(rows, 'taskQueues')) {
      const row = object(entry);
      const assetId = id(row.assetId);
      if (!Array.isArray(row.wanted)) throw new Error('Invalid wanted order');
      orders.set(assetId, row.wanted);
      affected.add(assetId);
    }
    return affected;
  }
  function get(assetId: string): AssetState | undefined {
    const requested = settings.get(assetId);
    const wantedOrder = orders.get(assetId);
    if (requested && wantedOrder) {
      return { wantedOrder, settings: requested,
        tasks: Array.from(tasks.values()).filter(task => task.assetId === assetId).map(task => task.row) };
    }
  }
  return { apply, get };
}

export function taskSync(coreUrl: string, headers: () => Record<string, string> | undefined, contact: (online: boolean) => void,
  unknownGateway: (registeredGatewayId: string) => Promise<void>) {
  const listeners = new Map<string, (state: AssetState) => void>();
  let events: WebSocket | undefined;
  let picture = gatewayPicture();
  let closed = false;
  let retry: NodeJS.Timeout | undefined;
  function reconnect() {
    if (!closed) retry = setTimeout(listen, 500).unref();
  }
  function listen() {
    const requestHeaders = headers();
    if (!requestHeaders) return reconnect();
    const socket = new WebSocket(new URL('/events?stream=picture', coreUrl), {
      headers: requestHeaders, maxPayload: 0, handshakeTimeout: 10000
    });
    events = socket;
    let heartbeat: NodeJS.Timeout | undefined;
    let answered = true;
    socket.on('unexpected-response', async (_request, response) => {
      try {
        const registeredGatewayId = requestHeaders['atlas-gateway-id'];
        if (registeredGatewayId && response.statusCode === 404 && isUnknownGateway(await json(response))) {
          await unknownGateway(registeredGatewayId);
        }
      } catch (error) {
        console.error('Core event reconnect failed', error);
      } finally {
        response.destroy();
        socket.terminate();
      }
    });
    socket.on('open', () => {
      heartbeat = setInterval(() => {
        if (!answered) return socket.terminate();
        answered = false;
        socket.ping();
      }, heartbeatMs).unref();
      contact(true);
    });
    socket.on('pong', () => { answered = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => {
      events = undefined;
      clearInterval(heartbeat);
      picture = gatewayPicture();
      contact(false);
      reconnect();
    });
    socket.on('message', data => {
      try {
        const frame: unknown = JSON.parse(data.toString());
        if (!isRecord(frame) || (frame.type !== 'picture' && frame.type !== 'pictureChange')) {
          throw new Error('Invalid Core Picture stream frame');
        }
        const rows = frame.type === 'picture' ? frame : frame.changed;
        const removed = frame.type === 'picture' ? {} : frame.removed;
        if (!isRecord(rows) || !isRecord(removed)) throw new Error('Invalid Core Picture stream update');
        for (const assetId of picture.apply(rows, removed)) {
          const listener = listeners.get(assetId);
          if (!listener) continue;
          const state = picture.get(assetId);
          if (state) listener(state);
        }
      } catch (error) {
        console.error('Could not synchronize Asset', error);
        socket.terminate();
      }
    });
  }
  listen();
  function subscribe(assetId: string, deliver: (state: AssetState) => void, signal: AbortSignal) {
    let previous: AssetState | undefined;
    function update(next: AssetState) {
      if (!isDeepStrictEqual(previous, next)) deliver(next);
      previous = next;
    }
    listeners.set(assetId, update);
    const state = picture.get(assetId);
    if (state) update(state);
    signal.addEventListener('abort', () => listeners.delete(assetId), { once: true });
  }
  return { subscribe, close() {
    closed = true;
    clearTimeout(retry);
    events?.terminate();
  } };
}
