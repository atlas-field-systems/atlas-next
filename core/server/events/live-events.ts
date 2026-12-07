import type { Server } from 'node:https';
import type { Duplex } from 'node:stream';
import { STATUS_CODES } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { pictureChanges, type PictureReader } from './picture.ts';
import { AdmissionError, type Admission, type AdmittedCaller, type Rejection } from '../http/admission.ts';
import type { EventLogStore } from './event-log-store.ts';

const maxBacklogBytes = 2 * 1024 * 1024;

function rejectUpgrade(socket: Duplex, status: number, error = STATUS_CODES[status], headers = '') {
  socket.end('HTTP/1.1 ' + status + ' ' + STATUS_CODES[status] +
    '\r\nConnection: close\r\nContent-Type: application/json\r\n' + headers + '\r\n' + JSON.stringify({ error }));
}

function streamRejection(stream: string, after: string | null, entries: ReturnType<EventLogStore['read']>): Rejection | undefined {
  if (stream !== 'picture' && stream !== 'events') return { status: 400, body: { error: 'Unknown stream' } };
  if (stream === 'picture') {
    if (after !== null) return { status: 400, body: { error: 'Picture streams have no cursor' } };
    return;
  }
  if (entries.kind === 'wrongRun') return { status: 409, body: { error: 'Cursor is invalid for this run. Replay with after=0.' } };
  if (entries.kind === 'invalidCursor') return { status: 400, body: { error: 'Bad Request' } };
}

