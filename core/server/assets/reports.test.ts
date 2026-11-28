import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';

test('gateway reports update only the declared Asset capabilities', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', reports: ['position', 'setting'], settings: ['pause'], commands: [] };
  const { body } = await gateway.register({ description });
  assert.ok(body && typeof body === 'object' && 'assetId' in body && typeof body.assetId === 'string');
  const path = '/assets/' + body.assetId + '/reports/';
  const position = { latitude: 45, longitude: -90, altitude: 250, heading: 180 };
  assert.equal((await gateway.call(path + 'position', 'POST', position)).status, 201);
  for (const heading of [-0.001, 360, 360.001]) {
    assert.equal((await gateway.call(path + 'position', 'POST', { ...position, heading })).status, 400);
  }
  assert.equal((await gateway.call(path + 'contact', 'POST', {})).status, 400);
  for (const value of [true, false]) {
    assert.equal((await gateway.call(path + 'setting', 'POST', { name: 'pause', value })).status, 201);
  }
  assert.equal((await gateway.call(path + 'battery', 'POST', { percent: 10 })).status, 400);
  assert.equal((await gateway.call(path + 'setting', 'POST', { name: 'other', value: true })).status, 400);
  const picture = (await gateway.call('/picture', 'GET')).body as {gateways: {gatewayId: string}[]};
  const gatewayId = picture.gateways[0].gatewayId;
  const gatewayRecord = { gatewayId, inContact: true };
  const assetRecord = { requestedSettings: [], gatewayId, inContact: null, assetId: body.assetId, description,
    reports: { position, settings: { pause: false } } };
  assert.partialDeepStrictEqual(picture, { gateways: [gatewayRecord], assets: [assetRecord] });
  for (const [path, id, expected] of [
    ['/gateways', gatewayId, gatewayRecord], ['/assets', body.assetId, assetRecord]
  ] as const) {
    const list = await core.commandInterface.send(path);
    assert.equal(list.status, 200);
    const detail = await core.commandInterface.send(path + '/' + id);
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body, expected);
    assert.deepEqual(list.body, [id]);
    assert.equal((await core.commandInterface.send(path + '/unknown')).status, 404);
  }
});
