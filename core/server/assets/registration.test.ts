import test from 'node:test';
import assert from 'node:assert/strict';
import { validate } from '@atlas/protocol';
import { startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('Core registers a rover with takeoff and publishes its full description', async t => {
  const core = await startTestCore(t);
  const description = { type: 'rover', reports: ['battery', 'setting'], commands: ['takeoff'], settings: ['pause'] };
  const gateway = await core.registerGateway();
  const response = await gateway.register({ description, availableCommands: ['takeoff'] });
  assert.equal(response.status, 201);
  const event = (await core.events(event => event.type === 'registration')).at(-1);
  assert.ok(event);
  assert.equal(event.gatewayId, gateway.gatewayId);
  assert.equal(typeof event.assetId, 'string');
  assert.deepEqual(response.body, { assetId: event.assetId });
  assert.deepEqual(event.description, description);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, {
    assets: [{ assetId: event.assetId, description }],
  });
});

test('Core refuses missing and incorrect gateway keys', async t => {
  const core = await startTestCore(t);
  for (const key of [null, 'wrong']) {
    assert.equal((await core.client(key).register({})).status, 401);
  }
});

test('registration requires availability and rejects Commands outside the Asset description', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', commands: ['takeoff'], reports: [], settings: [] };
  assert.equal((await gateway.register({ description })).status, 400);
  assert.deepEqual(await gateway.register({ description, availableCommands: ['land'] }), {
    status: 400,
    body: { error: 'Bad Request', reasons: ['Available Command land is not in the Asset description'] },
  });
  assert.deepEqual((await core.commandInterface.send('/assets')).body, []);
});

test('gateway registers before its first Asset', async t => {
  const core = await startTestCore(t);
  assert.deepEqual(await core.client().register({ description: { type: 'quadcopter', commands: [], reports: [], settings: [] }, availableCommands: [] }),
    { status: 403, body: { error: 'Atlas-Gateway-Id required' } });
  const response = await core.client().send('/gateways/registrations', {});
  assert.equal(response.status, 201);
  assert.ok(response.body && typeof response.body === 'object' && 'gatewayId' in response.body);
  assert.equal(typeof response.body.gatewayId, 'string');
  assert.deepEqual((await core.commandInterface.send('/picture')).body,
    { gateways: [{ ...response.body, inContact: true }], assets: [], tasks: [], taskQueues: [], observations: [], geoFeatures: [], objects: [] });
});

test('an unknown gateway ID is rejected over HTTPS and WebSocket', async t => {
  const core = await startTestCore(t);
  for (const gatewayId of ['unknown', '']) {
    const caller = core.client(core.apiKey, { gatewayId });
    const expected = { status: 404, body: { error: 'Unknown gateway' } };
    assert.deepEqual(await caller.call('/gateways/registrations', 'POST'), expected);
    assert.deepEqual(await caller.send('/picture'), expected);
    await assert.rejects(core.liveEvents(t, undefined, { gatewayId }), /404/);
  }
  assert.deepEqual((await core.commandInterface.send('/gateways')).body, []);
});

test('gateways sharing a key own distinct Assets', async t => {
  const core = await startTestCore(t);
  const first = await core.registerGateway();
  const second = await core.registerGateway();
  assert.notEqual(first.gatewayId, second.gatewayId);
  const description = { type: 'quadcopter', commands: ['land'], reports: [], settings: [] };
  const { body: firstAsset } = await first.register({ description, availableCommands: ['land'] });
  const { body: secondAsset } = await second.register({ description, availableCommands: ['land'] });
  assert.ok(isRecord(firstAsset) && typeof firstAsset.assetId === 'string');
  assert.ok(isRecord(secondAsset) && typeof secondAsset.assetId === 'string');
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, {
    gateways: [{ gatewayId: first.gatewayId }, { gatewayId: second.gatewayId }],
    assets: [
      { assetId: firstAsset.assetId, gatewayId: first.gatewayId },
      { assetId: secondAsset.assetId, gatewayId: second.gatewayId }
    ]
  });
  const forbidden = { status: 403, body: { error: 'Asset belongs to another gateway' } };
  assert.deepEqual(await second.register(firstAsset), forbidden);
  assert.deepEqual(await second.register({ assetId: 'missing' }), { status: 404, body: { error: 'Unknown Asset' } });
  const assetPath = '/assets/' + firstAsset.assetId;
  assert.deepEqual(await second.send(assetPath + '/reports/contact', { inContact: true }), forbidden);
  const { body: task } = await core.commandInterface.send('/tasks', { assetId: firstAsset.assetId, command: { name: 'land' } });
  assert.ok(isRecord(task) && typeof task.taskId === 'string');
  const queue = { queue: [task.taskId] };
  const taskPath = '/tasks/' + task.taskId + '/reports';
  assert.deepEqual(await second.send(assetPath + '/queue/reports', queue), forbidden);
  assert.equal((await first.send(assetPath + '/queue/reports', queue)).status, 200);
  assert.deepEqual(await second.send(taskPath, { state: 'running' }), forbidden);
  for (const route of [assetPath + '/reports/contact', assetPath + '/queue/reports', taskPath]) {
    assert.deepEqual(await second.send(route, {}), forbidden);
  }
  assert.equal((await first.send(taskPath, { state: 'running' })).status, 200);
});

test('registration refuses undefined Commands, settings and report kinds', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  for (const field of ['commands', 'settings', 'reports']) {
    const description = { type: 'quadcopter', commands: [], settings: [], reports: [], [field]: ['unknown'] };
    assert.equal((await gateway.register({ description, availableCommands: [] })).status, 400);
  }
});

test('registration returns the validator reasons for missing and unknown Asset types', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { reports: [], commands: [], settings: [] };
  for (const invalid of [description, { ...description, type: 'submarine' }]) {
    const registration = { description: invalid, availableCommands: [] };
    const reasons = validate('registration', registration);
    assert.ok(reasons.length);
    assert.deepEqual(await gateway.register(registration), { status: 400, body: { error: 'Bad Request', reasons } });
  }
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { assets: [] });
});
