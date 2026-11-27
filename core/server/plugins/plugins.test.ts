import assert from 'node:assert/strict';
import { on } from 'node:events';
import test from 'node:test';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import { isRecord, parseJson, startTestCore } from '../testing/harness.ts';

test('a Plugin registers its actions, creates a Task and records its own Observation', { timeout: 10000 }, async t => {
  const core = await startTestCore(t, undefined, ['plugin-key']);
  const plugin = core.client('plugin-key');
  const actions = ['inspect-photo'];
  const registration = await plugin.send('/plugins/registrations', { actions });
  assert.equal(registration.status, 201);
  const body = registration.body;
  assert.ok(body && typeof body === 'object' && 'pluginId' in body);
  const { pluginId } = body;
  const gateway = await core.registerGateway();
  const asset = await gateway.register({ description: { type: 'quadcopter', commands: ['land'], reports: [], settings: [] } });
  assert.ok(asset.body && typeof asset.body === 'object' && 'assetId' in asset.body);
  assert.equal((await plugin.send('/tasks', { assetId: asset.body.assetId, command: { name: 'land' } })).status, 201);
  const payload = { description: 'Vehicle', latitude: 42, longitude: -73 };
  assert.equal((await plugin.send('/plugins/observations', payload)).status, 201);
  const socket = new WebSocket(new URL('/events?after=0', core.url).href.replace('https:', 'wss:'), {
    ca: core.cert, headers: { authorization: 'Bearer plugin-key', 'atlas-protocol-version': protocolVersion }
  });
  try {
    const events = on(socket, 'message');
    const next = async () => {
      const event = parseJson(String((await events.next()).value?.[0]));
      assert.ok(isRecord(event));
      return event;
    };
    const { cursor: _first, ...registered } = await next();
    assert.deepEqual(registered, { type: 'pluginRegistration', pluginId, actions });
    let event: Record<string, unknown>;
    do { event = await next(); } while (event.kind !== 'observation');
    const { cursor: _last, ...observed } = event;
    assert.deepEqual(observed, { type: 'report', kind: 'observation', pluginId, payload });
  } finally { socket.terminate(); }
});
