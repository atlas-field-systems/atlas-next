import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecord, startTestCore } from '../testing/harness.ts';
import { pointObservation } from '../testing/point-observation.ts';
import { stripObservationArea } from './testing.ts';

function stripAreas(body: unknown) {
  assert.ok(Array.isArray(body));
  return body.map(stripObservationArea);
}

test('history orders a maker’s thread by observed time and keeps arrival order for ties', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  async function register() {
    const { body } = await gateway.register({ description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] }, availableCommands: [] });
    assert.ok(isRecord(body) && typeof body.assetId === 'string');
    return body.assetId;
  }
  const assetId = await register();
  const threadId = assetId + '.1';
  async function record(maker: string, thread: string, observedAt: string) {
    const payload = { ...pointObservation, threadId: thread, observedAt };
    const { status, body } = await gateway.send('/assets/' + maker + '/reports/observation', payload);
    assert.equal(status, 201);
    assert.ok(isRecord(body) && typeof body.observationId === 'string');
    return { observationId: body.observationId, assetId: maker, payload };
  }
  const later = await record(assetId, threadId, pointObservation.observedAt);
  const earlier = await record(assetId, threadId, '2026-01-01T00:00:00.000Z');
  const tied = await record(assetId, threadId, pointObservation.observedAt);
  const otherId = await register();
  const reports = '/assets/' + otherId + '/reports/observation';
  assert.equal((await gateway.send(reports, { ...pointObservation, threadId })).status, 400);
  await record(otherId, otherId + '.1', pointObservation.observedAt);
  await record(assetId, assetId + '.2', pointObservation.observedAt);
  const path = '/observations/history?' + new URLSearchParams({ assetId, threadId });
  const history = await core.commandInterface.send(path);
  assert.equal(history.status, 200);
  assert.deepEqual(stripAreas(history.body), [earlier, later, tied]);
});

test('Plugin history uses the maker kind and rejects an ambiguous maker', async t => {
  const core = await startTestCore(t);
  const { body } = await core.commandInterface.send('/plugins/registrations', { actions: [] });
  assert.ok(isRecord(body) && typeof body.pluginId === 'string');
  const { pluginId } = body;
  const payload = { ...pointObservation, threadId: pluginId + '.1' };
  const another = await core.commandInterface.send('/plugins/registrations', { actions: [] });
  assert.ok(isRecord(another.body) && typeof another.body.pluginId === 'string');
  const wrongMaker = core.client(core.apiKey, { pluginId: another.body.pluginId });
  assert.equal((await wrongMaker.send('/plugins/observations', payload)).status, 400);
  const receipt = await core.client(core.apiKey, { pluginId }).send('/plugins/observations', payload);
  assert.equal(receipt.status, 201);
  assert.ok(isRecord(receipt.body));
  const path = '/observations/history?' + new URLSearchParams({ threadId: payload.threadId }) + '&';
  const pluginHistory = await core.commandInterface.send(path + 'pluginId=' + pluginId);
  assert.equal(pluginHistory.status, 200);
  assert.deepEqual(stripAreas(pluginHistory.body), [{ ...receipt.body, pluginId, payload }]);
  assert.deepEqual(await core.commandInterface.send(path + 'assetId=' + pluginId), { status: 200, body: [] });
  for (const query of ['', 'threadId=t', 'assetId=a', 'assetId=&threadId=t', 'pluginId=&threadId=t',
    'assetId=a&threadId=', 'assetId=a&assetId=a&threadId=t', 'pluginId=p&pluginId=p&threadId=t',
    'assetId=a&threadId=t&threadId=t', 'assetId=a&pluginId=p&threadId=t']) {
    const invalid = await core.commandInterface.send('/observations/history?' + query);
    assert.equal(invalid.status, 400, query);
    assert.ok(isRecord(invalid.body) && typeof invalid.body.error === 'string', query);
  }
});
