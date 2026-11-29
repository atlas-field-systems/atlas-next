import assert from 'node:assert/strict';
import test from 'node:test';
import { isRecord, startTestCore } from '../testing/harness.ts';
import { pointObservation } from '../testing/point-observation.ts';

test('history orders a maker’s thread by observed time and keeps arrival order for ties', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const threadId = 'camera/1 + &';
  async function register() {
    const { body } = await gateway.register({ description: { type: 'sensor', commands: [], reports: ['observation'], settings: [] } });
    assert.ok(isRecord(body) && typeof body.assetId === 'string');
    return body.assetId;
  }
  const assetId = await register();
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
  await record(await register(), threadId, pointObservation.observedAt);
  await record(assetId, 'another', pointObservation.observedAt);
  const path = '/observations/history?' + new URLSearchParams({ assetId, threadId });
  assert.deepEqual(await core.commandInterface.send(path), { status: 200, body: [earlier, later, tied] });
  const longThread = 'a'.repeat(20 * 1024);
  const last = await record(assetId, longThread, pointObservation.observedAt);
  const first = await record(assetId, longThread, '2026-01-01T00:00:00.000Z');
  await record(await register(), longThread, pointObservation.observedAt);
  assert.deepEqual(await core.commandInterface.send('/observations/' + last.observationId + '/history'),
    { status: 200, body: [first, last] });
});

test('Plugin history uses the maker kind and rejects an ambiguous maker', async t => {
  const core = await startTestCore(t);
  const { body } = await core.commandInterface.send('/plugins/registrations', { actions: [] });
  assert.ok(isRecord(body) && typeof body.pluginId === 'string');
  const { pluginId } = body;
  const payload = { ...pointObservation, threadId: 'series' };
  const receipt = await core.client(core.apiKey, { pluginId }).send('/plugins/observations', payload);
  assert.equal(receipt.status, 201);
  assert.ok(isRecord(receipt.body));
  const client = core.client(core.apiKey, { pluginId });
  const unthreaded = await client.send('/plugins/observations', pointObservation);
  assert.ok(isRecord(unthreaded.body) && typeof unthreaded.body.observationId === 'string');
  assert.deepEqual(await core.commandInterface.send('/observations/' + unthreaded.body.observationId + '/history'),
    { status: 200, body: [] });
  assert.equal((await core.commandInterface.send('/observations/missing/history')).status, 404);
  const path = '/observations/history?threadId=series&';
  assert.deepEqual(await core.commandInterface.send(path + 'pluginId=' + pluginId),
    { status: 200, body: [{ ...receipt.body, pluginId, payload }] });
  assert.deepEqual(await core.commandInterface.send(path + 'assetId=' + pluginId), { status: 200, body: [] });
  for (const query of ['', 'threadId=t', 'assetId=a', 'assetId=&threadId=t', 'pluginId=&threadId=t',
    'assetId=a&threadId=', 'assetId=a&assetId=a&threadId=t', 'pluginId=p&pluginId=p&threadId=t',
    'assetId=a&threadId=t&threadId=t', 'assetId=a&pluginId=p&threadId=t']) {
    const invalid = await core.commandInterface.send('/observations/history?' + query);
    assert.equal(invalid.status, 400, query);
    assert.ok(isRecord(invalid.body) && typeof invalid.body.error === 'string', query);
  }
});
