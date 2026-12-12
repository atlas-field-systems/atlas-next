import { openEventLogFile } from './event-log-store.ts';
import { pointObservation } from '../testing/point-observation.ts';
import { get } from 'node:https';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('a program resumes after its last event and then follows live registrations', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', reports: [], commands: [], settings: [] };
  async function nextRegistration(stream: Awaited<ReturnType<typeof core.liveEvents>>) {
    for (;;) {
      const event = await stream.next();
      if (event.type !== 'gatewayContact') return event;
    }
  }
  async function register() {
    const response = await gateway.register({ description, availableCommands: [] });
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
  const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };
  const firstGateway = await first.registerGateway();
  await firstGateway.register(registration);
  const [{ cursor }] = await first.events(() => true);
  assert.equal(typeof cursor, 'string');
  await first.close();
  const second = await startTestCore(t, first.dataDir);
  const secondGateway = await second.registerGateway();
  await secondGateway.register(registration);
  const socket = new WebSocket(new URL('/events?after=' + cursor, second.url), { ca: second.cert,
    headers: { authorization: 'Bearer ' + second.apiKey, 'atlas-protocol-version': protocolVersion } });
  try { await assert.rejects(once(socket, 'open'), /409/); }
  finally { socket.terminate(); }
  await assert.rejects(second.liveEvents(t, String(cursor), firstGateway), /404/);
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

test('Core negotiates event log subprotocols without accepting the retired Picture handshake', async t => {
  const core = await startTestCore(t);
  const options = { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } };
  const url = new URL('/events?after=0', core.url);
  const legacy = new WebSocket(url, 'atlas-subscribe', options);
  try {
    await assert.rejects(once(legacy, 'open'), /Server sent no subprotocol/);
  } finally { legacy.terminate(); }
  const client = new WebSocket(url, 'event-reader', options);
  try {
    await once(client, 'open');
    assert.equal(client.protocol, 'event-reader');
  } finally { client.terminate(); }
});

test('a stalled reader disconnects while a peer keeps up, then replays every missed event', { timeout: 30000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const slow = await core.liveEvents(t);
  const stalledPicture = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type: initialType, ...initialPicture } = await stalledPicture.next();
  assert.equal(initialType, 'picture');
  assert.deepEqual(initialPicture, (await core.commandInterface.send('/picture')).body);
  stalledPicture.socket.pause();
  const pictureClosed = once(stalledPicture.socket, 'close');
  const peer = await core.liveEvents(t);
  const registration = await gateway.register({ description: { type: 'quadcopter', reports: ['observation'], commands: [], settings: [] }, availableCommands: [] });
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
    const payload = { ...pointObservation, description: index + padding };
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
  stalledPicture.socket.resume();
  await Promise.all([closed, pictureClosed]);
  const fresh = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type: freshType, ...freshPicture } = await fresh.next();
  assert.equal(freshType, 'picture');
  assert.deepEqual(freshPicture, (await core.commandInterface.send('/picture')).body);
  fresh.socket.terminate();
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

test('a browser redeems a session ticket for replay and live events until revocation', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  setupAdmin(core.dataDir, 'root', 'password');
  const login = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
  assert.ok(isRecord(login.body) && typeof login.body.session === 'string');
  const admin = core.client('command-key', { session: login.body.session });
  const created = await admin.send('/admin/api-keys', { name: 'browser' });
  assert.equal(created.status, 201);
  const key = created.body;
  assert.ok(isRecord(key) && typeof key.key === 'string' && typeof key.id === 'string');
  const browser = core.client(key.key, { session: login.body.session });
  const path = '/events/tickets';
  assert.equal((await core.client().call(path, 'POST')).status, 401);
  assert.equal((await core.client(core.apiKey, { programVersion: 'old', session: login.body.session }).call(path, 'POST')).status, 409);
  async function ticketUrl(client = browser) {
    const { status, body } = await client.call(path, 'POST');
    assert.equal(status, 201);
    assert.ok(isRecord(body) && typeof body.ticket === 'string');
    return new URL('/events?after=0&ticket=' + body.ticket, core.url);
  }
  const connect = (url: URL) => new WebSocket(url, { ca: core.cert });
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
  const expired = await ticketUrl();
  t.mock.timers.tick(30_000);
  await assert.rejects(once(connect(expired), 'open'), /401/);
  t.mock.timers.reset();
  const mismatched = new WebSocket(await ticketUrl(), { ca: core.cert, headers: { 'atlas-protocol-version': 'old' } });
  await assert.rejects(once(mismatched, 'open'), /409/);
  const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };
  const gateway = await core.registerGateway();
  const missed = await gateway.register(registration);
  const url = await ticketUrl();
  const socket = connect(url);
  const messages = on(socket, 'message');
  try {
    await once(socket, 'open');
    await assert.rejects(once(connect(url), 'open'), /401/);
    const live = await gateway.register(registration);
    for (const expected of [missed, live]) {
      for (;;) {
        const { value } = await messages.next();
        assert.ok(value);
        const event = parseJson(String(value[0]));
        assert.ok(isRecord(event));
        if (event.type !== 'registration') continue;
        assert.deepEqual(expected.body, { assetId: event.assetId });
        break;
      }
    }
    const pictureUrl = await ticketUrl();
    pictureUrl.searchParams.delete('after');
    pictureUrl.searchParams.set('stream', 'picture');
    const pictureSocket = connect(pictureUrl);
    try {
      const message: unknown[] = await once(pictureSocket, 'message');
      const frame = parseJson(String(message[0]));
      assert.ok(isRecord(frame));
      const { type, ...picture } = frame;
      assert.equal(type, 'picture');
      assert.deepEqual(picture, (await browser.send('/picture')).body);
    } finally { pictureSocket.terminate(); }
    const unused = await ticketUrl();
    const closed = once(socket, 'close');
    assert.equal((await admin.call('/admin/api-keys/' + key.id, 'DELETE')).status, 200);
    await closed;
    await assert.rejects(once(connect(unused), 'open'), /401/);
  } finally { socket.terminate(); }
  const beforePasswordChange = await ticketUrl(admin);
  assert.equal((await admin.send('/accounts/password', { password: 'new-password' })).status, 200);
  await assert.rejects(once(connect(beforePasswordChange), 'open'), /401/);
});

