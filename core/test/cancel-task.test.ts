import test from 'node:test';
import assert from 'node:assert/strict';
import { once, on } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { startTestCore } from './harness.ts';

for (const state of ['pending', 'queued', 'running']) {
  test('Asset confirms cancellation of a ' + state + ' Task', { timeout: 5000 }, async t => {
    const core = await startTestCore(t);
    const gateway = core.gateway();
    const { body } = await gateway.register({ description: { commands: ['land'], reports: [], settings: [] } });
    assert.ok(body && typeof body === 'object' && 'assetId' in body);
    const { assetId } = body;
    const operator = core.commandInterface;
    const command = { name: 'land' };
    const { body: task } = await operator.send('/tasks', { assetId, command });
    assert.ok(task && typeof task === 'object' && 'taskId' in task);
    const { taskId } = task;
    const reports = '/tasks/' + taskId + '/reports';
    const cancel = '/tasks/' + taskId + '/cancel';
    if (state !== 'pending') assert.equal((await gateway.send('/assets/' + assetId + '/queue/reports', { queue: [taskId] })).status, 200);
    if (state === 'running') assert.equal((await gateway.send(reports, { state })).status, 200);

    assert.equal((await operator.send(cancel, { extra: true })).status, 400);
    const url = new URL('/events', core.url);
    url.protocol = 'wss:';
    const socket = new WebSocket(url, { ca: core.cert, headers: {
      authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
    } });
    try {
      const messages = on(socket, 'message');
      await once(socket, 'open');
      assert.equal((await operator.send(cancel, {})).status, 202);
      const { value } = await messages.next();
      assert.ok(value);
      const { cursor, ...request } = JSON.parse(value[0].toString());
      assert.deepEqual(request, { type: 'taskRequests', taskId, requests: { cancelRequested: true } });
      const list = '/assets/' + assetId + '/tasks';
      assert.deepEqual((await gateway.send(list)).body, [{ task: { taskId, assetId, command, state }, requests: { cancelRequested: true } }]);
      assert.equal((await operator.send(reports, { state: 'cancelled' })).status, 403);
      assert.equal((await gateway.send(reports, { state: 'cancelled' })).status, 200);
      assert.deepEqual((await gateway.send(list)).body, [{ task: { taskId, assetId, command, state: 'cancelled' }, requests: {} }]);
      assert.equal((await operator.send(cancel, {})).status, 409);
      assert.equal((await gateway.send(reports, { state: 'failed', reason: 'late' })).status, 409);
    } finally { socket.terminate(); }
  });
}
