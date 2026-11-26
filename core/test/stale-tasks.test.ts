import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from './harness.ts';

test('an out-of-contact Asset keeps its queued Task until contact returns', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { commands: ['land'], reports: [], settings: [] } });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const path = '/assets/' + asset.assetId;
  const { body: task } = await operator.send('/tasks', { assetId: asset.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  assert.equal((await gateway.send('/tasks/' + task.taskId + '/reports', { state: 'queued' })).status, 200);
  for (const inContact of [false, true]) {
    assert.equal((await gateway.send(path + '/reports/contact', { inContact })).status, 201);
    const { body } = await operator.send(path + '/tasks');
    assert.ok(Array.isArray(body));
    const [current] = body;
    assert.equal(current.taskId, task.taskId);
    assert.equal(current?.state, 'queued');
    assert.equal(current.stale === true, !inContact);
  }
});
