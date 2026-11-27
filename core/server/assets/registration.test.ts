import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';

test('gateway receives the ID of its durably registered Asset', async t => {
  const core = await startTestCore(t);
  const description = { reports: ['battery'], commands: [], settings: [] };
  const response = await core.gateway().register({ description });
  assert.equal(response.status, 201);
  const event = (await core.events(() => true))[0];
  assert.equal(typeof event.assetId, 'string');
  assert.deepEqual(response.body, { assetId: event.assetId });
  assert.deepEqual(event.description, description);
});

test('Core refuses missing and incorrect gateway keys', async t => {
  const core = await startTestCore(t);
  for (const key of [null, 'wrong']) {
    assert.equal((await core.gateway(key).register({})).status, 401);
  }
});

test('gateway registers before its first Asset', async t => {
  const core = await startTestCore(t);
  const response = await core.gateway().send('/gateways/registrations', {});
  assert.equal(response.status, 201);
  assert.ok(response.body && typeof response.body === 'object' && 'gatewayId' in response.body);
  assert.equal(typeof response.body.gatewayId, 'string');
  assert.deepEqual((await core.commandInterface.send('/picture')).body,
    { gateways: [{ ...response.body, inContact: true }], assets: [], tasks: [], taskQueues: [], observations: [], geoFeatures: [], objects: [] });
});

test('registration refuses undefined Commands, settings and report kinds', async t => {
  const core = await startTestCore(t);
  for (const field of ['commands', 'settings', 'reports']) {
    const description = { commands: [], settings: [], reports: [], [field]: ['unknown'] };
    assert.equal((await core.gateway().register({ description })).status, 400);
  }
});
