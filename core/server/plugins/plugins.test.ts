import { pointObservation } from '../testing/point-observation.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { isObservationArea } from '@atlas/protocol';
import { isRecord, startTestCore } from '../testing/harness.ts';

function stripArea(row: unknown) {
  assert.ok(isRecord(row) && isObservationArea(row.area));
  const { area: _area, ...rest } = row;
  return rest;
}

type TestCore = Awaited<ReturnType<typeof startTestCore>>;

const registrationPath = '/plugins/registrations';
const observationPath = '/plugins/observations';
const point = { ...pointObservation, detectedKind: 'vehicle', description: 'Vehicle' };

function postAsPlugin(core: TestCore, key: string | null, pluginId: string, path: string, payload: unknown) {
  return core.client(key, { pluginId }).send(path, payload);
}

async function registerPlugin(core: TestCore, key: string | null, actions: string[]) {
  const registration = await core.client(key).send(registrationPath, { actions });
  assert.equal(registration.status, 201);
  assert.ok(isRecord(registration.body) && typeof registration.body.pluginId === 'string');
  return registration.body.pluginId;
}

test('a Plugin creates a Task and its Object-linked Observation reaches the shared picture', { timeout: 10000 }, async t => {
  const core = await startTestCore(t, undefined, ['plugin-key']);
  const key = 'plugin-key';
  const plugin = core.client(key);
  const actions = ['inspect-photo'];
  const pluginId = await registerPlugin(core, key, actions);
  const gateway = await core.registerGateway();
  const asset = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: ['observation'], settings: [] } });
  assert.ok(isRecord(asset.body) && typeof asset.body.assetId === 'string');
  const { assetId } = asset.body;
  assert.equal((await plugin.send('/tasks', { assetId, command: { name: 'land' } })).status, 201);
  const upload = await postAsPlugin(core, key, pluginId, '/objects?name=vehicle.json', { vehicle: true });
  assert.equal(upload.status, 201);
  assert.ok(isRecord(upload.body) && typeof upload.body.objectId === 'string');
  assert.partialDeepStrictEqual((await core.commandInterface.send('/objects/' + upload.body.objectId)).body,
    { addedBy: pluginId });

  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.partialDeepStrictEqual(await stream.next(), { type: 'picture', observations: [] });
  const payload = { ...point, objectId: upload.body.objectId };
  const failAppend = t.mock.method(fs, 'appendFileSync', () => { throw new Error('Injected append failure'); });
  syncBuiltinESMExports();
  try {
    assert.equal((await postAsPlugin(core, key, pluginId, observationPath, payload)).status, 500);
  } finally {
    failAppend.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual((await core.commandInterface.send('/observations')).body, []);

  const pluginReport = await postAsPlugin(core, key, pluginId, observationPath, payload);
  assert.equal(pluginReport.status, 201);
  assert.ok(isRecord(pluginReport.body) && typeof pluginReport.body.observationId === 'string');
  const pluginRecord = { observationId: pluginReport.body.observationId, pluginId, payload };

  const assetPayload = { ...point, description: 'Road' };
  const assetReport = await gateway.send('/assets/' + assetId + '/reports/observation', assetPayload);
  assert.equal(assetReport.status, 201);
  assert.ok(isRecord(assetReport.body) && typeof assetReport.body.observationId === 'string');
  const assetRecord = { observationId: assetReport.body.observationId, assetId, payload: assetPayload };
  const records = [pluginRecord, assetRecord];

  const fetched = await core.commandInterface.send('/observations/' + pluginRecord.observationId);
  assert.equal(fetched.status, 200);
  assert.deepEqual(stripArea(fetched.body), pluginRecord);
  assert.deepEqual((await core.commandInterface.send('/observations')).body, records.map(record => record.observationId));
  const picture = (await core.commandInterface.send('/picture')).body;
  assert.ok(isRecord(picture) && Array.isArray(picture.observations));
  assert.deepEqual(picture.observations.map(stripArea), records);

  // Read through the later Asset Observation so a missing Plugin delta fails without waiting for it.
  const deltas: unknown[] = [];
  while (!deltas.some(record => isRecord(record) && record.observationId === assetRecord.observationId)) {
    const frame = await stream.next();
    assert.equal(frame.type, 'pictureChange');
    if (isRecord(frame.changed) && Array.isArray(frame.changed.observations)) {
      const observations: unknown[] = frame.changed.observations;
      deltas.push(...observations);
    }
  }
  assert.deepEqual(deltas.map(stripArea), records);
  const replay = await core.events(event => event.observationId === assetRecord.observationId);
  assert.deepEqual(replay.filter(event => event.type === 'pluginRegistration' || event.kind === 'observation')
    .map(({ cursor: _cursor, ...event }) => event), [
      { type: 'pluginRegistration', pluginId, actions },
      { type: 'report', kind: 'observation', ...pluginRecord },
      { type: 'report', kind: 'observation', ...assetRecord }
    ]);
});

for (const open of [false, true]) {
  test(open ? 'Plugins have distinct makers in an open Run' : 'Plugins sharing a key have distinct makers', async t => {
    const initial = await startTestCore(t, undefined, ['rollover-key']);
    let core = initial;
    if (open) {
      const previousId = await registerPlugin(initial, initial.apiKey, ['previous']);
      await writeFile(join(initial.dataDir, 'settings.json'), JSON.stringify({ open: true }));
      await initial.close();
      core = await startTestCore(t, initial.dataDir);
      assert.equal((await postAsPlugin(core, null, previousId, observationPath, point)).status, 404);
      assert.equal((await postAsPlugin(core, null, previousId, '/objects?name=stale', 'example')).status, 404);
    }

    const key = open ? null : core.apiKey;
    const first = await registerPlugin(core, key, ['first']);
    const second = await registerPlugin(core, key, ['second']);
    assert.notEqual(first, second);

    const presentedKey = open ? null : 'rollover-key';
    const rePresented = await postAsPlugin(core, presentedKey, first, registrationPath, { actions: ['updated'] });
    assert.deepEqual(rePresented, { status: 201, body: { pluginId: first } });
    assert.equal((await core.client(key).send(observationPath, point)).status, 403);
    assert.equal((await postAsPlugin(core, key, 'unknown', observationPath, point)).status, 404);
    assert.equal((await postAsPlugin(core, key, 'unknown', registrationPath, { actions: [] })).status, 404);
    assert.equal((await postAsPlugin(core, key, first, observationPath, { ...point, pluginId: second })).status, 400);
    if (!open) assert.equal((await postAsPlugin(core, null, first, observationPath, point)).status, 401);

    for (const pluginId of [first, second]) {
      const observed = await postAsPlugin(core, presentedKey, pluginId, observationPath, point);
      assert.equal(observed.status, 201);
      assert.ok(isRecord(observed.body) && typeof observed.body.observationId === 'string');
      const { observationId } = observed.body;
      assert.deepEqual(stripArea((await core.commandInterface.send('/observations/' + observationId)).body),
        { observationId, pluginId, payload: point });
    }
    const listed = (await core.commandInterface.send('/observations')).body;
    assert.ok(Array.isArray(listed));
    assert.equal(new Set(listed).size, 2);
  });
}
