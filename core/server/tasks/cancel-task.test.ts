import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';

for (const state of ['pending', 'queued', 'running']) {
  test('Asset confirms cancellation of a ' + state + ' Task', { timeout: 5000 }, async t => {
    const core = await startTestCore(t);
    const gateway = await core.registerGateway();
    const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
    assert.ok(body && typeof body === 'object' && 'assetId' in body);
    const { assetId } = body;
    const operator = core.commandInterface;
    const command = { name: 'land' };
    const { body: task } = await operator.send('/tasks', { assetId, command });
    assert.ok(task && typeof task === 'object' && 'taskId' in task);
    const { taskId } = task;
    const reports = '/tasks/' + taskId + '/reports';
    const cancel = '/tasks/' + taskId + '/cancel';
    if (state !== 'pending') assert.equal((await gateway.send('/assets/' + assetId + '/queue/reports', { queue: [taskId] })).status, 200);
    if (state === 'running') assert.equal((await gateway.send(reports, { state })).status, 200);

    assert.equal((await operator.send(cancel, { extra: true })).status, 400);
    const live = await core.liveEvents(t);
    assert.equal((await operator.send(cancel, {})).status, 202);
    assert.partialDeepStrictEqual(await live.next(), { type: 'taskRequests', taskId, requests: { cancelRequested: true } });
    const list = '/assets/' + assetId + '/tasks';
    assert.deepEqual((await gateway.send(list)).body, [{ task: { taskId, assetId, command, state }, requests: { cancelRequested: true } }]);
    assert.equal((await operator.send(reports, { state: 'cancelled' })).status, 403);
    assert.equal((await gateway.send(reports, { state: 'cancelled' })).status, 200);
    assert.deepEqual((await gateway.send(list)).body, [{ task: { taskId, assetId, command, state: 'cancelled' }, requests: {} }]);
    assert.equal((await operator.send(cancel, {})).status, 409);
    assert.equal((await gateway.send(reports, { state: 'failed', reason: 'late' })).status, 409);
  });
}

test('A cancellation request follows Task progress until the Asset reports an outcome', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const { assetId } = asset;
  const command = { name: 'land' };
  const { body: task } = await operator.send('/tasks', { assetId, command });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  const { taskId } = task;
  const path = '/tasks/' + taskId;

  assert.equal((await operator.send(path + '/cancel', {})).status, 202);
  assert.equal((await gateway.send('/assets/' + assetId + '/queue/reports', { queue: [taskId] })).status, 200);
  assert.deepEqual((await operator.send(path)).body,
    { task: { taskId, assetId, command, state: 'queued' }, requests: { cancelRequested: true } });
  assert.equal((await gateway.send(path + '/reports', { state: 'running' })).status, 200);
  assert.deepEqual((await operator.send(path)).body,
    { task: { taskId, assetId, command, state: 'running' }, requests: { cancelRequested: true } });
  assert.equal((await gateway.send(path + '/reports', { state: 'done' })).status, 200);
  assert.deepEqual((await operator.send(path)).body,
    { task: { taskId, assetId, command, state: 'done' }, requests: {} });
});
