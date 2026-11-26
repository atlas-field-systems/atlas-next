import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { startTestCore } from './harness.ts';

test('gateway receives the ID of its durably registered Asset', async t => {
  const core = await startTestCore(t);
  const description = { reports: ['temperature'], commands: [], settings: [] };
  const response = await core.gateway().register({ description });
  assert.equal(response.status, 201);
  const event = JSON.parse((await readFile(core.eventLog, 'utf8')).trim());
  assert.equal(typeof event.assetId, 'string');
  assert.deepEqual(response.body, { assetId: event.assetId });
  assert.deepEqual(event.description, description);
});

test('Core refuses missing and incorrect gateway keys', async t => {
  const core = await startTestCore(t);
  for (const key of [null, 'wrong']) {
    assert.equal((await core.gateway(key).register({})).status, 401);
  }
});
