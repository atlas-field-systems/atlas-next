import test from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { startTestCore } from './harness.ts';

test('a program resumes after its last event and then follows live registrations', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const description = { reports: [], commands: [], settings: [] };
  async function connect(after?: number) {
    const url = new URL('/events', core.url);
    url.protocol = 'wss:';
    if (after !== undefined) url.searchParams.set('after', String(after));
    const socket = new WebSocket(url, { ca: core.cert, headers: {
      authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
    } });
    const messages = on(socket, 'message');
    await once(socket, 'open');
    return { socket, async next() {
      for (;;) {
        const { value } = await messages.next();
        assert.ok(value);
        const event = JSON.parse(value[0].toString());
        if (event.type !== 'gatewayContact') return event;
      }
    } };
  }
  async function register() {
    const response = await core.gateway().register({ description });
    assert.equal(response.status, 201);
    return response.body;
  }
  const first = await connect();
  try {
    const registration = await register();
    const event = await first.next();
    assert.deepEqual(registration, { assetId: event.assetId });
    first.socket.close();
    await once(first.socket, 'close');
    const missed = [await register(), await register()];
    const resumed = await connect(event.cursor);
    try {
      const live = await register();
      for (const expected of [...missed, live]) {
        assert.deepEqual(expected, { assetId: (await resumed.next()).assetId });
      }
    } finally { resumed.socket.terminate(); }
  } finally { first.socket.terminate(); }
});
