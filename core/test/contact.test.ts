import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestCore } from './harness.ts';

test('gateway silence overrides Fieldlink contact until the gateway returns', async t => {
  const core = await startTestCore(t, undefined, [], 150);
  const gateway = core.gateway();
  for (const inContact of [true, false]) {
    const { body } = await gateway.register({ description: { reports: [], commands: [], settings: [] } });
    assert.ok(body && typeof body === 'object' && 'assetId' in body);
    assert.equal((await gateway.send('/assets/' + body.assetId + '/reports/contact', { inContact })).status, 201);
  }
  async function check(gatewayContact: boolean, expected: boolean[]) {
    const result = await core.commandInterface.send('/picture');
    const picture = result.body as { gateways: {gatewayId: string; inContact: boolean}[];
      assets: {gatewayId: string; inContact: boolean}[] };
    assert.equal(picture.gateways.length, 1);
    assert.equal(picture.gateways[0].inContact, gatewayContact);
    assert.deepEqual(picture.assets.map(asset => asset.inContact), expected);
    assert.ok(picture.assets.every(asset => asset.gatewayId === picture.gateways[0].gatewayId));
  }
  await check(true, [true, false]);
  assert.deepEqual((await core.events()).filter(event => event.type === 'gatewayContact').map(event => event.inContact), [true]);
  await delay(250);
  await check(false, [false, false]);
  await gateway.send('/picture');
  await check(true, [true, false]);
});
