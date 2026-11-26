import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { startTestCore } from './harness.ts';

test('Admin manages program access across runs and disconnects a revoked key', async t => {
  let core = await startTestCore(t);
  execFileSync(process.execPath, ['core/setup-admin.ts', core.dataDir, 'root'], { input: 'password\n' });
  async function login(username: string) {
    const { body } = await core.commandInterface.send('/login', { username, password: 'password' });
    assert.ok(body && typeof body === 'object' && 'session' in body && typeof body.session === 'string');
    return core.gateway('command-key', protocolVersion, body.session);
  }
  let admin = await login('root');
  const created = await admin.send('/api-keys', { name: 'field gateway' });
  assert.equal(created.status, 201);
  const key = created.body;
  assert.ok(key && typeof key === 'object' && 'key' in key && typeof key.key === 'string' && 'id' in key);
  assert.equal((await core.gateway(key.key).send('/picture')).status, 200);
  await core.close();
  core = await startTestCore(t, core.dataDir);
  admin = await login('root');
  const list = await admin.send('/api-keys');
  assert.equal(list.status, 200);
  assert.ok(Array.isArray(list.body) && list.body.some(row => row.id === key.id && row.name === 'field gateway'));
  assert.ok(!JSON.stringify(list.body).includes(key.key));
  await admin.send('/accounts/create', { username: 'crew', password: 'password', role: 'Operator' });
  const crew = await login('crew');
  const path = '/api-keys/' + key.id;
  assert.equal((await crew.send('/api-keys')).status, 403);
  assert.equal((await crew.send('/api-keys', { name: 'extra' })).status, 403);
  assert.equal((await crew.call(path, 'DELETE')).status, 403);
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + key.key, 'atlas-protocol-version': protocolVersion
  } });
  try {
    await once(socket, 'open');
    const closed = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    assert.equal((await admin.call(path, 'DELETE')).status, 200);
    await closed;
    assert.equal((await core.gateway(key.key).send('/picture')).status, 401);
  } finally { socket.terminate(); }
});
