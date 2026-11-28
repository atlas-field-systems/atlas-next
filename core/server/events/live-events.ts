import { randomUUID } from 'node:crypto';
import { appendFileSync, openSync, closeSync, fsyncSync, ftruncateSync } from 'node:fs';
import type { Server } from 'node:https';
import { STATUS_CODES } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { versionMismatch } from '../http/version.ts';
import type { GatewayContact, GatewayId } from '../assets/contact.ts';

import type { createEventTickets } from './event-tickets.ts';
const maxBacklogBytes = 2 * 1024 * 1024;

export function createEventLog(path: string, active: (id: string) => boolean | undefined, stop: () => void) {
  const file = openSync(path, 'a');
  let committedLength = 0;
  let failed = false;
  const runId = randomUUID();
  // The one-based line number is stable for the lifetime of this run's log.
  const eventLogEntries: string[] = [];
  const sockets = new WebSocketServer({ noServer: true });
  const stateStreams = new Map<WebSocket, { send: Map<string, () => void>; writing: Set<{ bytes: number }> }>();
  const identities = new WeakMap<WebSocket, { id: string; sessionActive?: () => boolean }>();
  // During replay, new live frames wait in the shared log behind the saved cursor.
  const replays = new WeakMap<WebSocket, { liveBytes: number }>();
  function enforceBacklogLimit(client: WebSocket) {
    // A full Asset state can exceed the backlog limit by itself.
    const firstState = stateStreams.get(client)?.writing.values().next().value;
    const backlog = Math.max(0, client.bufferedAmount - (firstState?.bytes ?? 0));
    if (backlog + (replays.get(client)?.liveBytes ?? 0) > maxBacklogBytes) client.terminate();
  }
  function authorized(client: WebSocket, delivery = false) {
    const identity = identities.get(client);
    let status = identity && active(identity.id);
    if (status && identity?.sessionActive) {
      try { status = identity.sessionActive(); } catch { status = undefined; }
    }
    if (status === false || (delivery && status !== true)) client.terminate();
    return status === true;
  }
  function message(line: string, cursor: number) {
    return JSON.stringify({ ...JSON.parse(line), cursor: runId + "." + cursor });
  }
  return {
    stateChanged(assetId: string) {
      for (const stream of stateStreams.values()) stream.send.get(assetId)?.();
    },
    append(...events: object[]) {
      const lines = events.map(event => JSON.stringify(event));
      if (failed) throw new Error('Event log is closed');
      const bytes = Buffer.from(lines.join('\n') + '\n');
      try {
        appendFileSync(file, bytes);
        fsyncSync(file);
        committedLength += bytes.length;
      } catch (error) {
        try {
          ftruncateSync(file, committedLength);
          fsyncSync(file);
        } catch {
          failed = true;
          stop();
        }
        throw error;
      }
      for (const line of lines) {
        const frame = message(line, eventLogEntries.length + 1);
        eventLogEntries.push(frame);
        const size = Buffer.byteLength(frame);
        for (const client of sockets.clients) {
          if (client.readyState !== WebSocket.OPEN || !authorized(client, true)) continue;
          const replay = replays.get(client);
          if (replay) replay.liveBytes += size;
          else client.send(frame);
          enforceBacklogLimit(client);
        }
      }
    },
    close() { failed = true; closeSync(file); },
    recheck() { for (const client of sockets.clients) authorized(client); },
    disconnect(id: string) {
      for (const client of sockets.clients) {
        if (identities.get(client)?.id === id) client.terminate();
      }
    },
    attach(server: Server, timeoutMs: number, consumeTicket: ReturnType<typeof createEventTickets>['consume'], authenticate: (header?: string) => string | undefined, contact: GatewayContact, recheckDownloads: () => void, readState: (assetId: string, gatewayId: GatewayId) => object | undefined) {
      const timer = setInterval(() => {
        recheckDownloads();
        for (const client of sockets.clients) {
          if (client.readyState !== WebSocket.OPEN || !authorized(client)) continue;
          client.ping();
          enforceBacklogLimit(client);
        }
      }, Math.max(1, Math.floor(timeoutMs / 2))).unref();
      const close = server.close.bind(server);
      server.close = callback => {
        clearInterval(timer);
        for (const client of sockets.clients) client.terminate();
        return close(callback);
      };
      server.on('upgrade', (req, socket, head) => {
        const reject = (status: number, error = STATUS_CODES[status]) =>
          socket.end('HTTP/1.1 ' + status + ' ' + STATUS_CODES[status] +
            '\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify({ error }));
        if (!server.listening) return reject(503);
        const [path, query] = (req.url ?? '').split(/\?(.*)/s);
        const params = new URLSearchParams(query);
        const token = params.get('ticket');
        let id: string | undefined;
        let sessionActive: (() => boolean) | undefined;
        let version = req.headers['atlas-protocol-version'];
        try {
          if (token === null) {
            id = authenticate(req.headers.authorization);
          } else {
            if (path !== '/events') return reject(404);
            const ticket = consumeTicket(token);
            if (!ticket) return reject(401);
            const status = active(ticket.apiKeyId);
            if (status === undefined) return reject(503);
            if (!status) return reject(401);
            id = ticket.apiKeyId;
            sessionActive = ticket.sessionActive;
            version ??= ticket.version;
          }
        } catch { return reject(503); }
        if (!id) return reject(401);
        const mismatch = versionMismatch('Program', version);
        if (mismatch) return reject(409, mismatch.error);
        if (path !== '/events') return reject(404);
        const header = req.headers['atlas-gateway-id'];
        const gatewayId = contact.identify(header);
        if (header !== undefined && !gatewayId) return reject(404, 'Unknown gateway');
        const after = params.get('after');
        const saved = after?.match(/^([a-f0-9-]+)\.(\d+)$/);
        if (after && after !== '0' && saved?.[1] !== runId) return reject(409, 'Cursor is invalid for this run. Replay with after=0.');
        const cursor = after === null ? eventLogEntries.length : Number(saved?.[2] ?? after);
        if (after === '' || cursor > eventLogEntries.length) return reject(400);
        try { if (gatewayId) contact.heard(gatewayId); } catch { return reject(503); }
        sockets.handleUpgrade(req, socket, head, client => {
          identities.set(client, { id, sessionActive });
          client.on('error', () => client.terminate());
          const heartbeat = () => {
            try { if (authorized(client) && gatewayId) contact.heard(gatewayId); }
            catch { client.terminate(); }
          };
          client.on('ping', heartbeat).on('pong', heartbeat);
          if (gatewayId) {
            const stream = { send: new Map<string, () => void>(), writing: new Set<{ bytes: number }>() };
            stateStreams.set(client, stream);
            client.once('close', () => stateStreams.delete(client));
            client.on('message', data => {
              const assetId = data.toString();
              const sendState = () => {
                if (client.readyState !== WebSocket.OPEN || !authorized(client, true)) return;
                const state = readState(assetId, gatewayId) ?? null;
                const frame = JSON.stringify({ type: 'assetState', assetId, state });
                enforceBacklogLimit(client);
                if (client.readyState !== WebSocket.OPEN) return;
                const write = { bytes: Buffer.byteLength(frame) };
                stream.writing.add(write);
                client.send(frame, error => {
                  stream.writing.delete(write);
                  if (error) client.terminate();
                });
                if (state) stream.send.set(assetId, sendState);
              };
              sendState();
            });
          }
          const snapshot = eventLogEntries.length;
          if (cursor === snapshot) return;
          const replay = { liveBytes: 0 };
          replays.set(client, replay);
          let index = cursor;
          function replayNext() {
            if (client.readyState !== WebSocket.OPEN || !authorized(client, true)) return;
            const frame = eventLogEntries[index];
            if (index >= snapshot) replay.liveBytes -= Buffer.byteLength(frame);
            index++;
            // Wait for the write before fetching another frame from a long history.
            client.send(frame, error => {
              if (error) client.terminate();
              else if (replays.has(client)) setImmediate(replayNext);
            });
            enforceBacklogLimit(client);
            if (index === eventLogEntries.length) replays.delete(client);
          }
          replayNext();
        });
      });
    }
  };
}
