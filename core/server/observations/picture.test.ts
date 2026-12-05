import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from '../testing/harness.ts';
import { pointObservation } from '../testing/point-observation.ts';
import { stripObservationArea as stripArea } from './testing.ts';
import { isRecord } from '../../../shared/record.ts';

function assertObservations(actual: unknown, expected: { observationId: string }[]) {
  assert.ok(Array.isArray(actual));
  assert.equal(actual.length, expected.length);
  const byId = new Map(expected.map(record => [record.observationId, record]));
  for (const row of actual) {
    const rest = stripArea(row);
    assert.ok(typeof rest.observationId === 'string');
    assert.deepEqual(rest, byId.get(rest.observationId));
    byId.delete(rest.observationId);
  }
}

test('the shared picture keeps the newest observed time per maker and thread', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const asset = (await gateway.register({ description: { type: 'sensor', reports: ['observation'], commands: [], settings: [] }, availableCommands: [] })).body;
  assert.ok(isRecord(asset) && typeof asset.assetId === 'string');
  const { assetId } = asset;
  const plugin = (await core.client().send('/plugins/registrations', { actions: [] })).body;
  assert.ok(isRecord(plugin) && typeof plugin.pluginId === 'string');
  const { pluginId } = plugin;

  const assetPayload = { ...pointObservation, threadId: assetId + '.1' };
  const assetReport = await gateway.send('/assets/' + assetId + '/reports/observation', assetPayload);
  assert.ok(isRecord(assetReport.body) && typeof assetReport.body.observationId === 'string');
  const fromAsset = { observationId: assetReport.body.observationId, assetId, payload: assetPayload };

  async function report(payload: typeof pointObservation & { threadId?: string }) {
    const { status, body } = await core.client(undefined, { pluginId }).send('/plugins/observations', payload);
    assert.equal(status, 201);
    assert.ok(isRecord(body) && typeof body.observationId === 'string');
    return { observationId: body.observationId, pluginId, payload };
  }
  const payload = { ...pointObservation, threadId: pluginId + '.1' };
  const first = await report(payload);
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  const initial = await stream.next();
  assertObservations(initial.observations, [fromAsset, first]);

  const winner = await report({ ...payload, observedAt: '2026-11-29T14:03:27.126Z' });
  const winFrame = await stream.next();
  assert.equal(winFrame.type, 'pictureChange');
  assert.ok(isRecord(winFrame.changed) && Array.isArray(winFrame.changed.observations));
  assert.deepEqual(winFrame.changed.observations.map(stripArea), [winner]);
  assert.deepEqual(winFrame.removed, { observations: [first.observationId] });
  const older = await report(payload);
  const tied = await report(winner.payload);
  const otherThread = await report({ ...payload, threadId: pluginId + '.2' });
  const unthreaded = [await report(pointObservation), await report(pointObservation)];
  // Reading through a later write also checks that the older and tied writes emitted no change.
  for (const record of [otherThread, ...unthreaded]) {
    const frame = await stream.next();
    assert.equal(frame.type, 'pictureChange');
    assert.ok(isRecord(frame.changed) && Array.isArray(frame.changed.observations));
    assert.deepEqual(frame.changed.observations.map(stripArea), [record]);
    assert.deepEqual(frame.removed, {});
  }

  const visible = [fromAsset, winner, otherThread, ...unthreaded];
  const snapshot = (await core.commandInterface.send('/picture')).body;
  assert.ok(isRecord(snapshot));
  const { observations, ...picture } = snapshot;
  assertObservations(observations, visible);
  const fresh = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { observations: streamed, ...frame } = await fresh.next();
  assertObservations(streamed, visible);
  assert.deepEqual(frame, { type: 'picture', ...picture });
  const scoped = await core.liveEvents(t, undefined, { ...gateway, stream: 'picture' });
  assert.deepEqual((await scoped.next()).observations, []);

  const all = [fromAsset, first, winner, older, tied, otherThread, ...unthreaded];
  const events = await core.events(event => event.observationId === all.at(-1)?.observationId && event.kind === 'observation');
  assert.deepEqual(events.filter(event => event.kind === 'observation').map(({ cursor, ...record }) => record),
    all.map(record => ({ type: 'report', kind: 'observation', ...record })));
  assert.deepEqual((await core.commandInterface.send('/observations')).body, all.map(record => record.observationId));
  assert.deepEqual(stripArea((await core.commandInterface.send('/observations/' + older.observationId)).body), older);
});
