import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { OutgoingHttpHeaders } from 'node:http';
import { get, request } from 'node:https';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { protocolVersion } from '@atlas/protocol';
import { WebSocket } from 'ws';
import { isRecord } from '../../../shared/record.ts';
import { openEventLogFile } from '../events/event-log-store.ts';
import { parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';

type TestCore = Awaited<ReturnType<typeof startTestCore>>;

async function diagnosticCount(core: TestCore, pattern: RegExp) {
  const diagnostic = await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8');
  return diagnostic.match(pattern)?.length ?? 0;
}

async function adminClient(core: TestCore) {
  setupAdmin(core.dataDir, 'root', 'password');
  const login = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
  assert.ok(isRecord(login.body) && typeof login.body.session === 'string');
  return core.client('command-key', { session: login.body.session });
}

async function issueTicket(browser: ReturnType<TestCore['client']>) {
  const issued = await browser.call('/events/tickets', 'POST');
  assert.equal(issued.status, 201);
  assert.ok(isRecord(issued.body) && typeof issued.body.ticket === 'string');
  return issued.body.ticket;
}

function upgradeRejection(core: TestCore, headers: OutgoingHttpHeaders, path = '/events') {
  return new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
    get(new URL(path, core.url), { ca: core.cert, headers: {
      'atlas-protocol-version': protocolVersion,
      connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13',
      'sec-websocket-key': Buffer.alloc(16).toString('base64'), ...headers
    } }, response => {
      text(response).then(body => resolve({ status: response.statusCode, body: parseJson(body) })).catch(reject);
    }).on('upgrade', (_response, socket) => {
      socket.destroy();
      reject(new Error('Expected Core to reject the WebSocket upgrade'));
    }).on('error', reject);
  });
}

test('HTTPS and WebSocket upgrades return the same admission errors', async t => {
  const core = await startTestCore(t);
  const cases = [
    { name: 'missing API key', key: null, status: 401, error: 'Valid API key required' },
    { name: 'bad API key', key: 'bad-key', status: 401, error: 'Valid API key required' },
    { name: 'Protocol version mismatch', key: core.apiKey, programVersion: 'old', status: 409,
      error: `Program Protocol version mismatch: expected ${protocolVersion}, received old` },
    { name: 'unknown Gateway ID', key: core.apiKey, gatewayId: 'unknown', status: 404, error: 'Unknown gateway' }
  ];
  for (const { name, key, programVersion, gatewayId, status, error } of cases) await t.test(name, async () => {
    const expected = { status, body: { error } };
    assert.deepEqual(await core.client(key, { programVersion, gatewayId }).send('/picture'), expected);
    assert.deepEqual(await upgradeRejection(core, {
      ...(key === null ? {} : { authorization: 'Bearer ' + key }),
      ...(programVersion ? { 'atlas-protocol-version': programVersion } : {}),
      ...(gatewayId ? { 'atlas-gateway-id': gatewayId } : {})
    }), expected);
  });
});

test('both doors return a logged 503 when the API key store is temporarily locked', async t => {
  const core = await startTestCore(t);
  const database = new DatabaseSync(join(core.dataDir, 'api-keys.sqlite'));
  const expected = { status: 503, body: { error: 'Try again shortly' } };
  const fault = /Admission could not read API keys: .*locked/g;
  try {
    database.exec('BEGIN EXCLUSIVE');
    assert.deepEqual(await core.client().send('/picture'), expected);
    assert.equal(await diagnosticCount(core, fault), 1);
    assert.deepEqual(await upgradeRejection(core, { authorization: 'Bearer ' + core.apiKey }), expected);
    assert.equal(await diagnosticCount(core, fault), 2);
  } finally { database.close(); }
  assert.equal((await core.client().send('/picture')).status, 200);
  await core.liveEvents(t);
});

test('both doors return a logged 503 when Core cannot record gateway contact', { timeout: 5000 }, async t => {
  let failAppend = false;
  const core = await startTestCore(t, undefined, [], 150, {
    openEventLog(path) {
      const file = openEventLogFile(path);
      return { ...file, append(bytes) {
        if (failAppend) throw new Error('injected gateway contact write failure');
        file.append(bytes);
      } };
    }
  });
  const gateway = await core.registerGateway();
  await core.events(event => event.type === 'gatewayContact' && event.inContact === false);

  const expected = { status: 503, body: { error: 'Try again shortly' } };
  const fault = /Admission could not record gateway contact: .*injected/g;
  failAppend = true;
  assert.deepEqual(await gateway.send('/picture'), expected);
  assert.equal(await diagnosticCount(core, fault), 1);
  assert.deepEqual(await upgradeRejection(core, { authorization: 'Bearer ' + core.apiKey,
    'atlas-gateway-id': gateway.gatewayId }), expected);
  assert.equal(await diagnosticCount(core, fault), 2);

  failAppend = false;
  const stream = await core.liveEvents(t, undefined, { gatewayId: gateway.gatewayId });
  const { type, gatewayId, inContact } = await stream.next();
  assert.deepEqual({ type, gatewayId, inContact }, { type: 'gatewayContact', gatewayId: gateway.gatewayId, inContact: true });
});

