import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { startIp } from '../gateway/ip.ts';

test('a pending registration only delays its own identity', { timeout: 5000 }, async t => {
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const listening = Promise.withResolvers();
  const server = startIp('127.0.0.1', 0, 'shared', 10000, async identity => {
    if (identity === 'slow') {
      started.resolve();
      await release.promise;
    }
  }, async () => {}, () => {}, () => ({}), listening.resolve);
  t.after(() => {
    release.resolve();
    for (const client of server.clients) client.terminate();
    server.close();
  });
  const { port } = await listening.promise;
  async function greet(linkIdentity, secret = 'shared') {
    const socket = new WebSocket('ws://127.0.0.1:' + port);
    socket.on('error', () => {});
    await once(socket, 'open');
    const reply = once(socket, 'message');
    socket.send(JSON.stringify({ kind: 'hello', record: { linkIdentity, secret } }));
    const [message] = await reply;
    return JSON.parse(message.toString()).kind;
  }
  const slow = greet('slow');
  await started.promise;
  assert.equal(await greet('other'), 'welcome');
  assert.equal(await greet('slow', 'wrong'), 'error');
  release.resolve();
  assert.equal(await slow, 'welcome');
});
