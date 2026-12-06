import { json } from 'node:stream/consumers';
import { isUnknownGateway } from './outbox.ts';
import { WebSocket } from 'ws';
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

export function taskSync(coreUrl: string, headers: () => Record<string, string> | undefined, contact: (online: boolean) => void,
  unknownGateway: (registeredGatewayId: string) => Promise<void>, diagnostic: (message: string) => void = console.error) {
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
    const requestHeaders = headers();
    if (!requestHeaders) return reconnect();
    const socket = new WebSocket(new URL('/events?stream=picture', coreUrl), {
      headers: requestHeaders, maxPayload: 0, handshakeTimeout: 10000
    });
    const replica = createPictureReplica();
    let reported = new Set<string>();
    let unreadableTaskOwners = new Map<string, string>();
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
        const taskOwners = new Map<string, string>();
        for (const { assetId, collection, id, parts } of result.unreadable) {
          let affected = assetId;
          if (collection === 'tasks' && id !== undefined) {
            // Keep the owner if the Task leaves its queue before the unreadable record is repaired.
            affected ??= unreadableTaskOwners.get(id) ?? result.picture.taskQueues
              .find(({ queue, wanted }) => queue.includes(id) || wanted.includes(id))?.assetId;
            if (affected !== undefined) taskOwners.set(id, affected);
          }
          const owner = affected === undefined ? 'unknown Asset' : 'Asset ' + affected;
          problems.add(`Unreadable Core Picture stream data for ${owner} (${collection}${id ? ' ' + id : ''}, ${parts.join(', ')})`);
          if (affected === undefined) continue;
          // Orders and settings must stay together while any of the Asset's records are unreadable.
          const lastGood = states.get(affected);
          if (lastGood) next.set(affected, lastGood);
          else next.delete(affected);
        }
        for (const problem of problems) if (!reported.has(problem)) diagnostic(problem);
        reported = problems;
        unreadableTaskOwners = taskOwners;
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
