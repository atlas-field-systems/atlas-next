import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from '../testing/harness.ts';

test('gateway receipts survive failures and registrations until the next queued write', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const peer = await core.registerGateway();
  const upload = () => gateway.call('/objects?name=image', 'POST', 'image', undefined, 'one');
  const registration = { description: { type: 'rover', commands: [], reports: [], settings: [] } };
  const register = (key: string, body: unknown = registration) =>
    gateway.call('/registrations', 'POST', body, undefined, key);
  const [original, duplicate] = await Promise.all([upload(), upload()]);
  assert.equal(original.status, 201);
  assert.deepEqual(duplicate, original);
  const first = await register('first');
  const second = await register('second');
  assert.equal(first.status, 201);
  assert.equal(second.status, 201);
  assert.notDeepEqual(first, second);
  assert.equal((await register('known', first.body)).status, 200);
  assert.equal((await gateway.call('/assets/missing/reports/contact', 'POST', {}, undefined, 'bad')).status, 404);
  const other = await peer.call('/objects?name=image', 'POST', 'image', undefined, 'one');
  assert.equal(other.status, 201);
  assert.notDeepEqual(other, original);
  assert.deepEqual(await upload(), original);
  assert.ok(first.body && typeof first.body === 'object' && 'assetId' in first.body);
  const contact = await gateway.call('/assets/' + first.body.assetId + '/reports/contact', 'POST',
    { inContact: true }, undefined, 'contact');
  assert.equal(contact.status, 201);
  const repeated = await upload();
  assert.equal(repeated.status, 201);
  assert.notDeepEqual(repeated, original);
  assert.deepEqual(await register('first'), first);
  assert.deepEqual(await register('second'), second);
});
