import { protocolVersion } from '@atlas/protocol';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('local setup creates one Admin who can log in through a Command Interface', async t => {
  let core = await startTestCore(t);
  setupAdmin(core.dataDir, 'root', 'first password');
  assert.throws(() => setupAdmin(core.dataDir, 'root', 'first password'), /Accounts already configured/);
  const call = (path: string, body: unknown, session = '') => new Promise<{status?: number; body: {session?: string}}>((resolve, reject) => {
    const req = request(new URL(path, core.url), { method: 'POST', ca: core.cert,
      headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + core.apiKey, 'x-atlas-session': session } }, res => {
      let data = '';
      res.setEncoding('utf8').on('data', chunk => { data += chunk; });
      res.on('end', () => {
        const parsed = parseJson(data);
        resolve({ status: res.statusCode, body: isRecord(parsed) && typeof parsed.session === 'string' ? { session: parsed.session } : {} });
      });
    });
    req.on('error', reject).end(JSON.stringify(body));
  });
  const login = (username: string, password: string) => call('/login', { username, password });
  const admin = (await login('root', 'first password')).body.session;
  assert.ok(admin);
  for (const action of ['create', 'remove', 'role']) {
    assert.equal((await call('/accounts/' + action, { username: 'root', role: 'Operator' }, admin)).status, 404);
  }
  for (const action of ['role', 'remove']) {
    assert.equal((await call('/admin/accounts/' + action, { username: 'root', role: 'Operator' }, admin)).status, 409);
  }
  const operator = { username: 'crew', password: 'initial', role: 'Operator' };
  assert.equal((await call('/admin/accounts/create', operator, admin)).status, 201);
  const crew = (await login('crew', 'initial')).body.session;
  assert.ok(crew);
  for (const action of ['create', 'remove', 'role']) {
    assert.equal((await call('/admin/accounts/' + action, operator, crew)).status, 403);
  }
  assert.equal((await call('/accounts/password', { username: 'root', password: 'oops' }, crew)).status, 403);
  const rotations = await Promise.all([1, 2].map(() => call('/accounts/password', { password: 'changed' }, crew)));
  assert.deepEqual(rotations.map(result => result.status).sort(), [200, 401]);
  assert.equal((await login('crew', 'initial')).status, 401);
  assert.equal((await call('/admin/accounts/role', { username: 'crew', role: 'Admin' }, admin)).status, 200);
  await core.close();
  core = await startTestCore(t, core.dataDir);
  const promoted = (await login('crew', 'changed')).body.session;
  assert.ok(promoted);
  assert.equal((await call('/admin/accounts/remove', { username: 'root' }, promoted)).status, 200);
  assert.equal((await login('root', 'first password')).status, 401);
});

test('a browser can revoke only its presented session', async t => {
  const core = await startTestCore(t);
  setupAdmin(core.dataDir, 'root', 'password');
  const login = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
  assert.ok(isRecord(login.body) && typeof login.body.session === 'string');
  const session = login.body.session;
  assert.equal((await core.client(core.apiKey, { session }).call('/logout', 'POST', {})).status, 200);
  assert.equal((await core.client(core.apiKey, { session }).call('/events/tickets', 'POST')).status, 401);
});

test('local setup can create the first Admin when an open run saved an Operator', async t => {
  const initial = await startTestCore(t);
  await initial.close();
  const settings = join(initial.dataDir, 'settings.json');
  await writeFile(settings, JSON.stringify({ open: true }));
  const open = await startTestCore(t, initial.dataDir);
  const operator = { username: 'crew', password: 'example', role: 'Operator' };
  assert.equal((await open.client(null).send('/admin/accounts/create', operator)).status, 201);
  await open.close();
  await writeFile(settings, JSON.stringify({ open: false }));
  const closed = await startTestCore(t, initial.dataDir);
  setupAdmin(closed.dataDir, 'root', 'first password');
  assert.throws(() => setupAdmin(closed.dataDir, 'second', 'another password'), /Accounts already configured/);

  for (const [username, password, role] of [['root', 'first password', 'Admin'], ['crew', 'example', 'Operator']]) {
    const { status, body } = await closed.commandInterface.send('/login', { username, password });
    assert.equal(status, 200);
    assert.partialDeepStrictEqual(body, { role });
  }
});
