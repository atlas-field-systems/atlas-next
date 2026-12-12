import type { WebSocket } from 'ws';
import { isDeepStrictEqual } from 'node:util';
import { createPictureReplica, type Picture } from '../shared/picture-replica.ts';

export interface AssetState {
  wantedOrder: unknown[];
  tasks: unknown[];
  settings: unknown[];
}

const heartbeatMs = 5000;

function assetStates(picture: Picture) {
  const states = new Map<string, AssetState>();
  const orders = new Map(picture.taskQueues.map(({ assetId, wanted }) => [assetId, wanted]));
  for (const { assetId, requestedSettings } of picture.assets) {
    const wantedOrder = orders.get(assetId);
    if (wantedOrder) {
      states.set(assetId, { wantedOrder, tasks: [], settings: requestedSettings.map(({ name, value }) => ({ name, value })) });
    }
  }
  for (const { task: { assetId, ...task }, requests } of picture.tasks) {
    states.get(assetId)?.tasks.push({ task, requests });
  }
  return states;
}

function monitor(socket: WebSocket, contact: (online: boolean) => void) {
  let answered = true;
  socket.on('open', () => {
    const heartbeat = setInterval(() => {
      if (!answered) return socket.terminate();
      answered = false;
      socket.ping();
    }, heartbeatMs).unref();
    socket.once('close', () => clearInterval(heartbeat));
    contact(true);
  });
  socket.on('pong', () => { answered = true; });
  socket.on('error', () => socket.terminate());
}

export function taskSync(openPicture: () => WebSocket | undefined, contact: (online: boolean) => void,
  diagnostic: (message: string) => void = console.error) {
  const listeners = new Map<string, (state: AssetState) => void>();
  let events: WebSocket | undefined;
  // Core can publish an Asset before the gateway receives its registration reply.
  let states = new Map<string, AssetState>();
  let closed = false;
  let retry: NodeJS.Timeout | undefined;
  function reconnect() {
    if (!closed) retry = setTimeout(listen, 500).unref();
  }
  function listen() {
    const socket = openPicture();
    if (!socket) return reconnect();
    const replica = createPictureReplica();
    let reported = new Set<string>();
    events = socket;
    monitor(socket, contact);
    socket.on('close', () => {
      events = undefined;
      states.clear();
      contact(false);
      reconnect();
    });
    socket.on('message', data => {
      try {
        const frame: unknown = JSON.parse(data.toString());
        const result = replica.apply(frame);
        if (result.kind === 'unreadableMessage') throw new Error('Invalid Core Picture stream frame');
        const next = assetStates(result.picture);
        const problems = new Set<string>();
        for (const { assetId, collection, id, parts } of result.unreadable) {
          const owner = assetId === undefined ? 'unknown Asset' : 'Asset ' + assetId;
          problems.add(`Unreadable Core Picture stream data for ${owner} (${collection}${id ? ' ' + id : ''}, ${parts.join(', ')})`);
          if (assetId === undefined) continue;
          // Orders and settings must stay together while any of the Asset's records are unreadable.
          const lastGood = states.get(assetId);
          if (lastGood) next.set(assetId, lastGood);
          else next.delete(assetId);
        }
        for (const problem of problems) if (!reported.has(problem)) diagnostic(problem);
        reported = problems;
        states = next;
        for (const [assetId, listener] of listeners) {
          const state = states.get(assetId);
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
    const state = states.get(assetId);
    if (state) update(state);
    signal.addEventListener('abort', () => listeners.delete(assetId), { once: true });
  }
  return { subscribe, close() {
    closed = true;
    clearTimeout(retry);
    events?.terminate();
  } };
}
