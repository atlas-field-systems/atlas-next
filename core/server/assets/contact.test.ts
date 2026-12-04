import assert from 'node:assert/strict';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { startTestCore } from '../testing/harness.ts';

test('gateway silence overrides Fieldlink contact until the gateway returns', async t => {
  const core = await startTestCore(t, undefined, [], 150);
  const gateway = await core.registerGateway();
  for (const inContact of [true, false]) {
    const { body } = await gateway.register({ description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] });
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
  assert.deepEqual((await core.events(event => event.type === 'gatewayContact')).filter(event => event.type === 'gatewayContact').map(event => event.inContact), [true]);
  await delay(250);
  await check(false, [false, false]);
  const returning = await core.liveEvents(t, undefined, gateway);
  returning.socket.terminate();
  await check(true, [true, false]);
});

test('Core logs a failed contact timeout append and continues serving', async t => {
  const core = await startTestCore(t, undefined, [], 200);
  await core.registerGateway();
  const append = fs.appendFileSync;
  const fault = t.mock.method(fs, 'appendFileSync', (file: fs.PathOrFileDescriptor, bytes: Uint8Array | string) => {
    if (typeof file === 'number') throw new Error('injected write failure');
    append(file, bytes);
  });
  syncBuiltinESMExports();
  try {
    await delay(400);
    assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { gateways: [{ inContact: true }] });
  } finally {
    fault.mock.restore();
    syncBuiltinESMExports();
  }
  await delay(300);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { gateways: [{ inContact: false }] });
  assert.match(await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8'), /contact timeout.*injected write failure/);
});

test('WebSocket heartbeats keep only the identified gateway in contact', { timeout: 5000 }, async t => {
  const core = await startTestCore(t, undefined, [], 600);
  const connected = await core.registerGateway();
  await core.liveEvents(t, undefined, connected);
  const silent = await core.registerGateway();
  await core.liveEvents(t);
  await core.events(event => event.type === 'gatewayContact' && event.gatewayId === silent.gatewayId && event.inContact === false);
  assert.deepEqual((await core.commandInterface.send('/gateways/' + silent.gatewayId)).body,
    { gatewayId: silent.gatewayId, inContact: false });
  assert.deepEqual((await core.commandInterface.send('/gateways/' + connected.gatewayId)).body,
    { gatewayId: connected.gatewayId, inContact: true });
});
