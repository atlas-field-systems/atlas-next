import { validate } from '@atlas/protocol';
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
  const queue = async () => {
    const { body } = await operator.send('/assets/' + assetId + '/queue');
    assert.ok(body && typeof body === 'object' && 'queue' in body);
    return body.queue;
  };
  const create = async (placement?: object) => {
    const { body: task } = await operator.send('/tasks', { assetId, command: { name: 'land' }, placement });
    assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
    return task.taskId;
  };
  const confirm = async (id: string, queue: string[]) =>
    assert.equal((await gateway.send('/tasks/' + id + '/reports', { state: 'queued', queue })).status, 200);
  const a = await create();
  assert.deepEqual(await queue(), []);
  const b = await create();
  await confirm(a, [a, b]);
  await confirm(b, [a, b]);
  await confirm(b, [b, a]);
  assert.deepEqual(await queue(), [b, a]);
  assert.equal((await gateway.send('/tasks/' + b + '/reports', { state: 'queued', queue: [a] })).status, 400);
  await confirm(b, [a, b]);
  const c = await create({ before: b });
  assert.deepEqual(await queue(), [a, b]);
  await confirm(c, [a, c, b]);
  assert.deepEqual(await queue(), [a, c, b]);
  const route = '/tasks/' + a + '/placement';
  assert.equal((await operator.send(route, { before: '' })).status, 400);
  const move = await operator.send(route, { after: b });
  assert.equal(move.status, 202);
  assert.ok(move.body && typeof move.body === 'object' && 'requestId' in move.body);
  assert.deepEqual(await queue(), [a, c, b]);
  const concurrent = await operator.send('/tasks/' + b + '/placement', { before: c });
  assert.ok(concurrent.body && typeof concurrent.body === 'object' && 'requestId' in concurrent.body);
  const unrelated = await create();
  for (const state of ['running', 'done']) {
    assert.equal((await gateway.send('/tasks/' + unrelated + '/reports', { state })).status, 200);
    await confirm(a, [a, c, b, unrelated]);
    assert.deepEqual(await queue(), [a, c, b]);
  }
  const ack = { requestId: move.body.requestId, queue: [b, c, a] };
  for (const malformed of [{ requestId: ack.requestId }, { ...ack, queue: [a, a] }, { ...ack, queue: [a] }]) {
    assert.equal((await gateway.send(route + '/confirm', malformed)).status, 400);
  }
  assert.deepEqual(await queue(), [a, c, b]);
  assert.equal((await operator.send(route + '/confirm', ack)).status, 403);
  assert.equal((await gateway.send(route + '/confirm', ack)).status, 200);
  assert.deepEqual(await queue(), [b, c, a]);
  assert.equal((await gateway.send('/tasks/' + b + '/placement/confirm', {
    requestId: concurrent.body.requestId, queue: [b, c, a]
  })).status, 200);
  const pendingMove = await operator.send(route, { after: c });
  assert.ok(pendingMove.body && typeof pendingMove.body === 'object' && 'requestId' in pendingMove.body);
  const next = await create({ before: c });
  assert.equal((await gateway.send('/tasks/' + c + '/reports', { state: 'cancelled' })).status, 200);
  await confirm(next, [next, b, a, c]);
  assert.equal((await gateway.send(route + '/confirm', { requestId: pendingMove.body.requestId, queue: [b, a] })).status, 409);
  await confirm(next, [next, b, a]);
  assert.deepEqual(await queue(), [next, b, a]);
  const last = await operator.send(route, { before: next });
  assert.ok(last.body && typeof last.body === 'object' && 'requestId' in last.body);
  await confirm(a, [a, b]);
  assert.equal((await gateway.send(route + '/confirm', { requestId: last.body.requestId, queue: [a, b] })).status, 409);
  const events = await core.events();
  for (const { type, cursor, ...record } of events) {
    if (type === 'task') assert.deepEqual(validate('task', record), []);
  }
  assert.deepEqual(events.filter(event => event.type === 'taskRequests' && event.taskId === a).at(-1)?.requests, {});
});
