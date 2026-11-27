import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from '../testing/harness.ts';

const registration = { description: { reports: [], commands: [], settings: [] } };

test('Core refuses a gateway using a different Protocol version', async t => {
  const core = await startTestCore(t);
  const response = await core.gateway(core.apiKey, '0.0.0').register(registration);
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Program Protocol version mismatch/);
});

test('Core refuses a mismatched Asset through a matching gateway', async t => {
  const core = await startTestCore(t);
  const response = await core.gateway().register(registration, '0.0.0');
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Asset Protocol version mismatch/);
});
