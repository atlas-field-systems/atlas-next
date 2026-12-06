import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { WebSocketServer, type WebSocket } from 'ws';
import type { Picture } from '../shared/picture-replica.ts';
import { taskSync, type AssetState } from './task-sync.ts';

async function fakeCore(t: TestContext) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(() => {
    for (const socket of server.clients) socket.terminate();
    return new Promise<void>(resolve => server.close(() => resolve()));
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { server, url: 'http://127.0.0.1:' + address.port };
}

test('Task sync reconnects when a Picture change arrives before the snapshot', { timeout: 5000 }, async t => {
  const { server, url } = await fakeCore(t);
  const connected = new Promise<WebSocket>(resolve => server.once('connection', resolve));
  const stream = taskSync(url, () => ({}), () => {}, async () => {});
  t.after(() => stream.close());
  const socket = await connected;
  const nextConnection = once(server, 'connection');
  const closed = once(socket, 'close');

  socket.send(JSON.stringify({ type: 'pictureChange', changed: {}, removed: {} }));
  await closed;
  await nextConnection;
});

test('unreadable Picture data holds only the affected Asset’s orders and settings until recovery', { timeout: 5000 }, async t => {
  const { server, url } = await fakeCore(t);
  const outcomes = new EventEmitter();
  const diagnostic = t.mock.fn((message: string) => outcomes.emit('diagnostic', message));
  const connected = new Promise<WebSocket>(resolve => server.once('connection', resolve));
  const stream = taskSync(url, () => ({}), () => {}, async () => {}, diagnostic);
  t.after(() => stream.close());
  const socket = await connected;
  const closed = once(socket, 'close').then(() => 'closed');
  async function send(frame: unknown, expected: 'A1' | 'A2' | 'diagnostic') {
    const outcome = once(outcomes, expected).then(() => expected);
    socket.send(JSON.stringify(frame));
    assert.equal(await Promise.race([closed, outcome]), expected);
  }

  const first: AssetState[] = [];
  const second: AssetState[] = [];
  const signal = AbortSignal.timeout(5000);
  stream.subscribe('A1', state => { first.push(state); outcomes.emit('A1'); }, signal);
  stream.subscribe('A2', state => { second.push(state); outcomes.emit('A2'); }, signal);

  function asset(assetId: string, pause: boolean): Picture['assets'][number] {
    return { assetId, gatewayId: 'gateway', inContact: true, availableCommands: ['move-to'], reports: {},
      description: { type: 'rover', commands: ['move-to'], reports: ['setting'], settings: ['pause'] },
      requestedSettings: [{ name: 'pause', value: pause, awaitingAsset: true }] };
  }
  function queue(assetId: string, ...wanted: string[]): Picture['taskQueues'][number] {
    return { assetId, wanted, queue: [], awaitingAsset: true, stale: false };
  }
  const task = { taskId: 'T1', assetId: 'A1', state: 'pending', command: { name: 'move-to', latitude: 51, longitude: 1 } };
  await send({ type: 'picture', assets: [asset('A1', false), asset('A2', false)],
    tasks: [{ task, requests: {} }], taskQueues: [queue('A1', 'T1'), queue('A2')],
    gateways: [], observations: [], geoFeatures: [], objects: [] }, 'A2');
  assert.deepEqual(first, [{ wantedOrder: ['T1'], settings: [{ name: 'pause', value: false }], tasks: [
    { task: { taskId: 'T1', state: 'pending', command: { name: 'move-to', latitude: 51, longitude: 1 } }, requests: {} }
  ] }]);
  assert.deepEqual(second, [{ wantedOrder: [], settings: [{ name: 'pause', value: false }], tasks: [] }]);

  const otherTask = { ...task, taskId: 'T2', assetId: 'A2' };
  await send({ type: 'pictureChange', changed: {
    assets: [asset('A1', true), asset('A2', true)], taskQueues: [queue('A1'), queue('A2', 'T2')],
    tasks: [{ task: { ...task, assetId: 'A2', command: false }, requests: {} }, { task: otherTask, requests: {} }]
  }, removed: {} }, 'diagnostic');
  assert.equal(first.length, 1);
  assert.deepEqual(second.at(-1), { wantedOrder: ['T2'], settings: [{ name: 'pause', value: true }], tasks: [
    { task: { taskId: 'T2', state: 'pending', command: { name: 'move-to', latitude: 51, longitude: 1 } }, requests: {} }
  ] });
  assert.match(diagnostic.mock.calls.map(call => call.arguments.join(' ')).join('\n'), /unreadable.*\bA1\b/i);
  assert.doesNotMatch(diagnostic.mock.calls.map(call => call.arguments.join(' ')).join('\n'), /unreadable.*\bA2\b/i);

  await send({ type: 'pictureChange', changed: { assets: [asset('A2', false)] }, removed: {} }, 'A2');
  assert.equal(first.length, 1);
  assert.deepEqual(second.at(-1)?.settings, [{ name: 'pause', value: false }]);

  await send({ type: 'pictureChange', changed: { tasks: [{ task: { ...task, state: 'done' }, requests: {} }] }, removed: {} }, 'A1');
  assert.deepEqual(first.slice(1), [{ wantedOrder: [], settings: [{ name: 'pause', value: true }], tasks: [
    { task: { taskId: 'T1', state: 'done', command: { name: 'move-to', latitude: 51, longitude: 1 } }, requests: {} }
  ] }]);

  const newTask = { ...task, taskId: 'T3' };
  await send({ type: 'pictureChange', changed: {
    assets: [asset('A2', true)], taskQueues: [queue('A1', 'T3')],
    tasks: [{ task: { ...newTask, assetId: 'A2', command: false }, requests: {} }]
  }, removed: {} }, 'diagnostic');
  assert.equal(first.length, 2);
  assert.deepEqual(second.at(-1)?.settings, [{ name: 'pause', value: true }]);
  assert.match(diagnostic.mock.calls.at(-1)?.arguments[0] ?? '', /unreadable.*\bA1\b.*\bT3\b/i);

  await send({ type: 'pictureChange', changed: {
    taskQueues: [queue('A1')], assets: [asset('A1', false), asset('A2', false)]
  }, removed: {} }, 'A2');
  assert.equal(first.length, 2);
  assert.deepEqual(diagnostic.mock.calls.map(call => call.arguments[0].match(/Asset (\w+)/)?.[1]), ['A1', 'A1']);

  await send({ type: 'pictureChange', changed: {
    taskQueues: [queue('A1', 'T3')], tasks: [{ task: newTask, requests: {} }]
  }, removed: {} }, 'A1');
  assert.deepEqual(first.at(-1)?.wantedOrder, ['T3']);
  assert.deepEqual(first.at(-1)?.settings, [{ name: 'pause', value: false }]);
});
