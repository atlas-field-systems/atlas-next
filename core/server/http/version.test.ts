import { protocolVersion } from '@atlas/protocol';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { OutgoingHttpHeaders } from 'node:http';
import { request } from 'node:https';
import { join } from 'node:path';
import test from 'node:test';
import { startCore } from '../index.ts';
import { eventLogEntries, parseJson, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };

test('Core refuses a gateway using the previous Protocol version', async t => {
  const core = await startTestCore(t);
  const response = await core.client(core.apiKey, { programVersion: '0.0.2' }).register(registration);
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Program Protocol version mismatch/);
});

test('Core refuses a mismatched Asset through a matching gateway', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const response = await gateway.register(registration, '0.0.0');
  assert.equal(response.status, 409);
  assert.match(JSON.stringify(response.body), /Asset Protocol version mismatch/);
  assert.deepEqual(await core.client().register(registration, '0.0.0'), response);
  assert.equal((await core.client().register(registration)).status, 403);
  assert.equal((await core.client(core.apiKey, { gatewayId: 'unknown' }).register(registration, '0.0.0')).status, 404);
});

test('Core refuses a mismatched Asset even when its registration has a receipt', async t => {
  const core = await startTestCore(t);
  const gateway = await core.registerGateway();
  const register = (key: string, version = protocolVersion) =>
    gateway.call('/registrations', 'POST', registration, version, key);

  const original = await register('original');
  assert.equal(original.status, 201);
  const mismatch = await register('unused', '0.0.0');
  assert.equal(mismatch.status, 409);
  assert.deepEqual(await register('original', '0.0.0'), mismatch);
  assert.deepEqual(await register('original'), original);
  const marker = await register('marker');
  assert.equal(marker.status, 201);
  assert.ok(isRecord(marker.body));
  const markerId = marker.body.assetId;
  const events = await core.events(event => event.type === 'registration' && event.assetId === markerId);
  assert.equal(events.filter(event => event.type === 'registration').length, 2);
});

test('Core checks the Asset version before sharing an in-flight registration', { timeout: 5000 }, async t => {
  const fixtures = await startTestCore(t);
  await fixtures.close();
  const { apiKey, cert, dataDir } = fixtures;
  const server = await startCore({ dataDir, apiKeys: [apiKey], host: '127.0.0.1', port: 0, mapDataSources: false,
    tls: { cert, key: await readFile(join(dataDir, 'key.pem')) } });
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>(resolve => server.close(() => resolve()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const url = new URL('https://127.0.0.1:' + address.port);

  function post(path: string, headers: OutgoingHttpHeaders = {}, body?: string, hold = false) {
    const req = request(new URL(path, url), { method: 'POST', ca: cert, headers: {
      authorization: 'Bearer ' + apiKey, 'atlas-protocol-version': protocolVersion, ...headers
    } });
    const result = new Promise<{ status: number | undefined; body: unknown }>((resolve, reject) => {
      req.once('error', reject).once('response', async res => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of res) if (Buffer.isBuffer(chunk)) chunks.push(chunk);
          resolve({ status: res.statusCode, body: parseJson(Buffer.concat(chunks)) });
        } catch (error) { reject(error); }
      });
    });
    if (hold) req.flushHeaders();
    else req.end(body);
    return { req, result };
  }

  const gateway = await post('/gateways/registrations').result;
  assert.equal(gateway.status, 201);
  assert.ok(isRecord(gateway.body) && typeof gateway.body.gatewayId === 'string');
  const body = JSON.stringify(registration);
  const headers = { 'atlas-gateway-id': gateway.body.gatewayId, 'content-length': Buffer.byteLength(body) };
  const register = (key: string, version: string, hold = false) =>
    post('/registrations', { ...headers, 'idempotency-key': key, 'atlas-asset-protocol-version': version }, body, hold);

  const originalArrived = once(server, 'request');
  const original = register('original', protocolVersion, true);
  try {
    await originalArrived;
    const mismatchArrived = once(server, 'request');
    const mismatch = register('original', '0.0.0');
    await mismatchArrived;
    const duplicateArrived = once(server, 'request');
    const duplicate = register('original', protocolVersion);
    await duplicateArrived;
    // Core has received all the headers while the original body is still pending.
    original.req.end(body);
    const [accepted, refused, replay] = await Promise.all([original.result, mismatch.result, duplicate.result]);
    assert.equal(accepted.status, 201);
    assert.equal(refused.status, 409);
    assert.match(JSON.stringify(refused.body), /Asset Protocol version mismatch/);
    assert.deepEqual(replay, accepted);
  } finally { original.req.destroy(); }

  const marker = await register('marker', protocolVersion).result;
  assert.equal(marker.status, 201);
  assert.ok(isRecord(marker.body));
  const markerId = marker.body.assetId;
  const events = await eventLogEntries(url, cert, apiKey, event => event.type === 'registration' && event.assetId === markerId);
  assert.equal(events.filter(event => event.type === 'registration').length, 2);
});
