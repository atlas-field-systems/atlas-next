import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';

test('a pause request gets the reasons of Protocol\'s Asset report check, in its order', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const valid = { name: 'pause', value: true };
  const malformed = { name: 'pause', value: 'true' };
  const unsupported = { status: 400, body: { error: 'Unsupported report kind' } };
  const cases = [
    { reports: [], settings: ['pause'], payload: valid, expected: unsupported },
    { reports: [], settings: ['pause'], payload: malformed, expected: unsupported },
    { reports: ['setting'], settings: [], payload: valid, expected: { status: 400, body: { error: 'Undeclared Asset setting' } } },
    { reports: ['setting'], settings: [], payload: malformed,
      expected: { status: 400, body: { error: 'Bad Request', reasons: ['/value must be boolean'] } } },
    { reports: ['setting'], settings: ['pause'], payload: malformed,
      expected: { status: 400, body: { error: 'Bad Request', reasons: ['/value must be boolean'] } } },
    { reports: ['setting'], settings: ['pause'], payload: valid, expected: { status: 202, body: {} } }
  ];
  for (const { reports, settings, payload, expected } of cases) {
    const { status, body } = await gateway.register({
      description: { type: 'sensor', reports, settings, commands: [] }, availableCommands: []
    });
    assert.equal(status, 201);
    assert.ok(body && typeof body === 'object' && 'assetId' in body);
    assert.deepEqual(await core.commandInterface.send('/assets/' + body.assetId + '/settings', payload), expected,
      JSON.stringify({ reports, settings, payload }));
  }
});

test('the Asset confirms pause and resume independently of requests', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', reports: ['setting'], settings: ['pause'], commands: ['land'] };
  const { body } = await gateway.register({ description, availableCommands: ['land'] });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const { assetId } = body;
  const asset = '/assets/' + assetId;
  const queue: string[] = [];
  async function queuedTask() {
    const { body: task } = await core.commandInterface.send('/tasks', { assetId, command: { name: 'land' } });
    assert.ok(task && typeof task === 'object' && 'taskId' in task && typeof task.taskId === 'string');
    queue.push(task.taskId);
    const path = '/tasks/' + task.taskId + '/reports';
    assert.equal((await gateway.send(asset + '/queue/reports', { queue })).status, 200);
    return path;
  }
  const first = await queuedTask();
  const next = await queuedTask();
  const run = (path: string) => gateway.send(path, { state: 'running' });
  assert.equal((await run(first)).status, 200);
  for (const value of [true, false]) {
    const setting = { name: 'pause', value };
    assert.equal((await core.commandInterface.send(asset + '/settings', setting)).status, 202);
    const picture = (await gateway.send('/picture')).body as { assets: { assetId: string; reports: unknown }[] };
    assert.deepEqual(picture.assets.find(entry => entry.assetId === assetId)?.reports,
      value ? {} : { settings: { pause: true } });
    assert.equal((await gateway.send(asset + '/reports/setting', setting)).status, 201);
    assert.equal((await run(first)).status, 200);
    if (value) assert.equal((await run(next)).status, 200);
  }
  assert.equal((await gateway.send(first, { state: 'done' })).status, 200);
  assert.equal((await run(next)).status, 200);
});
