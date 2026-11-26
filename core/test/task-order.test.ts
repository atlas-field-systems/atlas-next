import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from './harness.ts';

test('the Asset confirms default, relative and moved Task positions', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const operator = core.commandInterface;
  const { body } = await gateway.register({ description: { commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const assetId = body.assetId;
  const queue = async () => (await operator.send('/assets/' + assetId + '/queue')).body;
  const create = async (placement?: object) => {
    const { body: task } = await operator.send('/tasks', { assetId, command: { name: 'land' }, placement });
    assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
    return task.taskId;
  };
  const confirm = async (id: string) =>
    assert.equal((await gateway.send('/tasks/' + id + '/reports', { state: 'queued' })).status, 200);
  const a = await create();
  assert.deepEqual(await queue(), []);
  await confirm(a);
  const b = await create();
  await confirm(b);
  const c = await create({ before: b });
  assert.deepEqual(await queue(), [a, b]);
  await confirm(c);
  assert.deepEqual(await queue(), [a, c, b]);
  const route = '/tasks/' + a + '/placement';
  const move = await operator.send(route, { after: b });
  assert.equal(move.status, 202);
  assert.ok(move.body && typeof move.body === 'object' && 'requestId' in move.body);
  assert.deepEqual(await queue(), [a, c, b]);
  const ack = { requestId: move.body.requestId };
  assert.equal((await operator.send(route + '/confirm', ack)).status, 403);
  assert.equal((await gateway.send(route + '/confirm', ack)).status, 200);
  assert.deepEqual(await queue(), [c, b, a]);
});
