import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from './harness.ts';

test('an out-of-contact Asset keeps its queued Task until contact returns', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { commands: ['land'], reports: ['battery'], settings: [] } });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const path = '/assets/' + asset.assetId;
  const { body: task } = await operator.send('/tasks', { assetId: asset.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  const { taskId } = task;
  assert.equal((await gateway.send('/tasks/' + task.taskId + '/reports', { state: 'queued', queue: [task.taskId] })).status, 200);
  async function checkContact(inContact: boolean) {
    assert.partialDeepStrictEqual((await operator.send('/picture')).body, { assets: [{ inContact }] });
    const contacts = (await core.events()).filter(event => event.kind === 'contact');
    assert.deepEqual(contacts.map(event => event.payload), inContact
      ? [{ inContact: false }, { inContact: true }] : [{ inContact: false }]);
    const { body } = await operator.send(path + '/tasks');
    assert.ok(Array.isArray(body));
    assert.deepEqual((await operator.send(path + '/queue')).body, { queue: [taskId], stale: !inContact });
    const [current] = body;
    assert.equal(current.task.taskId, taskId);
    assert.equal(current.task.state, 'queued');
    assert.equal(current.stale === true, !inContact);
  }
  assert.equal((await gateway.send(path + '/reports/contact', { inContact: false })).status, 201);
  await checkContact(false);
  assert.equal((await gateway.send(path + '/reports/battery', { percent: 80 })).status, 201);
  await checkContact(false);
  assert.equal((await gateway.send('/tasks/' + taskId + '/reports', { state: 'queued', queue: [taskId] })).status, 200);
  await checkContact(false);
  assert.equal((await gateway.send(path + '/reports/contact', { inContact: true })).status, 201);
  await checkContact(true);
});
