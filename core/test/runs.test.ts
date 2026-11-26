import { protocolVersion } from '@atlas/protocol';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { startTestCore } from './harness.ts';

test('clean stop keeps the logs and the next run starts fresh', async t => {
  const first = await startTestCore(t);
  const registration = { description: { reports: [], commands: [], settings: [] } };
  const previous = await first.gateway().register(registration);
  assert.equal(previous.status, 201);
  await first.close();
  const second = await startTestCore(t, first.dataDir);
  assert.deepEqual(await second.events(), []);
  const picture = (await second.gateway().send('/picture')).body;
  assert.ok(picture && typeof picture === 'object' && 'assets' in picture);
  assert.deepEqual(picture.assets, []);
  const fresh = await second.gateway().register(registration);
  assert.equal(fresh.status, 201);
  assert.notDeepEqual(previous.body, fresh.body);
  assert.deepEqual(previous.body, { assetId: (await readFile(first.eventLog, 'utf8')).split('\n').filter(Boolean).map(line => JSON.parse(line)).find(event => event.type === 'registration')?.assetId });
  assert.match(await readFile(join(dirname(first.eventLog), 'diagnostic.log'), 'utf8'), /stopped/);
});

test('the configured gateway contact timeout applies after restart', async t => {
  const first = await startTestCore(t, undefined, [], 50);
  await first.close();
  const second = await startTestCore(t, first.dataDir);
  await second.gateway().register({ description: { reports: [], commands: [], settings: [] } });
  await new Promise(resolve => setTimeout(resolve, 150));
  const picture = (await second.commandInterface.send('/picture')).body;
  assert.ok(picture && typeof picture === 'object' && 'gateways' in picture && Array.isArray(picture.gateways));
  assert.equal(picture.gateways[0]?.inContact, false);
});

test('clean stop disconnects live event subscribers', async t => {
  const core = await startTestCore(t);
  const socket = new WebSocket(new URL('/events', core.url), { ca: core.cert, headers: {
    authorization: 'Bearer ' + core.apiKey, 'atlas-protocol-version': protocolVersion
  } });
  try {
    await once(socket, 'open');
    const disconnected = once(socket, 'close', { signal: AbortSignal.timeout(2000) });
    await Promise.all([core.close(), disconnected]);
  } finally { socket.terminate(); }
});
