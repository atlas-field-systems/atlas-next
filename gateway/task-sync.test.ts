import assert from 'node:assert/strict';
import { EventEmitter, on, once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { WebSocket, WebSocketServer } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { parseJson, startTestCore } from '../core/server/testing/harness.ts';
import { isRecord } from '../shared/record.ts';
import { taskSync, type AssetState } from './task-sync.ts';

type TestCore = Awaited<ReturnType<typeof startTestCore>>;
type TestGateway = Awaited<ReturnType<TestCore['registerGateway']>>;

async function startPictureProxy(t: TestContext, core: TestCore, rewrite: (frame: string) => string) {
  const server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  t.after(() => {
    for (const socket of server.clients) socket.terminate();
    return new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  });
  server.on('connection', (downstream, request) => {
    const headers: Record<string, string> = {};
    for (const name of ['authorization', 'atlas-gateway-id', 'atlas-protocol-version']) {
      const value = request.headers[name];
      if (typeof value === 'string') headers[name] = value;
    }
    const upstream = new WebSocket(new URL(request.url ?? '/', core.url), { headers, ca: core.cert });
    downstream.on('close', () => upstream.terminate()).on('error', () => downstream.terminate());
    upstream.on('close', () => downstream.terminate()).on('error', () => upstream.terminate());
    upstream.on('message', frame => {
      if (downstream.readyState === WebSocket.OPEN) downstream.send(rewrite(frame.toString()));
    });
  });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return {
    url: 'http://127.0.0.1:' + address.port,
    inject(frame: string) {
      const [socket] = server.clients;
      assert.equal(server.clients.size, 1);
      assert.equal(socket?.readyState, WebSocket.OPEN);
      socket.send(frame);
    }
  };
}

function gatewayHeaders(core: TestCore, gateway: TestGateway) {
  return { authorization: 'Bearer ' + core.apiKey, 'atlas-gateway-id': gateway.gatewayId, 'atlas-protocol-version': protocolVersion };
}

async function registerRover(gateway: TestGateway) {
  const description = { type: 'rover', commands: ['move-to'], reports: ['setting'], settings: ['pause'] };
  const { status, body } = await gateway.register({ description, availableCommands: description.commands });
  assert.equal(status, 201);
  assert.ok(isRecord(body) && typeof body.assetId === 'string');
  return body.assetId;
}

test('Task sync reconnects when a Picture change arrives before the snapshot', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const assetId = await registerRover(gateway);
  let replaceSnapshot = true;
  const proxy = await startPictureProxy(t, core, frame => {
    if (!replaceSnapshot) return frame;
    replaceSnapshot = false;
    return JSON.stringify({ type: 'pictureChange', changed: {}, removed: {} });
  });

  const contacts: boolean[] = [];
  const delivered = Promise.withResolvers<AssetState>();
  const stream = taskSync(proxy.url, () => gatewayHeaders(core, gateway), online => contacts.push(online), async () => {});
  t.after(() => stream.close());
  stream.subscribe(assetId, delivered.resolve, t.signal);

  assert.deepEqual(await delivered.promise, { wantedOrder: [], settings: [], tasks: [] });
  assert.deepEqual(contacts, [true, false, true]);
});

