import { protocolVersion, validate } from '@atlas/protocol';
import { on, once } from 'node:events';
import { WebSocket } from 'ws';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from './harness.ts';

test('Core sends the whole order it wants and shows the order the Asset reports', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const operator = core.commandInterface;
  const { body } = await gateway.register({ description: { commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const assetId = body.assetId;
  const path = '/assets/' + assetId + '/queue';
  const view = async () => (await operator.send(path)).body;
  const create = async () => {
    const { body: task } = await operator.send('/tasks', { assetId, command: { name: 'land' } });
    assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
    return task.taskId;
  };
  const report = (queue: string[]) => gateway.send(path + '/reports', { queue });
  const state = async (id: string) => {
    const { body } = await operator.send('/assets/' + assetId + '/tasks');
    assert.ok(Array.isArray(body));
    return body.find(entry => entry.task.taskId === id)?.task.state;
  };

  const a = await create();
  const b = await create();
  assert.deepEqual(await view(), { queue: [], wanted: [a, b], awaitingAsset: true, stale: false });
  assert.equal(await state(a), 'pending');

  assert.equal((await operator.send(path + '/reports', { queue: [a, b] })).status, 403);
  assert.equal((await report([a, a])).status, 400);
  assert.equal((await report(['unknown'])).status, 400);
  assert.equal((await report([a, b])).status, 200);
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

  assert.equal((await gateway.send('/tasks/' + b + '/reports', { state: 'running' })).status, 200);
  assert.deepEqual(await view(), { queue: [], wanted: [a], awaitingAsset: true, stale: false });
  assert.equal((await report([b, a])).status, 200);
  assert.deepEqual(await view(), { queue: [a], wanted: [a], awaitingAsset: false, stale: false });
  assert.equal(await state(b), 'running');

  // An out-of-date order still applies: the running Task drops out, the new Task goes last.
  const c = await create();
  assert.equal((await operator.call(path, 'PUT', { queue: [b, a] })).status, 200);
  assert.deepEqual(await view(), { queue: [a], wanted: [a, c], awaitingAsset: true, stale: false });

  const events = await core.events();
  const wanted = events.filter(event => event.type === 'wantedOrder').map(event => event.queue);
  assert.deepEqual(wanted, [[a], [a, b], [b, a], [a], [a, c]]);
  for (const { type, cursor, ...record } of events) {
    if (type === 'task') assert.deepEqual(validate('task', record), []);
    if (type === 'taskQueue' || type === 'wantedOrder') assert.deepEqual(validate('taskQueue', record), []);
  }
});

test('a connected gateway receives each wanted order live', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const { body } = await core.gateway().register({ description: { commands: ['land'], reports: [], settings: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const url = new URL('/events', core.url);
  url.protocol = 'wss:';
  const socket = new WebSocket(url, { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  t.after(() => socket.terminate());
  const messages = on(socket, 'message');
  await once(socket, 'open');
  const { body: task } = await core.commandInterface.send('/tasks', { assetId: body.assetId, command: { name: 'land' } });
  assert.ok(task && typeof task === 'object' && 'taskId' in task);
  for await (const [data] of messages) {
    const { cursor, ...event } = JSON.parse(String(data));
    if (event.type !== 'wantedOrder') continue;
    assert.deepEqual(event, { type: 'wantedOrder', assetId: body.assetId, queue: [task.taskId] });
    break;
  }
});
