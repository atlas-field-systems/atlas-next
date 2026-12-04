import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createTestDirectory, startTestCore } from './testing/harness.ts';

const registration = {
  description: { type: 'quadcopter', reports: [], commands: ['land'], settings: [] },
  availableCommands: ['land']
};

async function issueIds(core: Awaited<ReturnType<typeof startTestCore>>, number: number) {
  const gateway = await core.registerGateway();
  const assetId = 'A' + number;
  assert.deepEqual(await gateway.register(registration), { status: 201, body: { assetId } });
  assert.deepEqual(await gateway.register({ assetId }), { status: 200, body: { assetId } });
  const command = { name: 'land' };
  assert.deepEqual(await core.client().send('/tasks', { assetId, command }), {
    status: 201, body: { assetId, command, taskId: 'T' + number, state: 'pending' }
  });
  assert.deepEqual(await core.client().send('/objects?name=sample', 'data'), {
    status: 201, body: { objectId: 'O' + number }
  });
  assert.deepEqual(await core.client().send('/plugins/registrations', { actions: [] }), {
    status: 201, body: { pluginId: 'P' + number }
  });
}

test('each ID kind advances across Runs and an older database restore', async t => {
  const first = await startTestCore(t);
  await issueIds(first, 1);
  await first.close();
  const database = join(first.dataDir, 'api-keys.sqlite');
  const backup = await readFile(database);

  const second = await startTestCore(t, first.dataDir);
  await issueIds(second, 2);
  await second.close();
  await writeFile(database, backup);

  const restored = await startTestCore(t, first.dataDir);
  assert.partialDeepStrictEqual((await restored.client().send('/picture')).body,
    { assets: [], tasks: [], objects: [] });
  await issueIds(restored, 3);
});

test('an Admin floor advances fresh counters and Core refuses to wrap a full counter', async t => {
  const first = await startTestCore(t);
  await first.close();
  const settings = join(first.dataDir, 'settings.json');
  const max = 999_999_999_999_999;
  const floors = { A: max - 1, T: 41, O: 99, P: 150 };
  await writeFile(settings, JSON.stringify({ idCounterFloors: floors }));
  const restored = await startTestCore(t, first.dataDir);
  const gateway = await restored.registerGateway();
  const assetId = 'A' + max;
  assert.deepEqual(await gateway.register(registration), { status: 201, body: { assetId } });
  assert.equal((await gateway.register(registration)).status, 409);
  assert.deepEqual(await restored.client().send('/assets'), { status: 200, body: [assetId] });
  assert.partialDeepStrictEqual(await restored.client().send('/tasks', { assetId, command: { name: 'land' } }),
    { status: 201, body: { taskId: 'T42' } });
  assert.deepEqual(await restored.client().send('/objects?name=sample', 'data'), { status: 201, body: { objectId: 'O100' } });
  assert.deepEqual(await restored.client().send('/plugins/registrations', { actions: [] }), { status: 201, body: { pluginId: 'P151' } });
  await restored.close();

  await writeFile(settings, JSON.stringify({ idCounterFloors: { A: 1, P: 1 } }));
  const next = await startTestCore(t, first.dataDir);
  assert.equal((await (await next.registerGateway()).register(registration)).status, 409);
  assert.deepEqual(await next.client().send('/plugins/registrations', { actions: [] }), { status: 201, body: { pluginId: 'P152' } });
});

test('Core refuses to start with invalid ID counter floors', async t => {
  const dataDir = await createTestDirectory('atlas-invalid-floors-');
  const settings = join(dataDir, 'settings.json');
  for (const floors of [null, [], { A: 1.5 }, { T: -1 }, { X: 1 }, { O: 1_000_000_000_000_000 }, { P: '1' }]) {
    await writeFile(settings, JSON.stringify({ idCounterFloors: floors }));
    await assert.rejects(startTestCore(t, dataDir), /idCounterFloors/, JSON.stringify(floors));
  }
});
