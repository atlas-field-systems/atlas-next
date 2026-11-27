import { validate } from '@atlas/protocol';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore, taskState } from '../testing/harness.ts';

test('Core sends the whole order it wants and shows the order the Asset reports', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body && typeof body.assetId === 'string');
  const assetId = body.assetId;
  const path = '/assets/' + assetId + '/queue';
  const view = async () => (await operator.send(path)).body;
  const command = { name: 'land' };
  const create = async () => {
    const { body: task } = await operator.send('/tasks', { assetId, command });
    assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
    return task.taskId;
  };
  const report = (queue: string[]) => gateway.send(path + '/reports', { queue });
  const state = async (id: string) => taskState((await operator.send('/assets/' + assetId + '/tasks')).body, id);

  const a = await create();
  assert.equal((await operator.send('/tasks', { assetId, command, placement: { before: a } })).status, 400);
  const b = await create();
  assert.deepEqual(await view(), { queue: [], wanted: [a, b], awaitingAsset: true, stale: false });
  assert.equal(await state(a), 'pending');

  assert.equal((await operator.send(path + '/reports', { queue: [a, b] })).status, 403);
  assert.equal((await report([a, a])).status, 400);
  assert.equal((await report(['unknown'])).status, 400);
  assert.equal((await gateway.send(path + '/reports', { assetId: 'other', queue: [a, b] })).status, 400);
  assert.equal((await gateway.send(path + '/reports', { assetId, queue: [a, b] })).status, 200);
  assert.deepEqual(await view(), { queue: [a, b], wanted: [a, b], awaitingAsset: false, stale: false });
  assert.equal(await state(b), 'queued');

  assert.equal((await operator.call(path, 'PUT', { queue: [b, b] })).status, 400);
  assert.equal((await operator.call(path, 'PUT', { order: [b, a] })).status, 400);
  assert.equal((await operator.call(path, 'PUT', { queue: ['unknown'] })).status, 400);
  assert.equal((await operator.call(path, 'PUT', { queue: [b, a] })).status, 200);
  assert.deepEqual(await view(), { queue: [a, b], wanted: [b, a], awaitingAsset: true, stale: false });
  assert.equal((await report([b, a])).status, 200);
  assert.deepEqual(await view(), { queue: [b, a], wanted: [b, a], awaitingAsset: false, stale: false });

  // A Task the Asset leaves out shows as a difference, and its state never moves backward.
  assert.equal((await report([b])).status, 200);
  assert.deepEqual(await view(), { queue: [b], wanted: [b, a], awaitingAsset: true, stale: false });
  assert.equal(await state(a), 'queued');

  // A started Task leaves the wanted order; the view hides it until the Asset reports again.
  assert.equal((await report([b, a])).status, 200);
  assert.equal((await gateway.send('/tasks/' + b + '/reports', { state: 'running' })).status, 200);
  assert.deepEqual(await view(), { queue: [a], wanted: [a], awaitingAsset: false, stale: false });
  assert.equal((await report([b, a])).status, 200);
  assert.equal(await state(b), 'running');

  // An out-of-date order still applies: the running Task drops out, the new Task goes last.
  const c = await create();
  assert.equal((await operator.call(path, 'PUT', { queue: [b, a] })).status, 200);
  assert.deepEqual(await view(), { queue: [a], wanted: [a, c], awaitingAsset: true, stale: false });

  const events = await core.events(event => event.type === 'wantedOrder' && Array.isArray(event.queue) && event.queue.includes(c));
  const orders = (type: string) => events.filter(event => event.type === type).map(event => event.queue);
  assert.deepEqual(orders('wantedOrder'), [[a], [a, b], [b, a], [a], [a, c]]);
  // Every accepted report is logged as sent, even when it repeats the last one.
  assert.deepEqual(orders('taskQueue'), [[a, b], [b, a], [b], [b, a], [b, a]]);
  for (const { type, cursor, ...record } of events) {
    if (type === 'task') assert.deepEqual(validate('task', record), []);
    if (type === 'taskQueue' || type === 'wantedOrder') assert.deepEqual(validate('taskQueue', record), []);
  }
});

test('a connected gateway receives the wanted order live', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const live = await core.liveEvents(t, undefined, gateway);
  const { body: task } = await core.commandInterface.send('/tasks', { assetId: body.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  for (;;) {
    const event = await live.next();
    if (!event || typeof event !== 'object' || !('type' in event) || event.type !== 'wantedOrder') continue;
    assert.partialDeepStrictEqual(event, { type: 'wantedOrder', assetId: body.assetId, queue: [task.taskId] });
    break;
  }
});
