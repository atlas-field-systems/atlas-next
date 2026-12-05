import { validate } from '@atlas/protocol';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore, taskState } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('Core sends the whole order it wants and shows the order the Asset reports', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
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

  // A started Task leaves the wanted order and the displayed Task queue, even if the Asset still reports it.
  const c = await create();
  assert.equal((await report([b, a, c])).status, 200);
  assert.deepEqual(await view(), { queue: [b, a, c], wanted: [b, a, c], awaitingAsset: false, stale: false });
  const staleOrder = [c, b, a];
  assert.equal((await gateway.send('/tasks/' + b + '/reports', { state: 'running' })).status, 200);
  assert.deepEqual(await view(), { queue: [a, c], wanted: [a, c], awaitingAsset: false, stale: false });
  assert.equal((await report([b, a, c])).status, 200);
  assert.equal(await state(b), 'running');

  // Apply the Operator's changes to the waiting Tasks and keep omitted Tasks in order at the end.
  const d = await create();
  const e = await create();
  assert.deepEqual(await view(), { queue: [a, c], wanted: [a, c, d, e], awaitingAsset: true, stale: false });
  assert.equal((await operator.call(path, 'PUT', { queue: staleOrder })).status, 200);
  assert.deepEqual(await view(), { queue: [a, c], wanted: [c, a, d, e], awaitingAsset: true, stale: false });

  assert.equal((await gateway.send('/assets/' + assetId + '/reports/contact', { inContact: true })).status, 201);
  const events = await core.events(event => event.assetId === assetId && event.kind === 'contact');
  const orders = (type: string) => events.filter(event => event.type === type).map(event => event.queue);
  assert.deepEqual(orders('wantedOrder'), [[a], [a, b], [b, a], [b, a, c], [a, c], [a, c, d], [a, c, d, e], [c, a, d, e]]);
  // Every accepted report is logged as sent, even when it repeats the last one.
  assert.deepEqual(orders('taskQueue'), [[a, b], [b, a], [b], [b, a, c], [b, a, c]]);
  for (const { type, cursor, ...record } of events) {
    if (type === 'task') assert.deepEqual(validate('task', record), []);
    if (type === 'taskQueue' || type === 'wantedOrder') assert.deepEqual(validate('taskQueue', record), []);
  }
});

test('a failed queue report append leaves Tasks and the reported queue unchanged until retry', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const operator = core.commandInterface;
  const { body: asset } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
  assert.ok(isRecord(asset) && typeof asset.assetId === 'string');
  const { assetId } = asset;
  const command = { name: 'land' };
  const queue: string[] = [];
  for (let i = 0; i < 2; i++) {
    const created = await operator.send('/tasks', { assetId, command });
    assert.equal(created.status, 201);
    assert.ok(isRecord(created.body) && typeof created.body.taskId === 'string');
    queue.push(created.body.taskId);
  }
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  const pending = queue.map(taskId => ({ task: { taskId, assetId, command, state: 'pending' }, requests: {} }));
  const before = { assetId, queue: [], wanted: queue, awaitingAsset: true, stale: false };
  assert.partialDeepStrictEqual(await stream.next(), { type: 'picture', tasks: pending, taskQueues: [before] });
  const committed = await readFile(core.eventLog);
  const report = () => gateway.call('/assets/' + assetId + '/queue/reports', 'POST', { assetId, queue }, undefined, 'queue-report');
  const queueUpdates = (events: Record<string, unknown>[]) => events
    .filter(event => event.type === 'taskQueue' || (event.type === 'task' && event.state === 'queued'))
    .map(({ cursor, ...event }) => event);

  const append = fs.appendFileSync;
  const fault = t.mock.method(fs, 'appendFileSync', (file: fs.PathOrFileDescriptor, bytes: Uint8Array | string) => {
    if (typeof file === 'number' && bytes.toString().includes('"type":"taskQueue"')) {
      append(file, bytes.slice(0, Math.trunc(bytes.length / 2)));
      throw new Error('injected partial queue report append');
    }
    append(file, bytes);
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await report()).status, 500);
  } finally {
    fault.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readFile(core.eventLog), committed);
  assert.partialDeepStrictEqual((await operator.send('/picture')).body, { tasks: pending, taskQueues: [before] });
  const marker = await core.registerGateway();
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {
    gateways: [{ gatewayId: marker.gatewayId, inContact: true }]
  }, removed: {} });
  const eventsBeforeRetry = await core.events(event => event.type === 'gatewayRegistration' && event.gatewayId === marker.gatewayId);
  assert.deepEqual(queueUpdates(eventsBeforeRetry), []);

  const after = { queue, wanted: queue, awaitingAsset: false, stale: false };
  assert.deepEqual(await report(), { status: 200, body: after });
  assert.deepEqual(await report(), { status: 200, body: after });
  const queued = queue.map(taskId => ({ taskId, assetId, command, state: 'queued' }));
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {
    tasks: queued.map(task => ({ task, requests: {} })), taskQueues: [{ assetId, ...after }]
  }, removed: {} });
  assert.equal((await gateway.send('/assets/' + assetId + '/reports/contact', { inContact: true })).status, 201);
  const events = await core.events(event => event.assetId === assetId && event.kind === 'contact');
  assert.deepEqual(queueUpdates(events), [
    ...queued.map(task => ({ type: 'task', ...task })),
    { type: 'taskQueue', assetId, queue }
  ]);
});

test('a connected gateway receives the wanted order live', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const { body } = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] }, availableCommands: ['land'] });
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