test('a gateway timeout publishes every derived picture change without another write', { timeout: 5000 }, async t => {
  const core = await startTestCore(t, undefined, [], 500);
  const gateway = await core.registerGateway();
  const { body: asset } = await gateway.register({
    description: { type: 'quadcopter', reports: [], commands: ['land'], settings: [] }, availableCommands: ['land']
  });
  assert.ok(isRecord(asset) && typeof asset.assetId === 'string');
  await gateway.send('/assets/' + asset.assetId + '/reports/contact', { inContact: true });
  await core.commandInterface.send('/tasks', { assetId: asset.assetId, command: { name: 'land' } });
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type, ...initial } = await stream.next();
  assert.equal(type, 'picture');
  assert.deepEqual(initial, (await core.commandInterface.send('/picture')).body);
  assert.partialDeepStrictEqual(initial, { assets: [{ inContact: true }] });
  const frame = await stream.next();
  const { body } = await core.commandInterface.send('/picture');
  assert.ok(isRecord(body));
  assert.deepEqual(frame, { type: 'pictureChange',
    changed: { gateways: body.gateways, assets: body.assets, tasks: body.tasks, taskQueues: body.taskQueues }, removed: {} });
  assert.partialDeepStrictEqual(body, { assets: [{ inContact: false }], tasks: [{ stale: true }] });

  // Opening the gateway stream restores contact before its snapshot. Only existing readers need that delta.
  const returning = await core.liveEvents(t, undefined, { ...gateway, stream: 'picture' });
  const restored = await returning.next();
  assert.partialDeepStrictEqual(restored, { type: 'picture', assets: [{ inContact: true }], taskQueues: [{ stale: false }] });
  assert.partialDeepStrictEqual(await stream.next(), {
    type: 'pictureChange', changed: { assets: restored.assets, tasks: restored.tasks, taskQueues: restored.taskQueues }
  });
  await gateway.send('/assets/' + asset.assetId + '/reports/contact', { inContact: false });
  assert.partialDeepStrictEqual(await returning.next(), {
    type: 'pictureChange', changed: { assets: [{ inContact: false }], tasks: [{ stale: true }], taskQueues: [{ stale: true }] }
  });
});

test('an unsupported WebSocket version gets a JSON Core API error', async t => {
  const core = await startTestCore(t);
  const response = await new Promise<import('node:http').IncomingMessage>((resolve, reject) => {
    get(new URL('/events?stream=picture', core.url), { ca: core.cert, headers: {
      authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion,
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '12',
      'sec-websocket-key': Buffer.alloc(16).toString('base64')
    } }, resolve).on('error', reject);
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.headers['content-type'], 'application/json');
  const body = parseJson(await text(response));
  assert.ok(isRecord(body) && typeof body.error === 'string');
});

test('late Picture readers share updates without losing gateway scope or repeating unchanged reports', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const other = await core.registerGateway();
  const registration = { description: { type: 'rover', reports: ['battery'], settings: [], commands: [] }, availableCommands: [] };
  const own = (await gateway.register(registration)).body;
  const foreign = (await other.register(registration)).body;
  assert.ok(isRecord(own) && isRecord(foreign));
  const first = await core.liveEvents(t, undefined, { stream: 'picture' });
  const scoped = await core.liveEvents(t, undefined, { ...gateway, stream: 'picture' });
  assert.partialDeepStrictEqual(await first.next(), { assets: [own, foreign] });
  assert.partialDeepStrictEqual(await scoped.next(), { assets: [own] });

  async function report(sender: typeof gateway, id: unknown, percent: number) {
    const path = '/assets/' + id;
    assert.equal((await sender.send(path + '/reports/battery', { percent })).status, 201);
    return { type: 'pictureChange', changed: { assets: [(await sender.send(path)).body] }, removed: {} };
  }

  const initial = await report(gateway, own.assetId, 84);
  assert.deepEqual(await first.next(), initial);
  assert.deepEqual(await scoped.next(), initial);
  const late = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type, ...snapshot } = await late.next();
  assert.equal(type, 'picture');
  assert.deepEqual(snapshot, (await core.commandInterface.send('/picture')).body);

  await report(gateway, own.assetId, 84);
  const otherChange = await report(other, foreign.assetId, 45);
  for (const reader of [first, late]) assert.deepEqual(await reader.next(), otherChange);
  first.socket.terminate();
  const change = await report(gateway, own.assetId, 81);
  for (const reader of [scoped, late]) assert.deepEqual(await reader.next(), change);
});

test('a replay read failure closes that reader while Core keeps accepting live events', { timeout: 5000 }, async t => {
  const core = await startTestCore(t, undefined, [], undefined, {
    openEventLog(path) {
      return { ...openEventLogFile(path), read() { throw new Error('disk unavailable'); } };
    }
  });
  const gateway = await core.registerGateway();
  const live = await core.liveEvents(t);
  const failed = await core.liveEvents(t, '0');
  await assert.rejects(failed.next(), /Event stream closed/);
  const registration = await gateway.register({
    description: { type: 'rover', reports: [], commands: [], settings: [] }, availableCommands: []
  });
  assert.equal(registration.status, 201);
  assert.deepEqual(registration.body, { assetId: (await live.next()).assetId });
});
