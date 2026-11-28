import test from 'node:test';
import assert from 'node:assert/strict';
import { isRecord, startTestCore } from '../testing/harness.ts';

test('the owning gateway can recover outstanding requests in one read', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const other = await core.registerGateway();
  const description = { type: 'rover', commands: ['land'], settings: ['pause'], reports: ['setting'] };
  const { body } = await gateway.register({ description });
  assert.ok(isRecord(body) && typeof body.assetId === 'string');
  const { assetId } = body;
  const path = '/assets/' + assetId;
  const command = { name: 'land' };
  const task = await core.commandInterface.send('/tasks', { assetId, command });
  assert.ok(isRecord(task.body) && typeof task.body.taskId === 'string');
  const { taskId } = task.body;
  for (const value of [true, false]) {
    assert.equal((await core.commandInterface.send(path + '/settings', { name: 'pause', value })).status, 202);
  }
  assert.deepEqual(await gateway.send(path + '/state'), { status: 200, body: {
    wantedOrder: [taskId], tasks: [{ task: { assetId, taskId, command, state: 'pending' }, requests: {} }],
    settings: [{ name: 'pause', value: false }]
  } });
  assert.equal((await other.send(path + '/state')).status, 403);
});

test('a gateway receives only its own picture and requested setting changes', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const other = await core.registerGateway();
  const description = { type: 'rover', reports: ['setting'], settings: ['pause'], commands: [] };
  const own = (await gateway.register({ description })).body;
  const foreign = (await other.register({ description })).body;
  assert.ok(isRecord(own) && typeof own.assetId === 'string');
  assert.ok(isRecord(foreign) && typeof foreign.assetId === 'string');
  const stream = await core.liveEvents(t, undefined, { ...gateway, stream: 'picture' });
  const assetPath = '/assets/' + own.assetId;
  const asset = (await gateway.send(assetPath)).body;
  assert.ok(isRecord(asset));
  assert.deepEqual(await stream.next(), {
    gateways: [], assets: [asset], tasks: [], taskQueues: [(await gateway.send('/task-queues/' + own.assetId)).body],
    observations: [], geoFeatures: [], objects: []
  });
  const setting = { name: 'pause', value: true };
  for (const record of [foreign, own]) {
    assert.equal((await core.commandInterface.send('/assets/' + record.assetId + '/settings', setting)).status, 202);
  }
  assert.deepEqual(await stream.next(), { changed: { assets: [{ ...asset, requestedSettings: [{ ...setting, awaitingAsset: true }] }] }, removed: {} });
  await gateway.send(assetPath + '/reports/setting', setting);
  assert.deepEqual(await stream.next(), { changed: { assets: [{ ...asset, reports: { settings: { pause: true } },
    requestedSettings: [{ ...setting, awaitingAsset: false }] }] }, removed: {} });
});

test('a gateway can subscribe only to its own full Asset states', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const other = await core.registerGateway();
  const description = { type: 'rover', reports: ['setting'], settings: ['pause'], commands: [] };
  const own = (await gateway.register({ description })).body;
  const foreign = (await other.register({ description })).body;
  assert.ok(isRecord(own) && typeof own.assetId === 'string');
  assert.ok(isRecord(foreign) && typeof foreign.assetId === 'string');
  const stream = await core.liveEvents(t, undefined, gateway);
  stream.socket.send(foreign.assetId);
  stream.socket.send(own.assetId);
  assert.deepEqual(await stream.next(), { type: 'assetState', assetId: foreign.assetId, state: null });
  const empty = { wantedOrder: [], tasks: [], settings: [] };
  assert.deepEqual(await stream.next(), { type: 'assetState', assetId: own.assetId, state: empty });
  const setting = { name: 'pause', value: true };
  for (const asset of [foreign, own]) {
    assert.equal((await core.commandInterface.send('/assets/' + asset.assetId + '/settings', setting)).status, 202);
  }
  let event = await stream.next();
  while (event.type !== 'assetState') event = await stream.next();
  assert.deepEqual(event, { type: 'assetState', assetId: own.assetId, state: { ...empty, settings: [setting] } });
});