test('unreadable Picture data holds only the affected Asset’s orders and settings until recovery', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const affected = await registerRover(gateway);
  const healthy = await registerRover(gateway);
  const operator = core.commandInterface;
  const command = { name: 'move-to', latitude: 51, longitude: 1 };
  const pause = (value: boolean) => ({ name: 'pause', value });
  async function requestPause(assetId: string, value: boolean) {
    assert.equal((await operator.send('/assets/' + assetId + '/settings', pause(value))).status, 202);
  }
  async function createTask(assetId: string) {
    const { status, body } = await operator.send('/tasks', { assetId, command });
    assert.equal(status, 201);
    assert.ok(isRecord(body) && typeof body.taskId === 'string');
    return body.taskId;
  }

  const firstTask = await createTask(affected);
  await requestPause(affected, false);
  await requestPause(healthy, false);

  let readableNewTaskChange: string | undefined;
  const proxy = await startPictureProxy(t, core, frame => {
    const change = parseJson(frame);
    if (!isRecord(change) || change.type !== 'pictureChange' || !isRecord(change.changed) ||
        !Array.isArray(change.changed.tasks)) return frame;

    const tasks: unknown[] = change.changed.tasks;
    let changed = false;
    const damaged = tasks.map(row => {
      if (!isRecord(row) || !isRecord(row.task) || row.task.assetId !== affected) return row;
      const { task } = row;
      if (task.state === 'pending') readableNewTaskChange = frame;
      else if (task.taskId !== firstTask || task.state !== 'running') return row;
      changed = true;
      return { ...row, task: { ...task, assetId: healthy, command: false } };
    });
    return changed ? JSON.stringify({ ...change, changed: { ...change.changed, tasks: damaged } }) : frame;
  });

  const disconnected = new AbortController();
  const signal = AbortSignal.any([disconnected.signal, t.signal]);
  const deliveries = new EventEmitter();
  const affectedUpdates = on(deliveries, affected, { signal });
  const healthyUpdates = on(deliveries, healthy, { signal });
  const affectedStates: AssetState[] = [];
  const healthyStates: AssetState[] = [];
  const diagnostics: string[] = [];
  const stream = taskSync(proxy.url, () => gatewayHeaders(core, gateway), online => {
    if (!online) disconnected.abort(new Error('Picture stream disconnected during Task synchronization'));
  }, async () => {}, message => diagnostics.push(message));
  t.after(() => stream.close());
  stream.subscribe(affected, state => { affectedStates.push(state); deliveries.emit(affected); }, signal);
  stream.subscribe(healthy, state => { healthyStates.push(state); deliveries.emit(healthy); }, signal);

  await affectedUpdates.next();
  await healthyUpdates.next();
  assert.deepEqual(affectedStates, [{ wantedOrder: [firstTask], settings: [pause(false)], tasks: [
    { task: { taskId: firstTask, state: 'pending', command }, requests: {} }
  ] }]);
  assert.deepEqual(healthyStates, [{ wantedOrder: [], settings: [pause(false)], tasks: [] }]);

  const reports = '/tasks/' + firstTask + '/reports';
  assert.equal((await gateway.send(reports, { state: 'running' })).status, 200);
  await requestPause(affected, true);
  // The healthy Asset's next delivery proves the preceding changes were processed.
  const otherTask = await createTask(healthy);
  await healthyUpdates.next();
  await requestPause(healthy, true);
  await healthyUpdates.next();
  assert.equal(affectedStates.length, 1);
  assert.deepEqual(healthyStates.at(-1), { wantedOrder: [otherTask], settings: [pause(true)], tasks: [
    { task: { taskId: otherTask, state: 'pending', command }, requests: {} }
  ] });
  assert.equal(diagnostics.length, 1);
  assert.match(diagnostics[0], new RegExp('unreadable.*\\b' + affected + '\\b', 'i'));

  await requestPause(healthy, false);
  await healthyUpdates.next();
  assert.equal(affectedStates.length, 1);
  assert.deepEqual(healthyStates.at(-1)?.settings, [pause(false)]);

  assert.equal((await gateway.send(reports, { state: 'done' })).status, 200);
  await affectedUpdates.next();
  const completedTask = { task: { taskId: firstTask, state: 'done', command }, requests: {} };
  assert.deepEqual(affectedStates.slice(1), [{ wantedOrder: [], settings: [pause(true)], tasks: [completedTask] }]);
  const emptyQueue = await operator.send('/task-queues/' + affected);
  assert.equal(emptyQueue.status, 200);

  const newTask = await createTask(affected);
  await requestPause(healthy, true);
  await healthyUpdates.next();
  assert.equal(affectedStates.length, 2);
  assert.deepEqual(healthyStates.at(-1)?.settings, [pause(true)]);
  assert.match(diagnostics.at(-1) ?? '', new RegExp('unreadable.*\\b' + affected + '\\b.*\\b' + newTask + '\\b', 'i'));

  // Temporarily replay the empty queue while the new Task is still unreadable.
  proxy.inject(JSON.stringify({ type: 'pictureChange', changed: { taskQueues: [emptyQueue.body] }, removed: {} }));
  await requestPause(affected, false);
  await requestPause(healthy, false);
  await healthyUpdates.next();
  assert.equal(affectedStates.length, 2);
  assert.deepEqual(healthyStates.at(-1)?.settings, [pause(false)]);
  assert.deepEqual(diagnostics.map(message => message.match(/Asset (\w+)/)?.[1]), [affected, affected]);

  assert.ok(readableNewTaskChange);
  proxy.inject(readableNewTaskChange);
  await affectedUpdates.next();
  assert.deepEqual(affectedStates.slice(2), [{ wantedOrder: [newTask], settings: [pause(false)], tasks: [
    completedTask, { task: { taskId: newTask, state: 'pending', command }, requests: {} }
  ] }]);
  assert.equal(disconnected.signal.aborted, false);
});
