import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTestCore } from './harness.ts';

test('a restarted gateway re-presents its Asset and keeps the queued Task', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const { body } = await gateway.register({ description: { commands: ['land'], settings: [], reports: [] } });
  assert.ok(body && typeof body === 'object' && 'assetId' in body && typeof body.assetId === 'string');
  const { assetId } = body;
  const radioId = 'radio-local-71';
  const gatewayMap = new Map([[radioId, assetId]]);
  const task = await core.commandInterface.send('/tasks', { assetId, command: { name: 'land' } });
  assert.ok(task.body && typeof task.body === 'object' && 'taskId' in task.body);
  assert.equal((await gateway.send('/tasks/' + task.body.taskId + '/reports', { state: 'queued' })).status, 200);
  const queuePath = '/assets/' + assetId + '/tasks';
  const queue = await gateway.send(queuePath);
  assert.equal(queue.status, 200);
  assert.equal((await gateway.send('/assets/' + assetId + '/reports/contact', { inContact: false })).status, 201);

  const restarted = core.gateway();
  const known = { assetId: gatewayMap.get(radioId) };
  assert.equal((await core.commandInterface.register(known)).status, 403);
  assert.equal((await restarted.register({ assetId: 'unknown' })).status, 404);
  assert.equal((await restarted.register({ ...known, radioId })).status, 400);
  assert.deepEqual(await restarted.register(known), { status: 200, body: { assetId } });
  assert.deepEqual(await restarted.send(queuePath), queue);
  const picture = (await restarted.send('/picture')).body;
  assert.ok(picture && typeof picture === 'object' && 'assets' in picture && Array.isArray(picture.assets));
  assert.equal(picture.assets.length, 1);
  assert.equal(picture.assets[0].assetId, assetId);
  assert.equal(picture.assets[0].inContact, true);
  assert.ok(!JSON.stringify(picture).includes(radioId));
  const log = await readFile(core.eventLog, 'utf8');
  assert.ok(!log.includes(radioId));
  assert.equal(log.trim().split('\n').filter(line => JSON.parse(line).type === 'registration').length, 1);
});
