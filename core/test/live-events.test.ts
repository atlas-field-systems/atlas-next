import test from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { isRecord, parseJson, startTestCore } from './harness.ts';

test('a program resumes after its last event and then follows live registrations', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const description = { reports: [], commands: [], settings: [] };
  async function connect(after?: unknown) {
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
        const event = parseJson(String(value[0]));
        assert.ok(isRecord(event));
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

test('another run rejects a saved cursor even at the same position', async t => {
  const first = await startTestCore(t);
  const registration = { description: { reports: [], commands: [], settings: [] } };
  await first.gateway().register(registration);
  const [{ cursor }] = await first.events();
  await first.close();
  const second = await startTestCore(t, first.dataDir);
  await second.gateway().register(registration);
  const socket = new WebSocket(new URL('/events?after=' + cursor, second.url), { ca: second.cert,
    headers: { authorization: 'Bearer ' + second.apiKey, 'atlas-protocol-version': protocolVersion } });
  try { await assert.rejects(once(socket, 'open'), /409/); }
  finally { socket.terminate(); }
});

test('Core pings an idle live-events connection', async t => {
  const core = await startTestCore(t, undefined, [], 100);
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  try {
    await once(socket, 'ping', { signal: AbortSignal.timeout(1000) });
  } finally { socket.terminate(); }
});
