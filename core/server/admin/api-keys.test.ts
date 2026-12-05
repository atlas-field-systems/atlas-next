import assert from 'node:assert/strict';
import { get } from 'node:https';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { eventLogEntries, parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';
import type { IncomingMessage } from 'node:http';
import { isRecord } from '../../../shared/record.ts';

test('Admin manages program access across runs and disconnects a revoked key', async t => {
  let core = await startTestCore(t);
  const { stat } = await import('node:fs/promises');
  assert.equal((await stat(core.dataDir + '/api-keys.sqlite')).mode & 0o777, 0o600);
  setupAdmin(core.dataDir, 'root', 'password');
  async function login(username: string) {
    const { body } = await core.commandInterface.send('/login', { username, password: 'password' });
    assert.ok(body && typeof body === 'object' && 'session' in body && typeof body.session === 'string');
    return core.client('command-key', { session: body.session });
  }
  let admin = await login('root');
  assert.equal((await admin.send('/api-keys')).status, 404);
  const created = await admin.send('/admin/api-keys', { name: 'field gateway' });
  assert.equal(created.status, 201);
  const key = created.body;
  assert.ok(key && typeof key === 'object' && 'key' in key && typeof key.key === 'string' && 'id' in key);
  assert.equal((await core.client(key.key).send('/picture')).status, 200);
  await core.close();
  core = await startTestCore(t, core.dataDir);
  admin = await login('root');
  const list = await admin.send('/admin/api-keys');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body) && list.body.some((row: unknown) => isRecord(row) && row.id === key.id && row.name === 'field gateway'));
  assert.ok(!JSON.stringify(list.body).includes(key.key));
  await admin.send('/admin/accounts/create', { username: 'crew', password: 'password', role: 'Operator' });
  const crew = await login('crew');
  const path = '/admin/api-keys/' + key.id;
  assert.equal((await crew.send('/admin/api-keys')).status, 403);
  assert.equal((await crew.send('/admin/api-keys', { name: 'extra' })).status, 403);
  assert.equal((await crew.call(path, 'DELETE')).status, 403);
  const first = await core.registerGateway(key.key);
  const second = await core.registerGateway(key.key);
  const streams = await Promise.all([first, second].map(gateway => core.liveEvents(t, undefined, gateway)));
  try {
    const uploaded = await admin.send('/objects?name=large', 'x'.repeat(12 * 1024 * 1024));
    assert.ok(uploaded.body && typeof uploaded.body === 'object' && 'objectId' in uploaded.body);
    const download = get(new URL('/objects/' + uploaded.body.objectId + '/file', core.url), { ca: core.cert,
      headers: { authorization: 'Bearer ' + key.key, 'atlas-protocol-version': protocolVersion } });
    const response = await new Promise<IncomingMessage>(resolve => download.once('response', resolve));
    const closed = Promise.all(streams.map(({ socket }) => once(socket, 'close', { signal: AbortSignal.timeout(2000) })));
    assert.equal((await admin.call(path, 'DELETE')).status, 200);
    await closed;
    response.resume();
    await new Promise<void>(resolve => response.once('close', resolve));
    assert.equal(response.complete, false);
    assert.equal((await core.client(key.key).send('/picture')).status, 401);
    for (const gateway of [first, second]) assert.equal((await gateway.send('/picture')).status, 401);
  } finally { for (const { socket } of streams) socket.terminate(); }
});

test('revoking a key that is both issued and configured stops it everywhere', async t => {
  let core = await startTestCore(t);
  setupAdmin(core.dataDir, 'root', 'password');
  const login = async () => {
    const { body } = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
    assert.ok(body && typeof body === 'object' && 'session' in body && typeof body.session === 'string');
    return core.client('command-key', { session: body.session });
  };
  const created = (await (await login()).send('/admin/api-keys', { name: 'gateway' })).body;
  assert.ok(created && typeof created === 'object' && 'key' in created && typeof created.key === 'string' && 'id' in created);
  await core.close();
  core = await startTestCore(t, core.dataDir, [created.key]);
  const admin = await login();
  const readKey = async () => {
    const { status, body } = await admin.send('/admin/api-keys');
    assert.equal(status, 200);
    assert.ok(Array.isArray(body));
    const rows: unknown[] = body;
    return rows.filter(isRecord).filter(row => row.id === created.id);
  };
  const path = '/admin/api-keys/' + created.id;
  assert.deepEqual(await readKey(), [{ id: created.id, name: 'gateway' }]);

  const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
  try {
    db.exec(`CREATE TRIGGER fail_config_revoke BEFORE INSERT ON revoked_config
      BEGIN SELECT raise(ABORT, 'test revoke failure'); END`);
    assert.equal((await admin.call(path, 'DELETE')).status, 500);
    assert.deepEqual(await readKey(), [{ id: created.id, name: 'gateway' }]);
    db.exec('DROP TRIGGER fail_config_revoke');
  } finally { db.close(); }
  assert.equal((await admin.call(path, 'DELETE')).status, 200);
  assert.equal((await core.client(created.key).send('/picture')).status, 401);
});

