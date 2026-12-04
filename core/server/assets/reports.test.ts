import test from 'node:test';
import assert from 'node:assert/strict';
import { startTestCore } from '../testing/harness.ts';

test('availability reports replace the list in the Asset view and preserve it in replay', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', commands: ['move-to', 'takeoff', 'land'], reports: [], settings: [] };
  const initial = ['takeoff'];
  const registration = await gateway.register({ description, availableCommands: initial });
  assert.equal(registration.status, 201);
  assert.ok(registration.body && typeof registration.body === 'object' && 'assetId' in registration.body);
  const { assetId } = registration.body;
  const path = '/assets/' + assetId;
  const report = (availableCommands: string[]) => gateway.send(path + '/reports/commandAvailability', { availableCommands });
  const picture = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.partialDeepStrictEqual(await picture.next(), { type: 'picture', assets: [{ assetId, availableCommands: initial }] });

  assert.equal((await report(['return-home'])).status, 400);
  assert.partialDeepStrictEqual((await core.commandInterface.send(path)).body, { availableCommands: initial });
  const updated = ['land', 'move-to'];
  for (const availableCommands of [updated, []]) {
    assert.equal((await report(availableCommands)).status, 201);
    assert.partialDeepStrictEqual((await core.commandInterface.send(path)).body, { availableCommands });
    assert.partialDeepStrictEqual(await picture.next(), {
      type: 'pictureChange', changed: { assets: [{ assetId, availableCommands }] }
    });
  }

  const events = await core.events(event => event.kind === 'commandAvailability' &&
    JSON.stringify(event.payload) === JSON.stringify({ availableCommands: [] }));
  assert.deepEqual(events.filter(event => event.assetId === assetId).map(({ cursor, ...event }) => event), [
    { type: 'registration', assetId, description, gatewayId: gateway.gatewayId, availableCommands: initial },
    { type: 'report', assetId, kind: 'commandAvailability', payload: { availableCommands: updated } },
    { type: 'report', assetId, kind: 'commandAvailability', payload: { availableCommands: [] } },
  ]);
});

test('gateway reports update only the declared Asset capabilities', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', reports: ['position', 'setting'], settings: ['pause'], commands: [] };
  const { body } = await gateway.register({ description, availableCommands: [] });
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
  const assetRecord = { requestedSettings: [], gatewayId, inContact: null, assetId: body.assetId, description, availableCommands: [],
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

test('camera reports update Picture independently of aircraft heading', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const description = { type: 'quadcopter', reports: ['position', 'camera'], settings: [], commands: [] };
  const registration = await gateway.register({ description, availableCommands: [] });
  assert.equal(registration.status, 201);
  const { body } = registration;
  assert.ok(body && typeof body === 'object' && 'assetId' in body && typeof body.assetId === 'string');
  const path = '/assets/' + body.assetId + '/reports/';
  const position = { latitude: 42, longitude: -73, altitude: 240, heading: 180 };
  assert.equal((await gateway.send(path + 'position', position)).status, 201);
  const wide = { bearing: 80, elevation: -50, fovX: 64, fovY: 42 };
  for (const invalid of [{ bearing: 360 }, { elevation: -91 }, { fovX: 0 }, { fovY: 180 }]) {
    assert.equal((await gateway.send(path + 'camera', { ...wide, ...invalid })).status, 400);
  }

  const picture = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.partialDeepStrictEqual(await picture.next(), { type: 'picture', assets: [{ reports: { position } }] });
  for (const camera of [wide, { bearing: 300, elevation: 5, fovX: 26, fovY: 17 }]) {
    assert.equal((await gateway.send(path + 'camera', camera)).status, 201);
    assert.partialDeepStrictEqual(await picture.next(), { type: 'pictureChange', changed: { assets: [{ reports: { position, camera } }] } });
  }
});
