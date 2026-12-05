import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('an out-of-contact Asset keeps its queued Task until contact returns', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: ['battery'], settings: [] }, availableCommands: ['land'] });
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const path = '/assets/' + asset.assetId;
  const { body: task } = await operator.send('/tasks', { assetId: asset.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  const { taskId } = task;
  assert.equal((await gateway.send(path + '/queue/reports', { queue: [taskId] })).status, 200);
  async function checkContact(inContact: boolean) {
    assert.partialDeepStrictEqual((await operator.send('/picture')).body, { assets: [{ inContact }] });
    const contacts = (await core.events(event => event.kind === 'contact' && isRecord(event.payload) && event.payload.inContact === inContact)).filter(event => event.kind === 'contact');
    assert.deepEqual(contacts.map(event => event.payload), inContact
      ? [{ inContact: false }, { inContact: true }] : [{ inContact: false }]);
    const { body } = await operator.send(path + '/tasks');
    assert.deepEqual((await operator.send(path + '/queue')).body, { queue: [taskId], wanted: [taskId], awaitingAsset: false, stale: !inContact });
    assert.ok(Array.isArray(body) && body.length === 1);
    const current: unknown = body[0];
    assert.ok(isRecord(current));
    assert.partialDeepStrictEqual(current, { task: { taskId, state: 'queued' } });
    assert.equal(current.stale === true, !inContact);
  }
  assert.equal((await gateway.send(path + '/reports/contact', { inContact: false })).status, 201);
  await checkContact(false);
  assert.equal((await gateway.send(path + '/reports/battery', { percent: 80 })).status, 201);
  await checkContact(false);
  assert.equal((await gateway.send(path + '/queue/reports', { queue: [taskId] })).status, 200);
  await checkContact(false);
  assert.equal((await gateway.send(path + '/reports/contact', { inContact: true })).status, 201);
  await checkContact(true);
});