test('a key revoked in SQLite stops receiving live events', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway('command-key');
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  try {
    await once(socket, 'open');
    const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
    try {
      db.prepare('INSERT INTO revoked_config VALUES (?)').run(createHash('sha256').update(core.apiKey).digest('hex'));
    } finally { db.close(); }
    const received = Promise.race([once(socket, 'message').then(() => 'message'), once(socket, 'close').then(() => 'close')]);
    assert.equal((await gateway.register({ description: { type: 'quadcopter', commands: [], settings: [], reports: [] }, availableCommands: [] })).status, 201);
    assert.equal(await received, 'close');
  } finally { socket.terminate(); }
});

test('authentication lock contention returns an error and Core recovers', async t => {
  const core = await startTestCore(t);
  const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
  try {
    db.exec('BEGIN EXCLUSIVE');
    assert.equal((await core.commandInterface.send('/picture')).status, 500);
  } finally { db.close(); }
  assert.equal((await core.commandInterface.send('/picture')).status, 200);
});

test('heartbeat disconnects a silent revoked subscriber before sending a ping', { timeout: 5000 }, async t => {
  const watcher = t.mock.method(fs, 'watch', () => { throw new Error('watch unavailable'); });
  syncBuiltinESMExports();
  const core = await startTestCore(t, undefined, [], 200).finally(() => {
    watcher.mock.restore();
    syncBuiltinESMExports();
  });
  const socket = new WebSocket(new URL('/events', core.url), { autoPong: false, ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  try {
    await once(socket, 'ping');
    const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
    try {
      db.prepare('INSERT INTO revoked_config VALUES (?)').run(createHash('sha256').update(core.apiKey).digest('hex'));
    } finally { db.close(); }
    assert.equal(await Promise.race([once(socket, 'ping').then(() => 'ping'), once(socket, 'close').then(() => 'close')]), 'close');
  } finally { socket.terminate(); }
});

test('SQLite revocation closes a socket and download before the next heartbeat', async t => {
  const core = await startTestCore(t, undefined, [], 60000);
  const uploaded = await core.commandInterface.send('/objects?name=large', 'x'.repeat(12 * 1024 * 1024));
  assert.ok(uploaded.body && typeof uploaded.body === 'object' && 'objectId' in uploaded.body);
  const download = get(new URL('/objects/' + uploaded.body.objectId + '/file', core.url), { ca: core.cert,
    headers: { authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion } });
  try {
    const response = await new Promise<IncomingMessage>(resolve => download.once('response', resolve));
    const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
      authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
    } });
    t.after(() => socket.terminate());
    await once(socket, 'open');
    const disconnected = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
    try {
      db.prepare('INSERT INTO revoked_config VALUES (?)').run(createHash('sha256').update(core.apiKey).digest('hex'));
    } finally { db.close(); }
    await disconnected;
    const closed = new Promise<void>(resolve => response.once('close', resolve));
    response.resume();
    await closed;
    assert.equal(response.complete, false);
  } finally { download.destroy(); }
});

test('a subscriber survives an exclusive key-store lock across a heartbeat', async t => {
  const core = await startTestCore(t, undefined, [], 200);
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
  try {
    await once(socket, 'open');
    db.exec('BEGIN EXCLUSIVE');
    await new Promise(resolve => setTimeout(resolve, 250));
    db.exec('ROLLBACK');
    await once(socket, 'ping', { signal: AbortSignal.timeout(2000) });
  } finally { db.close(); socket.terminate(); }
});

test('a contact timeout during key-store contention can be replayed without a gap', async t => {
  // The lock must be taken before the gateway times out; a wide timeout keeps slow runners from racing it.
  const core = await startTestCore(t, undefined, [], 2500);
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  const received: { cursor: string }[] = [];
  socket.on('message', data => {
    const event = parseJson(String(data));
    if (isRecord(event) && typeof event.cursor === 'string') received.push({ ...event, cursor: event.cursor });
  });
  const db = new DatabaseSync(core.dataDir + '/api-keys.sqlite');
  try {
    await once(socket, 'open');
    const gateway = await core.registerGateway('command-key');
    assert.equal((await gateway.register({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] })).status, 201);
    const caughtUp = once(socket, 'pong');
    socket.ping();
    await caughtUp;
    const last = received.at(-1);
    assert.ok(last);
    db.exec('BEGIN EXCLUSIVE');
    await once(socket, 'close', { signal: AbortSignal.timeout(10000) });
    db.exec('ROLLBACK');
    const replay = await eventLogEntries(core.url, core.cert, core.apiKey, event => event.type === 'gatewayContact', last.cursor);
    assert.deepEqual(replay.map(event => [event.type, event.inContact]), [['gatewayContact', false]]);
    assert.deepEqual([...received, ...replay], await core.events(event => event.cursor === replay.at(-1)?.cursor));
  } finally { db.close(); socket.terminate(); }
});
