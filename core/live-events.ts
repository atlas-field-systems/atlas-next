import { randomUUID } from 'node:crypto';
import { appendFileSync, openSync, closeSync, fsyncSync, ftruncateSync } from 'node:fs';
import type { Server } from 'node:https';
import { STATUS_CODES } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { versionMismatch } from './version.ts';

export function createEventLog(path: string, active: (id: string) => boolean | undefined, stop: () => void) {
  const file = openSync(path, 'a');
  let committedLength = 0;
  let failed = false;
  const runId = randomUUID();
  // The one-based line number is stable for the lifetime of this run's log.
  const eventLogEntries: string[] = [];
  const sockets = new WebSocketServer({ noServer: true });
  const identities = new WeakMap<WebSocket, string>();
  function authorized(client: WebSocket, delivery = false) {
    const id = identities.get(client);
    const status = id && active(id);
    if (status === false || (delivery && status !== true)) client.terminate();
    return status === true;
  }
  function message(line: string, cursor: number) {
    return JSON.stringify({ ...JSON.parse(line), cursor: runId + "." + cursor });
  }
  return {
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
        const cursor = eventLogEntries.push(line);
        const frame = message(line, cursor);
        for (const client of sockets.clients) {
          if (client.readyState === WebSocket.OPEN && authorized(client, true)) client.send(frame);
        }
      }
    },
    close() { failed = true; closeSync(file); },
    recheck() { for (const client of sockets.clients) authorized(client); },
    disconnect(id: string) {
      for (const client of sockets.clients) {
        if (identities.get(client) === id) client.terminate();
      }
    },
    attach(server: Server, timeoutMs: number, authenticate: (header?: string) => string | undefined, heard: (header?: string) => void, recheckDownloads: () => void) {
      const timer = setInterval(() => {
        recheckDownloads();
        for (const client of sockets.clients) if (client.readyState === WebSocket.OPEN && authorized(client)) client.ping();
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
        let id: string | undefined;
        try { id = authenticate(req.headers.authorization); } catch { return reject(503); }
        if (!id) return reject(401);
        const mismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
        if (mismatch) return reject(409, mismatch.error);
        const [path, query] = (req.url ?? '').split(/\?(.*)/s);
        if (path !== '/events') return reject(404);
        const after = new URLSearchParams(query).get('after');
        const saved = after?.match(/^([a-f0-9-]+)\.(\d+)$/);
        if (after && after !== '0' && saved?.[1] !== runId) return reject(409, 'Cursor is invalid for this run. Replay with after=0.');
        const cursor = after === null ? eventLogEntries.length : Number(saved?.[2] ?? after);
        if (after === '' || cursor > eventLogEntries.length) return reject(400);
        try { heard(req.headers.authorization); } catch { return reject(503); }
        sockets.handleUpgrade(req, socket, head, client => {
          identities.set(client, id);
          client.on('error', () => client.terminate());
          const heartbeat = () => {
            try { if (authorized(client)) heard(req.headers.authorization); }
            catch { client.terminate(); }
          };
          client.on('ping', heartbeat).on('pong', heartbeat);
          // Queue replay synchronously so subsequent appends follow it on this socket.
          for (let index = cursor; index < eventLogEntries.length; index++) {
            if (!authorized(client, true)) return;
            client.send(message(eventLogEntries[index], index + 1));
          }
        });
      });
    }
  };
}
