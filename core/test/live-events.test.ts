import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { isRecord, parseJson, startTestCore } from './harness.ts';

test('a program resumes after its last event and then follows live registrations', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const description = { reports: [], commands: [], settings: [] };
  async function nextRegistration(stream: Awaited<ReturnType<typeof core.liveEvents>>) {
    for (;;) {
      const event = await stream.next();
      if (event.type !== 'gatewayContact') return event;
    }
  }
  async function register() {
    const response = await core.gateway().register({ description });
    assert.equal(response.status, 201);
    return response.body;
  }
  const first = await core.liveEvents(t);
  const registration = await register();
  const event = await nextRegistration(first);
  assert.deepEqual(registration, { assetId: event.assetId });
  first.socket.close();
  await once(first.socket, 'close');
  const missed = [await register(), await register()];
  assert.ok(typeof event.cursor === 'string');
  const resumed = await core.liveEvents(t, event.cursor);
  const live = await register();
  for (const expected of [...missed, live]) {
    assert.deepEqual(expected, { assetId: (await nextRegistration(resumed)).assetId });
  }
});

test('another run rejects a saved cursor even at the same position', async t => {
  const first = await startTestCore(t);
  const registration = { description: { reports: [], commands: [], settings: [] } };
  await first.gateway().register(registration);
  const [{ cursor }] = await first.events(() => true);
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

test('a stalled reader disconnects while a peer keeps up, then replays every missed event', { timeout: 30000 }, async t => {
  const core = await startTestCore(t);
  const slow = await core.liveEvents(t);
  const peer = await core.liveEvents(t);
  const gateway = core.gateway();
  const registration = await gateway.register({ description: { reports: ['observation'], commands: [], settings: [] } });
  assert.ok(isRecord(registration.body));
  const path = '/assets/' + registration.body.assetId + '/reports/observation';
  const first = await slow.next();
  assert.ok(isRecord(first) && typeof first.cursor === 'string');
  assert.deepEqual(first, await peer.next());
  slow.socket.pause();
  const closed = once(slow.socket, 'close');
  const expected: Record<string, unknown>[] = [];
  const padding = 'x'.repeat(512 * 1024);
  async function publish(index: number) {
    const payload = { description: index + padding, latitude: 0, longitude: 0 };
    assert.equal((await gateway.send(path, payload)).status, 201);
    for (;;) {
      const event = await peer.next();
      assert.ok(isRecord(event));
      expected.push(event);
      if (event.kind === 'observation') {
        assert.deepEqual(event.payload, payload);
        return;
      }
    }
  }
  for (let i = 0; i < 32; i++) await publish(i);
  slow.socket.resume();
  await closed;
  const resumed = await core.liveEvents(t, first.cursor);
  const lastHistoricalCursor = expected.at(-1)?.cursor;
  let receivedHistory = false;
  resumed.socket.on('message', data => {
    const event = parseJson(String(data));
    if (isRecord(event) && event.cursor === lastHistoricalCursor) receivedHistory = true;
  });
  // A pong on this socket cannot overtake replay frames already queued by Core.
  const historyAtPong = new Promise<boolean>(resolve => {
    resumed.socket.once('pong', () => resolve(receivedHistory));
  });
  resumed.socket.ping();
  const [finishedBeforePong] = await Promise.all([historyAtPong, publish(32)]);
  assert.equal(finishedBeforePong, false, 'Core should answer a ping during replay');
  for (const event of expected) assert.deepEqual(await resumed.next(), event);
});
