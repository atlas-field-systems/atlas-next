import assert from 'node:assert/strict';
import test from 'node:test';
import { startTestCore } from '../testing/harness.ts';

const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] } };

test('Core refuses a gateway using a different Protocol version', async t => {
  const core = await startTestCore(t);
  const response = await core.client(core.apiKey, { programVersion: '0.0.0' }).register(registration);
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Program Protocol version mismatch/);
});

test('Core refuses a mismatched Asset through a matching gateway', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const response = await gateway.register(registration, '0.0.0');
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Asset Protocol version mismatch/);
});