// max-lines: 144
export function attachLiveEvents({ server, timeoutMs, admission, readPicture, log }: {
  server: Server;
  timeoutMs: number;
  admission: Admission;
  readPicture: PictureReader;
  log: EventLogStore;
}) {
  const sockets = new WebSocketServer({ noServer: true, handleProtocols(protocols) {
    const first = protocols.values().next().value;
    return first === 'atlas-subscribe' ? false : first ?? false;
  } });
  sockets.on('wsClientError', (error, socket, request) => {
    const version = request.headers['sec-websocket-version'];
    const headers = version === '13' || version === '8' ? '' : 'Sec-WebSocket-Version: 13, 8\r\n';
    rejectUpgrade(socket, request.method === 'GET' ? 400 : 405, error.message, headers);
  });
  const pictureStreams = new Map<WebSocket, () => void>();
  const firstPictureBytes = new WeakMap<WebSocket, number>();
  const callers = new WeakMap<WebSocket, AdmittedCaller>();
  // During replay, new live frames wait in the shared log behind the saved cursor.
  const replays = new WeakMap<WebSocket, { liveBytes: number }>();
  function enforceBacklogLimit(client: WebSocket) {
    // A fresh snapshot may itself exceed the backlog budget.
    const backlog = Math.max(0, client.bufferedAmount - (firstPictureBytes.get(client) ?? 0));
    if (backlog + (replays.get(client)?.liveBytes ?? 0) > maxBacklogBytes) client.terminate();
  }
  // Returns whether the client is still admitted. A revoked client is always terminated. Before
  // delivering data, a client whose admission cannot be read is terminated too.
  function terminateUnlessAdmitted(client: WebSocket, whenUnknown: 'keep' | 'terminate') {
    const status = callers.get(client)?.recheck() ?? 'unknown';
    if (status === 'revoked' || (status === 'unknown' && whenUnknown === 'terminate')) client.terminate();
    return status === 'active';
  }
  const unsubscribe = log.subscribe(frames => {
    // Writes append before updating their in-memory views. Read the views once
    // the synchronous mutation (including a contact timeout) has finished.
    if (pictureStreams.size) queueMicrotask(() => {
      for (const update of pictureStreams.values()) update();
    });
    for (const frame of frames) {
      const size = Buffer.byteLength(frame);
      for (const client of sockets.clients) {
        if (pictureStreams.has(client) || client.readyState !== WebSocket.OPEN || !terminateUnlessAdmitted(client, 'terminate')) continue;
        const replay = replays.get(client);
        if (replay) replay.liveBytes += size;
        else client.send(frame);
        enforceBacklogLimit(client);
      }
    }
  });
  admission.onRecheck(reason => {
    for (const client of sockets.clients) {
      if (reason.kind === 'revoked') {
        if (callers.get(client)?.apiKeyId === reason.apiKeyId) client.terminate();
      } else if (client.readyState === WebSocket.OPEN && terminateUnlessAdmitted(client, 'keep') && reason.kind === 'heartbeat') {
        client.ping();
        enforceBacklogLimit(client);
      }
    }
  });
  const timer = setInterval(admission.heartbeat, Math.max(1, Math.floor(timeoutMs / 2))).unref();
  const close = server.close.bind(server);
  server.close = callback => {
    clearInterval(timer);
    unsubscribe();
    for (const client of sockets.clients) client.terminate();
    return close(callback);
  };
  server.on('upgrade', (req, socket, head) => {
    const reject = (status: number, error?: string) => rejectUpgrade(socket, status, error);
    if (!server.listening) return reject(503);
    const [path, query] = (req.url ?? '').split(/\?(.*)/s);
    const params = new URLSearchParams(query);
    const ticket = params.get('ticket');
    const wrongPath = path !== '/events';
    // Reject a wrong path before an Event ticket can be consumed (D413).
    if (ticket !== null && wrongPath) return reject(404);
    const stream = params.get('stream') ?? 'events';
    const after = params.get('after');
    let caller: AdmittedCaller;
    let entries: ReturnType<EventLogStore['read']>;
    try {
      const authenticated = admission.authenticate(req.headers, ticket);
      if (wrongPath) return reject(404);
      caller = admission.admit(req.headers, authenticated);
      entries = log.read(after);
      const invalid = streamRejection(stream, after, entries);
      if (invalid) return reject(invalid.status, invalid.body.error);
      caller.recordContact();
    } catch (error) {
      if (!(error instanceof AdmissionError)) throw error;
      return reject(error.rejection.status, error.rejection.body.error);
    }
    const { gatewayId } = caller;
    sockets.handleUpgrade(req, socket, head, client => {
      callers.set(client, caller);
      client.on('error', () => client.terminate());
      const heartbeat = () => {
        try { if (terminateUnlessAdmitted(client, 'keep')) caller.recordContact(); }
        catch { client.terminate(); }
      };
      client.on('ping', heartbeat).on('pong', heartbeat);
      if (stream === 'picture') {
        if (!terminateUnlessAdmitted(client, 'terminate')) return;
        const changes = pictureChanges();
        const initial = readPicture(gatewayId);
        changes(initial);
        const frame = JSON.stringify({ type: 'picture', ...initial });
        firstPictureBytes.set(client, Buffer.byteLength(frame));
        client.send(frame, error => {
          firstPictureBytes.delete(client);
          if (error) client.terminate();
        });
        pictureStreams.set(client, () => {
          if (client.readyState !== WebSocket.OPEN || !terminateUnlessAdmitted(client, 'terminate')) return;
          const delta = changes(readPicture(gatewayId));
          if (delta) client.send(JSON.stringify({ type: 'pictureChange', ...delta }));
          enforceBacklogLimit(client);
        });
        client.once('close', () => pictureStreams.delete(client));
        return;
      }
      if (entries.kind !== 'ready' || !entries.remaining) return;
      let initialRemaining = entries.remaining;
      const replay = { liveBytes: 0 };
      replays.set(client, replay);
      const replayNext = () => {
        if (client.readyState !== WebSocket.OPEN || !terminateUnlessAdmitted(client, 'terminate')) return;
        const frame = entries.next();
        if (frame === undefined) return;
        if (initialRemaining > 0) initialRemaining--;
        else replay.liveBytes -= Buffer.byteLength(frame);
        // Wait for the write before fetching another frame from a long history.
        client.send(frame, error => {
          if (error) client.terminate();
          else if (replays.has(client)) setImmediate(replayNext);
        });
        enforceBacklogLimit(client);
        if (!entries.remaining) replays.delete(client);
      };
      replayNext();
    });
  });
}
