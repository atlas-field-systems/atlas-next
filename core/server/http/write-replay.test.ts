import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request } from 'node:https';
import { text } from 'node:stream/consumers';
import test from 'node:test';
import { protocolVersion } from '@atlas/protocol';
import { parseJson, setupAdmin, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('gateway receipts survive failures and registrations until the next queued write', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const peer = await core.registerGateway();
  const upload = () => gateway.call('/objects?name=image', 'POST', 'image', undefined, 'one');
  const registration = { description: { type: 'rover', commands: [], reports: [], settings: [] }, availableCommands: [] };
  const register = (key: string, body: unknown = registration) =>
    gateway.call('/registrations', 'POST', body, undefined, key);
  const [original, duplicate] = await Promise.all([upload(), upload()]);
  assert.equal(original.status, 201);
  assert.deepEqual(duplicate, original);
  const mixed = core.client(gateway.key, { gatewayId: gateway.gatewayId, pluginId: 'unknown-plugin' });
  for (const key of ['one', 'new']) {
    assert.equal((await mixed.call('/objects?name=image', 'POST', 'image', undefined, key)).status, 400);
  }
  const first = await register('first');
  const second = await register('second');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notDeepEqual(first, second);
  assert.equal((await register('known', first.body)).status, 200);
  assert.deepEqual(await gateway.call('/assets/missing/reports/contact', 'POST', {}, undefined, 'bad'),
    { status: 404, body: { error: 'Unknown Asset' } });
  const other = await peer.call('/objects?name=image', 'POST', 'image', undefined, 'one');
  assert.equal(other.status, 201);
  assert.notDeepEqual(other, original);
  assert.deepEqual(await upload(), original);
  assert.ok(first.body && typeof first.body === 'object' && 'assetId' in first.body);
  const report = '/assets/' + first.body.assetId + '/reports/contact';
  assert.equal((await gateway.call(report, 'POST', {}, undefined, 'contact')).status, 400);
  assert.deepEqual(await upload(), original);
  assert.equal((await gateway.call(report, 'POST', { inContact: true }, undefined, 'contact')).status, 201);
  const repeated = await upload();
  assert.equal(repeated.status, 201);
  assert.notDeepEqual(repeated, original);
  assert.deepEqual(await register('first'), first);
  assert.deepEqual(await register('second'), second);

  assert.equal((await gateway.send(report, { inContact: false })).status, 201);
  const afterKeyless = await upload();
  assert.equal(afterKeyless.status, 201);
  assert.notDeepEqual(afterKeyless, repeated);

  assert.ok(isRecord(original.body) && isRecord(other.body) && isRecord(repeated.body) && isRecord(afterKeyless.body));
  const markerId = afterKeyless.body.objectId;
  const events = await core.events(event => event.type === 'object' && event.objectId === markerId);
  const attribution = [
    { objectId: original.body.objectId, addedBy: gateway.gatewayId },
    { objectId: other.body.objectId, addedBy: peer.gatewayId },
    { objectId: repeated.body.objectId, addedBy: gateway.gatewayId },
    { objectId: markerId, addedBy: gateway.gatewayId }
  ];
  assert.deepEqual(events.filter(event => event.type === 'object').map(({ objectId, addedBy }) => ({ objectId, addedBy })),
    attribution);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: attribution });
});

test('the Command Interface and Plugins can upload distinct Objects with the same key', async t => {
  const core = await startTestCore(t);
  const plugin = await core.client().send('/plugins/registrations', { actions: [] });
  assert.equal(plugin.status, 201);
  assert.ok(isRecord(plugin.body) && typeof plugin.body.pluginId === 'string');

  for (const caller of [core.commandInterface, core.client(core.apiKey, { pluginId: plugin.body.pluginId })]) {
    const upload = () => caller.call('/objects?name=image', 'POST', 'image', undefined, 'same');
    const first = await upload();
    const second = await upload();
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.notDeepEqual(first.body, second.body);
  }
});

test('an admitted duplicate is refused if its key is revoked before the original write replies', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  setupAdmin(core.dataDir, 'root', 'password');
  const login = await core.commandInterface.send('/login', { username: 'root', password: 'password' });
  assert.ok(isRecord(login.body) && typeof login.body.session === 'string');
  const admin = core.client('command-key', { session: login.body.session });
  const created = await admin.send('/admin/api-keys', { name: 'gateway retry' });
  assert.equal(created.status, 201);
  assert.ok(isRecord(created.body) && typeof created.body.key === 'string' && typeof created.body.id === 'string');
  const gateway = await core.registerGateway();
  const registration = { description: { type: 'rover', commands: [], reports: [], settings: [] }, availableCommands: [] };
  const payload = JSON.stringify(registration);

  async function startRegistration(key: string) {
    const req = request(new URL('/registrations', core.url), { method: 'POST', ca: core.cert, headers: {
      authorization: 'Bearer ' + key, 'atlas-gateway-id': gateway.gatewayId, 'idempotency-key': 'registration',
      'atlas-protocol-version': protocolVersion, 'atlas-asset-protocol-version': protocolVersion,
      expect: '100-continue', 'content-length': Buffer.byteLength(payload)
    } });
    t.after(() => req.destroy());
    const continued = once(req, 'continue');
    const result = new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
      req.once('error', reject).once('response', response => {
        text(response).then(body => resolve({ status: response.statusCode, body: parseJson(body) })).catch(reject);
      });
    });
    req.flushHeaders();
    await continued;
    return { req, result };
  }

  const original = await startRegistration(core.apiKey);
  const duplicate = await startRegistration(created.body.key);
  duplicate.req.end(payload);
  assert.equal((await admin.call('/admin/api-keys/' + created.body.id, 'DELETE')).status, 200);
  original.req.end(payload);

  const [accepted, refused] = await Promise.all([original.result, duplicate.result]);
  assert.equal(accepted.status, 201);
  assert.deepEqual(refused, { status: 401, body: { error: 'API key revoked' } });
  assert.deepEqual(await gateway.call('/registrations', 'POST', registration, undefined, 'registration'), accepted);
  const marker = await gateway.register(registration);
  assert.ok(isRecord(accepted.body) && isRecord(marker.body));
  const markerId = marker.body.assetId;
  const events = await core.events(event => event.type === 'registration' && event.assetId === markerId);
  assert.deepEqual(events.filter(event => event.type === 'registration').map(event => event.assetId),
    [accepted.body.assetId, markerId]);
});
