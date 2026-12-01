import { pointObservation } from '../testing/point-observation.ts';
import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { WebSocket } from 'ws';
import { isObservationArea, protocolVersion } from '@atlas/protocol';
import test from 'node:test';
import { isRecord, parseJson, startTestCore } from '../testing/harness.ts';

test('a gateway appends independent Observations with and without an Object', { timeout: 10000 }, async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const registration = await gateway.register({ description: { type: 'quadcopter', reports: ['observation'], commands: [], settings: [] } });
  const asset = registration.body;
  assert.ok(isRecord(asset) && typeof asset.assetId === 'string');
  const path = '/assets/' + asset.assetId + '/reports/observation';
  const seen = { ...pointObservation, description: 'Bridge' };
  const upload = await gateway.send('/objects?name=bridge.json', { bridge: true });
  assert.ok(upload.body && typeof upload.body === 'object' && 'objectId' in upload.body);
  assert.equal((await core.commandInterface.send(path, seen)).status, 403);
  assert.equal((await gateway.send(path, { ...seen, assetId: 'another' })).status, 400);
  const observations = [seen, { ...seen, objectId: upload.body.objectId }];
  const records: { observationId: string; assetId: string; payload: typeof seen }[] = [];
  for (const payload of observations) {
    const result = await gateway.send(path, payload);
    assert.equal(result.status, 201);
    assert.ok(isRecord(result.body) && typeof result.body.observationId === 'string');
    const record: (typeof records)[number] = { observationId: result.body.observationId, assetId: asset.assetId, payload };
    records.push(record);
    const fetched = (await core.commandInterface.send('/observations/' + record.observationId)).body;
    assert.ok(isRecord(fetched) && isObservationArea(fetched.area));
    const { area: _area, ...withoutArea } = fetched;
    assert.deepEqual(withoutArea, record);
  }
  assert.deepEqual((await core.commandInterface.send('/observations')).body, records.map(record => record.observationId));
  const picture = (await core.commandInterface.send('/picture')).body;
  assert.ok(isRecord(picture) && Array.isArray(picture.observations));
  assert.deepEqual(picture.observations.map((row: unknown) => {
    assert.ok(isRecord(row) && isObservationArea(row.area));
    const { area: _area, ...rest } = row;
    return rest;
  }), records);
  assert.equal((await core.commandInterface.send('/observations/missing')).status, 404);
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
    for (const record of records) {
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
      assert.deepEqual(rest, { type: 'report', kind: 'observation', ...record });
    }
  } finally { socket.terminate(); }
});