test('an Event ticket opens only one WebSocket and sign-out closes its stream', { timeout: 5000 }, async t => {
  const core = await startTestCore(t, undefined, [], 200);
  const browser = await adminClient(core);
  const ticket = await issueTicket(browser);
  const eventPath = '/events?ticket=' + ticket;
  const refused = { status: 401, body: { error: 'Valid API key required' } };
  assert.deepEqual(await core.client(null).call(eventPath, 'GET'), refused);
  assert.deepEqual(await core.client(ticket).call(eventPath, 'GET'), refused);

  const socket = new WebSocket(new URL(eventPath, core.url), { ca: core.cert });
  t.after(() => socket.terminate());
  await once(socket, 'open');
  assert.deepEqual(await core.client(ticket).call(eventPath, 'GET'), refused);
  assert.deepEqual(await upgradeRejection(core, {}, eventPath), refused);
  assert.deepEqual(await upgradeRejection(core, {}, '/events?ticket=invalid'), refused);
  const closed = once(socket, 'close');
  const program = await core.liveEvents(t, undefined, { key: 'command-key' });
  assert.equal((await browser.send('/logout', {})).status, 200);
  await closed;
  assert.equal((await browser.send('/picture')).status, 200);
  const gateway = await core.registerGateway();
  assert.deepEqual(await program.next().then(event => ({ type: event.type, gatewayId: event.gatewayId })),
    { type: 'gatewayRegistration', gatewayId: gateway.gatewayId });
});

test('a WebSocket on another path is admitted first, then refused, and leaves the Event ticket unused', async t => {
  const core = await startTestCore(t);
  const ticket = await issueTicket(await adminClient(core));
  const refused = { status: 401, body: { error: 'Valid API key required' } };
  assert.deepEqual(await core.client('bad-key').send('/nope'), refused);
  assert.deepEqual(await upgradeRejection(core, { authorization: 'Bearer bad-key' }, '/nope'), refused);
  assert.deepEqual(await upgradeRejection(core, {}, '/nope?ticket=' + ticket), refused);
  assert.deepEqual(await upgradeRejection(core, { authorization: 'Bearer ' + core.apiKey }, '/nope'),
    { status: 404, body: { error: 'Not Found' } });
  const socket = new WebSocket(new URL('/events?ticket=' + ticket, core.url), { ca: core.cert });
  t.after(() => socket.terminate());
  await once(socket, 'open');
});

test('an unreadable Event ticket session returns a logged 503', async t => {
  const core = await startTestCore(t);
  const browser = await adminClient(core);
  const ticket = await issueTicket(browser);

  const database = new DatabaseSync(join(core.dataDir, 'accounts.sqlite'));
  const expected = { status: 503, body: { error: 'Try again shortly' } };
  const fault = /Admission could not read Event ticket session: .*locked/g;
  try {
    database.exec('BEGIN EXCLUSIVE');
    assert.deepEqual(await upgradeRejection(core, {}, '/events?ticket=' + ticket), expected);
    assert.equal(await diagnosticCount(core, fault), 1);
    assert.deepEqual(await browser.call('/events/tickets', 'POST'), expected);
    assert.equal(await diagnosticCount(core, fault), 2);
    assert.equal((await browser.send('/picture')).status, 200);
  } finally { database.close(); }
});

test('a gateway write admitted before key revocation is refused before it commits', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const admin = await adminClient(core);
  const created = await admin.send('/admin/api-keys', { name: 'gateway' });
  assert.equal(created.status, 201);
  assert.ok(isRecord(created.body) && typeof created.body.key === 'string' && typeof created.body.id === 'string');
  const { key, id } = created.body;
  const gateway = await core.registerGateway(key);
  const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };
  const payload = JSON.stringify(registration);

  const pending = request(new URL('/registrations', core.url), { method: 'POST', ca: core.cert, headers: {
    authorization: 'Bearer ' + key, 'atlas-gateway-id': gateway.gatewayId,
    'atlas-protocol-version': protocolVersion, 'atlas-asset-protocol-version': protocolVersion,
    expect: '100-continue', 'content-length': Buffer.byteLength(payload)
  } });
  t.after(() => pending.destroy());
  const continued = once(pending, 'continue');
  const result = new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
    pending.once('error', reject).once('response', response => {
      text(response).then(body => resolve({ status: response.statusCode, body: parseJson(body) })).catch(reject);
    });
  });
  pending.flushHeaders();
  await continued;
  assert.equal((await admin.call('/admin/api-keys/' + id, 'DELETE')).status, 200);
  pending.end(payload);
  assert.deepEqual(await result, { status: 401, body: { error: 'API key revoked' } });

  const marker = await (await core.registerGateway()).register(registration);
  assert.equal(marker.status, 201);
  assert.ok(isRecord(marker.body));
  const assetId = marker.body.assetId;
  const replay = await core.events(event => event.type === 'registration' && event.assetId === assetId);
  assert.deepEqual(replay.filter(event => event.type === 'registration').map(event => event.assetId), [assetId]);
});
