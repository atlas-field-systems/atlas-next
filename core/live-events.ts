import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { Server } from 'node:https';
import { STATUS_CODES } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { versionMismatch } from './version.ts';

export function createEventLog(path: string) {
  // The one-based line number is stable for the lifetime of this run's log.
  const history = existsSync(path) ? readFileSync(path, 'utf8').split('\n').filter(Boolean) : [];
  const sockets = new WebSocketServer({ noServer: true });
  const identities = new WeakMap<WebSocket, string>();
  function message(line: string, cursor: number) {
    return JSON.stringify({ ...JSON.parse(line), cursor });
  }
  return {
    append(event: object) {
      const line = JSON.stringify(event);
      appendFileSync(path, line + '\n', { flush: true });
      const cursor = history.push(line);
      const frame = message(line, cursor);
      for (const client of sockets.clients) {
        if (client.readyState === WebSocket.OPEN) client.send(frame);
      }
    },
    disconnect(id: string) {
      for (const client of sockets.clients) {
        if (identities.get(client) === id) client.terminate();
      }
    },
    attach(server: Server, authenticate: (header?: string) => string | undefined) {
      server.on('upgrade', (req, socket, head) => {
        const reject = (status: number, error = STATUS_CODES[status]) =>
          socket.end('HTTP/1.1 ' + status + ' ' + STATUS_CODES[status] +
            '\r\nConnection: close\r\nContent-Type: application/json\r\n\r\n' + JSON.stringify({ error }));
        const id = authenticate(req.headers.authorization);
        if (!id) return reject(401);
        const mismatch = versionMismatch('Program', req.headers['atlas-protocol-version']);
        if (mismatch) return reject(409, mismatch.error);
        const [path, query] = (req.url ?? '').split(/\?(.*)/s);
        if (path !== '/events') return reject(404);
        const after = new URLSearchParams(query).get('after');
        const cursor = after === null ? history.length : Number(after);
        if ((after !== null && !/^\d+$/.test(after)) || cursor > history.length) return reject(400);
        sockets.handleUpgrade(req, socket, head, client => {
          identities.set(client, id);
          client.on('error', () => client.terminate());
          // Queue replay synchronously so subsequent appends follow it on this socket.
          for (let index = cursor; index < history.length; index++) {
            client.send(message(history[index], index + 1));
          }
        });
      });
    }
  };
}
