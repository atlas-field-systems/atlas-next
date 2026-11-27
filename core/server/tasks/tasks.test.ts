import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore, taskState } from '../testing/harness.ts';

test('Operator sends a supported Task and the gateway reports its progress', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const registered = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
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
  assert.equal((await operator.send(route, { state: 'running' })).status, 403);
  assert.equal((await gateway.send(route, { state: 'running', extra: true })).status, 400);
  assert.equal((await gateway.send(route, { state: 'queued' })).status, 400);
  assert.equal((await gateway.send('/assets/' + assetId + '/queue/reports', { queue: [task.taskId] })).status, 200);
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
  assert.equal((await operator.send('/tasks/unknown')).status, 404);
  assert.equal((await operator.send('/task-queues/unknown')).status, 404);
  const events = await core.events(event => event.type === 'task' && event.state === 'done');
  assert.deepEqual(events.filter(event => event.type === 'task').map(event => event.state), ['pending', 'queued', 'running', 'done']);
});

test('Asset refusal ends a pending Task and logs the reason', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const { body: task } = await core.commandInterface.send('/tasks', { assetId: body.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  const route = '/tasks/' + task.taskId + '/reports';
  assert.equal((await gateway.send(route, { state: 'failed' })).status, 400);
  assert.equal((await gateway.send(route, { state: 'failed', reason: 'Landing area obstructed' })).status, 200);
  assert.equal((await gateway.send(route, { state: 'running' })).status, 409);
  const last = (await core.events(event => event.type === 'task' && event.state === 'failed')).findLast(event => event.type === 'task');
  assert.ok(last);
  assert.equal(last.state, 'failed');
  assert.equal(last.reason, 'Landing area obstructed');
});

test('Asset progress may skip states and cannot go backward', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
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
