import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { ClientRequest } from 'node:http';
import { request } from 'node:https';
import test from 'node:test';
import { protocolVersion } from '@atlas/protocol';
import { parseJson, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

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
  const line = { name: 'Meadow boundary', kind: 'line', vertices: [...point.vertices, { latitude: 31, longitude: 50 }] };
  assert.equal((await call(client, 'POST', '/geo-features', { ...point, vertices: line.vertices })).status, 400);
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
  await core.registerGateway();
  const events = await core.events(event => event.type === 'gatewayRegistration');
  assert.deepEqual(events.slice(0, -1).map(({ cursor, ...event }) => event), expected);
});

test('a geo feature edit that finishes after deletion cannot restore it', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const client = core.commandInterface;
  const point = { kind: 'point', vertices: [{ latitude: 30, longitude: 50 }] };
  const line = { kind: 'line', vertices: [...point.vertices, { latitude: 31, longitude: 50 }] };
  const created = await client.send('/geo-features', point);
  assert.equal(created.status, 201);
  assert.ok(isRecord(created.body) && typeof created.body.featureId === 'string');
  const { featureId } = created.body;
  const path = '/geo-features/' + featureId;
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.partialDeepStrictEqual(await stream.next(), { type: 'picture', geoFeatures: [{ type: 'geoFeature', featureId, geometry: point }] });

  const endpoint = new URL(path, core.url);
  const headers = { authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion };
  function responseStatus(req: ClientRequest) {
    return new Promise<number | undefined>((resolve, reject) => {
      req.once('response', res => { res.resume(); resolve(res.statusCode); }).once('error', reject);
    });
  }
  const encoded = JSON.stringify(line);
  const edit = request(endpoint, { method: 'PUT', ca: core.cert, signal: t.signal,
    headers: { ...headers, expect: '100-continue', 'content-length': Buffer.byteLength(encoded) } });
  const edited = responseStatus(edit);
  try {
    // Start the PUT before the DELETE and hold its body open until deletion is visible.
    const ready = once(edit, 'continue');
    edit.flushHeaders();
    await Promise.race([ready, edited.then(status => assert.fail('PUT replied before receiving its body: ' + status))]);
    edit.write(encoded.slice(0, 5));
    const remove = request(endpoint, { method: 'DELETE', ca: core.cert, signal: t.signal, headers });
    const removed = responseStatus(remove);
    remove.end();
    assert.equal(await removed, 204);
    assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {}, removed: { geoFeatures: [featureId] } });
    edit.end(encoded.slice(5));
    assert.equal(await edited, 404);
  } finally { edit.destroy(); }

  assert.equal((await client.send(path)).status, 404);
  assert.deepEqual((await client.send('/geo-features')).body, []);
  const marker = await core.registerGateway();
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {
    gateways: [{ gatewayId: marker.gatewayId, inContact: true }]
  }, removed: {} });
  const events = await core.events(event => event.type === 'gatewayRegistration' && event.gatewayId === marker.gatewayId);
  assert.deepEqual(events.filter(event => event.featureId === featureId).map(event => event.geometry), [point, null]);
});
