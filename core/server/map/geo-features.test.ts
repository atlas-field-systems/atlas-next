import assert from 'node:assert/strict';
import { request } from 'node:https';
import test from 'node:test';
import { protocolVersion } from '@atlas/protocol';
import { isRecord, parseJson, startTestCore } from '../testing/harness.ts';

test('clients and gateways share geo features and preserve each change in order', async t => {
  const client = 'client';
  const core = await startTestCore(t, undefined, [client]);
  function call(key: string, method: string, path: string, geometry?: unknown) {
    return new Promise<{ status?: number, body: string }>((resolve, reject) => {
      const req = request(new URL(path, core.url), { method, ca: core.cert,
        headers: { authorization: 'Bearer ' + key, 'atlas-protocol-version': protocolVersion } }, res => {
        let body = '';
        res.setEncoding('utf8').on('data', chunk => { body += chunk; }).on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, body }));
      });
      req.on('error', reject).end(JSON.stringify(geometry));
    });
  }
  const point = { kind: 'point', vertices: [{ latitude: 30, longitude: 50 }] };
  const line = { kind: 'line', vertices: [...point.vertices, { latitude: 31, longitude: 50 }] };
  const expected: object[] = [];
  for (const [creator, editor] of [[core.apiKey, client], [client, core.apiKey]]) {
    const created = await call(creator, 'POST', '/geo-features', point);
    assert.equal(created.status, 201);
    const body = parseJson(created.body);
    assert.ok(isRecord(body) && typeof body.featureId === 'string');
    const { featureId } = body;
    const path = '/geo-features/' + featureId;
    assert.equal((await call(editor, 'PUT', path, null)).status, 400);
    assert.deepEqual(await call(editor, 'PUT', path, line), { status: 204, body: '' });
    const current = { type: 'geoFeature', featureId, geometry: line };
    assert.deepEqual((await core.commandInterface.send(path)).body, current);
    assert.deepEqual((await core.commandInterface.send('/geo-features')).body, [featureId]);
    assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { geoFeatures: [current] });
    assert.deepEqual(await call(creator, 'DELETE', path), { status: 204, body: '' });
    assert.equal((await call(editor, 'PUT', path, point)).status, 404);
    assert.deepEqual((await core.commandInterface.send('/geo-features')).body, []);
    assert.equal((await core.commandInterface.send(path)).status, 404);
    expected.push(...[point, line, null].map(geometry => ({ type: 'geoFeature', featureId, geometry })));
  }
  // A later registration marks the end of the changes, including any stray event from the rejected PUT.
  assert.equal((await core.gateway().register({ description: { commands: [], reports: [], settings: [] } })).status, 201);
  const events = await core.events(event => event.type === 'registration');
  assert.deepEqual(events.slice(0, -1).map(({ cursor, ...event }) => event), expected);
});
