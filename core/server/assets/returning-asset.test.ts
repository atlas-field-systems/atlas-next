import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('a restarted gateway re-presents its Asset and keeps the queued Task', async t => {
  const core = await startTestCore(t, undefined, ['replacement-key']);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', commands: ['land'], settings: [], reports: [] };
  const { body } = await gateway.register({ description, availableCommands: ['land'] });
  assert.ok(body && typeof body === 'object' && 'assetId' in body && typeof body.assetId === 'string');
  const { assetId } = body;
  const radioId = 'radio-local-71';
  const gatewayMap = new Map([[radioId, assetId]]);
  const task = await core.commandInterface.send('/tasks', { assetId, command: { name: 'land' } });
  assert.ok(task.body && typeof task.body === 'object' && 'taskId' in task.body);
  assert.equal((await gateway.send('/assets/' + assetId + '/queue/reports', { queue: [task.body.taskId] })).status, 200);
  assert.equal((await gateway.send('/assets/' + assetId + '/reports/contact', { inContact: false })).status, 201);
  const queuePath = '/assets/' + assetId + '/tasks';
  const queue = await gateway.send(queuePath);
  assert.equal(queue.status, 200);

  const restarted = core.client('replacement-key', { gatewayId: gateway.gatewayId });
  assert.deepEqual(await restarted.call('/gateways/registrations', 'POST'),
    { status: 200, body: { gatewayId: gateway.gatewayId } });
  const known = { assetId: gatewayMap.get(radioId) };
  assert.equal((await core.commandInterface.register(known)).status, 403);
  assert.equal((await restarted.register({ assetId: 'unknown' })).status, 404);
  assert.equal((await restarted.register({ ...known, radioId })).status, 400);
  assert.equal((await restarted.register({ ...known, description: { ...description, type: 'fixed-wing' } })).status, 400);
  assert.deepEqual(await restarted.register(known), { status: 200, body: { assetId } });
  assert.deepEqual(await restarted.send(queuePath), queue);
  const picture = (await restarted.send('/picture')).body;
  // Re-presenting is not contact: the Asset stays as its Fieldlink last reported it (D20).
  assert.partialDeepStrictEqual(picture, { assets: [{ assetId, description, inContact: false }] });
  assert.ok(isRecord(picture) && Array.isArray(picture.assets) && picture.assets.length === 1);
  assert.equal((await restarted.send('/assets/' + assetId + '/reports/contact', { inContact: true })).status, 201);
  assert.partialDeepStrictEqual((await restarted.send('/picture')).body, { assets: [{ assetId, inContact: true }] });
  assert.ok(!JSON.stringify(picture).includes(radioId));
  const events = await core.events(event => event.kind === 'contact' && isRecord(event.payload) && event.payload.inContact === true);
  assert.ok(!JSON.stringify(events).includes(radioId));
  assert.equal(events.filter(event => event.type === 'registration').length, 1);
  assert.equal(events.filter(event => event.type === 'gatewayRegistration').length, 1);
});
