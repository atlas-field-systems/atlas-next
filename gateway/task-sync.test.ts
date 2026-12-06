import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocketServer, type WebSocket } from 'ws';
import { taskSync } from './task-sync.ts';

test('Task sync reconnects when a Picture change arrives before the snapshot', { timeout: 5000 }, async t => {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(() => {
    for (const socket of server.clients) socket.terminate();
    return new Promise<void>(resolve => server.close(() => resolve()));
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');

  const connected = new Promise<WebSocket>(resolve => server.once('connection', resolve));
  const stream = taskSync('http://127.0.0.1:' + address.port, () => ({}), () => {}, async () => {});
  t.after(() => stream.close());
  const socket = await connected;
  const nextConnection = once(server, 'connection');
  const outcome = Promise.race([
    once(socket, 'close').then(() => 'closed'),
    once(socket, 'pong').then(() => 'pong')
  ]);

  socket.send(JSON.stringify({ type: 'pictureChange', changed: {}, removed: {} }));
  // A pong proves the gateway processed the change and kept the connection open.
  socket.ping();
  assert.equal(await outcome, 'closed');
  await nextConnection;
});
