import type { Server } from 'node:https';
import type { Duplex } from 'node:stream';
import { STATUS_CODES } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { pictureStreams, type PictureReader } from './picture.ts';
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

interface LiveOptions {
  server: Server;
  timeoutMs: number;
  admission: Admission;
  picture: PictureReader;
  log: EventLogStore;
  diagnostic: (message: string) => void;
}

type Ready = Extract<ReturnType<EventLogStore['read']>, { kind: 'ready' }>;

function eventStreams(canSend: (client: WebSocket) => boolean, diagnostic: LiveOptions['diagnostic']) {
  // Live events wait on disk behind the reader's cursor until replay catches up.
  const readers = new Map<WebSocket, { liveBytes: number } | undefined>();

  function subscribe(client: WebSocket, entries: Ready) {
    client.once('close', () => readers.delete(client));
    let initialRemaining = entries.remaining;
    if (!initialRemaining) {
      readers.set(client, undefined);
      return;
    }
    const replay = { liveBytes: 0 };
    readers.set(client, replay);
    function replayNext() {
      if (!canSend(client)) return;
      let frame;
      try { frame = entries.next(); }
      catch (error) {
        diagnostic('Event replay failed: ' + String(error));
        return client.terminate();
      }
      if (frame === undefined) return client.terminate();
      if (initialRemaining > 0) initialRemaining--;
      else replay.liveBytes -= Buffer.byteLength(frame);
      // Queue the last replay frame before switching the reader to live delivery.
      const caughtUp = !entries.remaining;
      client.send(frame, error => {
        if (error) client.terminate();
        else if (!caughtUp) setImmediate(replayNext);
      });
      if (caughtUp) readers.set(client, undefined);
      enforceBacklog(client, replay.liveBytes);
    }
    replayNext();
  }

  function publish(frames: readonly string[]) {
    for (const frame of frames) {
      const size = Buffer.byteLength(frame);
      for (const [client, replay] of readers) {
        if (!canSend(client)) continue;
        if (replay) replay.liveBytes += size;
        else client.send(frame);
        enforceBacklog(client, replay?.liveBytes ?? 0);
      }
    }
  }
  return { subscribe, publish };
}

function enforceBacklog(client: WebSocket, extraBytes = 0) {
  if (client.bufferedAmount + extraBytes > maxBacklogBytes) client.terminate();
}

function acceptStreams({ server, admission, log }: LiveOptions,
  connected: (client: WebSocket, caller: AdmittedCaller, stream: string, entries: Ready) => void) {
  const sockets = new WebSocketServer({ noServer: true, handleProtocols(protocols) {
    const first = protocols.values().next().value;
    return first === 'atlas-subscribe' ? false : first ?? false;
  } });
  sockets.on('wsClientError', (error, socket, request) => {
    const version = request.headers['sec-websocket-version'];
    const headers = version === '13' || version === '8' ? '' : 'Sec-WebSocket-Version: 13, 8\r\n';
    rejectUpgrade(socket, request.method === 'GET' ? 400 : 405, error.message, headers);
  });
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
    if (entries.kind !== 'ready') return reject(400);
    sockets.handleUpgrade(req, socket, head, client => connected(client, caller, stream, entries));
  });
  return sockets;
}

export function attachLiveEvents(options: LiveOptions) {
  const { server, timeoutMs, admission, picture, log, diagnostic } = options;
  const sockets = acceptStreams(options, (client, caller, stream, entries) => {
    callers.set(client, caller);
    client.on('error', () => client.terminate());
    const heartbeat = () => {
      try { if (terminateUnlessAdmitted(client, 'keep')) caller.recordContact(); }
      catch { client.terminate(); }
    };
    client.on('ping', heartbeat).on('pong', heartbeat);
    if (stream === 'picture') subscribePicture(client, caller.gatewayId);
    else events.subscribe(client, entries);
  });
  const pictures = pictureStreams(picture);
  const events = eventStreams(canSend, diagnostic);
  const firstPictureBytes = new WeakMap<WebSocket, number>();
  const callers = new WeakMap<WebSocket, AdmittedCaller>();
  function canSend(client: WebSocket) {
    return client.readyState === WebSocket.OPEN && terminateUnlessAdmitted(client, 'terminate');
  }
  function subscribePicture(client: WebSocket, gatewayId: AdmittedCaller['gatewayId']) {
    if (!canSend(client)) return;
    const unsubscribe = pictures.subscribe(gatewayId, frame => {
      firstPictureBytes.set(client, Buffer.byteLength(frame));
      client.send(frame, error => {
        firstPictureBytes.delete(client);
        if (error) client.terminate();
      });
    }, frame => {
      if (!canSend(client)) return;
      client.send(frame);
      enforceBacklog(client, -(firstPictureBytes.get(client) ?? 0));
    });
    client.once('close', unsubscribe);
  }
  // Returns whether the client is still admitted. A revoked client is always terminated. Before
  // delivering data, a client whose admission cannot be read is terminated too.
  function terminateUnlessAdmitted(client: WebSocket, whenUnknown: 'keep' | 'terminate') {
    const status = callers.get(client)?.recheck() ?? 'unknown';
    if (status === 'revoked' || (status === 'unknown' && whenUnknown === 'terminate')) client.terminate();
    return status === 'active';
  }
  const unsubscribe = log.subscribe((frames, records) => {
    pictures.committed(records);
    events.publish(frames);
  });
  admission.onRecheck(reason => {
    for (const client of sockets.clients) {
      if (reason.kind === 'revoked') {
        if (callers.get(client)?.apiKeyId === reason.apiKeyId) client.terminate();
      } else if (client.readyState === WebSocket.OPEN && terminateUnlessAdmitted(client, 'keep') && reason.kind === 'heartbeat') {
        client.ping();
        enforceBacklog(client, -(firstPictureBytes.get(client) ?? 0));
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
}
