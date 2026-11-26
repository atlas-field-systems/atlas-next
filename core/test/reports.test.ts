import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from './harness.ts';

test('gateway reports update only the declared Asset capabilities', async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const description = { reports: ['position', 'setting'], settings: ['pause'], commands: [] };
  const { body } = await gateway.register({ description });
  assert.ok(body && typeof body === 'object' && 'assetId' in body);
  const path = '/assets/' + body.assetId + '/reports/';
  const position = { latitude: 45, longitude: -90, altitude: 250, heading: 180 };
  assert.equal((await gateway.call(path + 'position', 'POST', position)).status, 201);
  for (const value of [true, false]) {
    assert.equal((await gateway.call(path + 'setting', 'POST', { name: 'pause', value })).status, 201);
  }
  assert.equal((await gateway.call(path + 'battery', 'POST', { percent: 10 })).status, 400);
  assert.equal((await gateway.call(path + 'setting', 'POST', { name: 'other', value: true })).status, 400);
  const picture = (await gateway.call('/picture', 'GET')).body as {gateways: {gatewayId: string}[]};
  const gatewayId = picture.gateways[0].gatewayId;
  assert.deepEqual(picture, {
    gateways: [{ gatewayId, inContact: true }],
    assets: [{ gatewayId, inContact: null, assetId: body.assetId, description, reports: { position, settings: { pause: false } } }],
  });
});
