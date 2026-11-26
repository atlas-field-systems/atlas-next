import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { WebSocket } from 'ws';
import { protocolVersion } from '@atlas/protocol';
import test from 'node:test';
import { isRecord, parseJson, startTestCore } from './harness.ts';

test('a gateway appends independent Observations with and without an Object', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = core.gateway();
  const registration = await gateway.register({ description: { reports: ['observation'], commands: [], settings: [] } });
  const asset = registration.body;
  assert.ok(asset && typeof asset === 'object' && 'assetId' in asset);
  const path = '/assets/' + asset.assetId + '/reports/observation';
  const seen = { description: 'Bridge', latitude: 42, longitude: -73 };
  const upload = await gateway.send('/objects?name=bridge.json', { bridge: true });
  assert.ok(upload.body && typeof upload.body === 'object' && 'objectId' in upload.body);
  assert.equal((await core.commandInterface.send(path, seen)).status, 403);
  assert.equal((await gateway.send(path, { ...seen, assetId: 'another' })).status, 400);
  const observations = [seen, { ...seen, objectId: upload.body.objectId }];
  for (const observation of observations) {
    assert.equal((await gateway.send(path, observation)).status, 201);
  }
  for (const method of ['PUT', 'DELETE']) {
    assert.equal((await gateway.call(path, method)).status, 404);
  }
  const url = new URL('/events?after=0', core.url);
  url.protocol = 'wss:';
  const socket = new WebSocket(url, { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  try {
    const messages = on(socket, 'message');
    await once(socket, 'open');
    for (const payload of observations) {
      let event: Record<string, unknown>;
      do {
        const { value } = await messages.next();
        assert.ok(value);
        const parsed = parseJson(String(value[0]));
        assert.ok(isRecord(parsed));
        event = parsed;
      } while (event.kind !== 'observation');
      const { cursor, ...rest } = event;
      assert.equal(typeof cursor, 'string');
      assert.deepEqual(rest, { type: 'report', kind: 'observation', assetId: asset.assetId, payload });
    }
  } finally { socket.terminate(); }
});
