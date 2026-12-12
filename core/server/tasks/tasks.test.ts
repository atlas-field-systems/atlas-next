import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore, taskState } from '../testing/harness.ts';

test('Core accepts a supported Command only while the Asset reports it available', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', commands: ['land'], reports: [], settings: [] };
  const registration = await gateway.register({ description, availableCommands: [] });
  assert.equal(registration.status, 201);
  assert.ok(registration.body && typeof registration.body === 'object' && 'assetId' in registration.body);
  const { assetId } = registration.body;
  const command = { name: 'land' };
  const send = () => core.commandInterface.send('/tasks', { assetId, command });
  assert.deepEqual(await send(), { status: 400, body: { error: 'Command is currently unavailable for this Asset' } });
  assert.deepEqual((await core.commandInterface.send('/tasks')).body, []);
  assert.equal((await core.commandInterface.send('/tasks', { assetId: 'unknown', command })).status, 404);
  assert.equal((await gateway.send('/assets/' + assetId + '/reports/commandAvailability', { availableCommands: ['land'] })).status, 201);
  assert.equal((await send()).status, 201);
});

test('Operator sends a supported Task and the gateway reports its progress', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const registered = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
  const registration = registered.body;
  assert.ok(registration && typeof registration === 'object' && 'assetId' in registration);
  const assetId = registration.assetId;
  assert.equal((await operator.send('/tasks', { assetId, command: { name: 'takeoff' } })).status, 400);
  const command = { name: 'land' };
  const created = await operator.send('/tasks', { assetId, command });
  assert.equal(created.status, 201);
  const task = created.body;
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  const route = '/tasks/' + task.taskId + '/reports';
  assert.deepEqual((await gateway.send('/assets/' + assetId + '/tasks')).body,
    [{ task: { taskId: task.taskId, assetId, command, state: 'pending' }, requests: {} }]);
  const queueReport = '/assets/' + assetId + '/queue/reports';
  for (const path of [route, queueReport, '/assets/' + assetId + '/reports/contact']) {
    assert.deepEqual(await operator.send(path, {}), { status: 403, body: { error: 'Atlas-Gateway-Id required' } });
  }
  assert.deepEqual(await gateway.send('/tasks/missing/reports', {}), { status: 404, body: { error: 'Unknown Task' } });
  assert.deepEqual(await gateway.send('/assets/missing/queue/reports', {}), { status: 404, body: { error: 'Unknown Asset' } });
  assert.equal((await gateway.send(route, { state: 'running', extra: true })).status, 400);
  assert.equal((await gateway.send(route, { state: 'queued' })).status, 400);
  assert.equal((await gateway.send(queueReport, { queue: [task.taskId] })).status, 200);
  for (const state of ['running', 'done']) {
    assert.equal((await gateway.send(route, { state })).status, 200);
  }
  const row = { task: { taskId: task.taskId, assetId, command, state: 'done' }, requests: {} };
  const queue = { assetId, queue: [], wanted: [], awaitingAsset: false, stale: false };
  assert.deepEqual((await operator.send('/tasks')).body, [task.taskId]);
  assert.deepEqual((await operator.send('/tasks/' + task.taskId)).body, row);
  assert.deepEqual((await operator.send('/task-queues')).body, [assetId]);
  assert.deepEqual((await operator.send('/task-queues/' + assetId)).body, queue);
  assert.partialDeepStrictEqual((await operator.send('/picture')).body, { tasks: [row], taskQueues: [queue] });
  assert.deepEqual(await operator.send('/tasks/unknown'), { status: 404, body: { error: 'Not Found' } });
  assert.equal((await operator.send('/task-queues/unknown')).status, 404);
  const events = await core.events(event => event.type === 'task' && event.state === 'done');
  assert.deepEqual(events.filter(event => event.type === 'task').map(event => event.state), ['pending', 'queued', 'running', 'done']);
});

test('Asset refusal ends a pending Task and preserves its original reason', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset && typeof asset.assetId === 'string');
  const { assetId } = asset;
  const command = { name: 'land' };
  const { body: task } = await operator.send('/tasks', { assetId, command });
  assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
  const { taskId } = task;
  const path = '/tasks/' + taskId;
  const route = path + '/reports';
  const report = (reason: string, key: string) => gateway.call(route, 'POST', { state: 'failed', reason }, undefined, key);
  const reason = 'Landing area obstructed';
  const failed = { taskId, assetId, command, state: 'failed', reason };
  assert.equal((await gateway.send(route, { state: 'failed' })).status, 400);
  assert.deepEqual(await report(reason, 'refusal'), { status: 200, body: failed });
  assert.deepEqual(await report(reason, 'refusal'), { status: 200, body: failed });
  assert.deepEqual(await report(reason, 'same-refusal'), { status: 200, body: failed });
  assert.equal((await report('Obstacle was a vehicle', 'different-refusal')).status, 409);
  assert.equal((await gateway.send(route, { state: 'running' })).status, 409);
  assert.deepEqual(await operator.send(path), { status: 200, body: { task: failed, requests: {} } });
  assert.equal((await gateway.send('/assets/' + assetId + '/reports/contact', { inContact: true })).status, 201);
  const events = await core.events(event => event.assetId === assetId && event.kind === 'contact');
  assert.deepEqual(events.filter(event => event.taskId === taskId).map(({ cursor, ...event }) => event), [
    { type: 'task', taskId, assetId, command, state: 'pending' },
    { type: 'task', ...failed }
  ]);
});

test('Asset progress may skip states and cannot go backward', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const { assetId } = asset;
  for (const first of ['queued', 'running']) {
    const { body: task } = await core.commandInterface.send('/tasks', { assetId, command: { name: 'land' } });
    assert.ok(task && typeof task === 'object' && 'taskId' in task);
    const route = '/tasks/' + task.taskId + '/reports';
    const queuePath = '/assets/' + assetId + '/queue/reports';
    if (first === 'queued') assert.equal((await gateway.send(queuePath, { queue: [task.taskId] })).status, 200);
    else assert.equal((await gateway.send(route, { state: first })).status, 200);
    assert.equal((await gateway.send(route, { state: 'done' })).status, 200);
    assert.equal((await gateway.send(queuePath, { queue: [task.taskId] })).status, 200);
    assert.equal((await gateway.send(route, { state: 'running' })).status, 409);
    assert.equal(taskState((await gateway.send('/assets/' + assetId + '/tasks')).body, task.taskId), 'done');
  }
});

test('retrying one Task submission returns its receipt without reissuing work', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body: asset } = await gateway.register({
    description: { type: 'rover', commands: ['move-to'], reports: [], settings: [] }, availableCommands: ['move-to']
  });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const { assetId } = asset;
  const send = (key: string, latitude = 30) => core.commandInterface.call('/tasks', 'POST',
    { assetId, command: { name: 'move-to', latitude, longitude: 2 } }, undefined, key);
  const [first, copy] = await Promise.all([send('first'), send('first')]);
  assert.equal(first.status, 201);
  assert.deepEqual(copy, first);
  assert.ok(first.body && typeof first.body === 'object' && 'taskId' in first.body);
  const { taskId } = first.body;
  assert.equal((await gateway.send('/tasks/' + taskId + '/reports', { state: 'done' })).status, 200);
  assert.deepEqual(await send('first'), first);
  assert.equal((await send('first', 45)).status, 409);
  assert.deepEqual((await core.commandInterface.send('/tasks')).body, [taskId]);
  const again = await send('second');
  assert.equal(again.status, 201);
  assert.notDeepEqual(again.body, first.body);
});
