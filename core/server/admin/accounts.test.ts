import { protocolVersion } from '@atlas/protocol';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { request } from 'node:https';
import { test } from 'node:test';
import { isRecord, parseJson, startTestCore } from '../testing/harness.ts';

test('local setup creates one Admin who can log in through a Command Interface', async t => {
  let core = await startTestCore(t);
  const setup = () => spawnSync(process.execPath, [new URL('./setup-admin.ts', import.meta.url).pathname,
    core.dataDir, 'root'], { input: 'first password\n' }).status;
  assert.equal(setup(), 0);
  assert.notEqual(setup(), 0);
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
  for (const action of ['role', 'remove']) {
    assert.equal((await call('/accounts/' + action, { username: 'root', role: 'Operator' }, admin)).status, 409);
  }
  const operator = { username: 'crew', password: 'initial', role: 'Operator' };
  assert.equal((await call('/accounts/create', operator, admin)).status, 201);
  const crew = (await login('crew', 'initial')).body.session;
  assert.ok(crew);
  for (const action of ['create', 'remove', 'role']) {
    assert.equal((await call('/accounts/' + action, operator, crew)).status, 403);
  }
  assert.equal((await call('/accounts/password', { username: 'root', password: 'oops' }, crew)).status, 403);
  const rotations = await Promise.all([1, 2].map(() => call('/accounts/password', { password: 'changed' }, crew)));
  assert.deepEqual(rotations.map(result => result.status).sort(), [200, 401]);
  assert.equal((await login('crew', 'initial')).status, 401);
  assert.equal((await call('/accounts/role', { username: 'crew', role: 'Admin' }, admin)).status, 200);
  await core.close();
  core = await startTestCore(t, core.dataDir);
  const promoted = (await login('crew', 'changed')).body.session;
  assert.ok(promoted);
  assert.equal((await call('/accounts/remove', { username: 'root' }, promoted)).status, 200);
  assert.equal((await login('root', 'first password')).status, 401);
});
