import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { protocolVersion } from '@atlas/protocol';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import assert from 'node:assert/strict';
import { readFile, rename } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { parseJson, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

test('clean stop keeps the logs and the next run starts fresh', async t => {
  const first = await startTestCore(t);
  // Writes follow the open descriptor even when the log moves.
  await rename(first.eventLog, first.eventLog + '.open');
  const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };
  const firstGateway = await first.registerGateway();
  const previous = await firstGateway.register(registration);
  assert.equal(previous.status, 201);
  await first.close();
  assert.match(await readFile(first.eventLog + '.open', 'utf8'), /"type":"registration"/);
  await rename(first.eventLog + '.open', first.eventLog);
  const second = await startTestCore(t, first.dataDir);
  const picture = (await second.client().send('/picture')).body;
  assert.ok(picture && typeof picture === 'object' && 'assets' in picture);
  assert.deepEqual(picture.assets, []);
  assert.deepEqual(await second.client(second.apiKey, firstGateway).call('/gateways/registrations', 'POST'),
    { status: 404, body: { error: 'Unknown gateway' } });
  const secondGateway = await second.registerGateway();
  const fresh = await secondGateway.register(registration);
  assert.equal(fresh.status, 201);
  assert.notDeepEqual(previous.body, fresh.body);
  const event = (await second.events(event => event.type === 'registration')).at(-1);
  assert.deepEqual({ assetId: event?.assetId }, fresh.body);
  const logged = (await readFile(first.eventLog, 'utf8')).split('\n').filter(Boolean).map(parseJson);
  const logEntry = logged.find(entry => isRecord(entry) && entry.type === 'registration');
  assert.deepEqual(previous.body, { assetId: isRecord(logEntry) ? logEntry.assetId : undefined });
  assert.match(await readFile(join(dirname(first.eventLog), 'diagnostic.log'), 'utf8'), /stopped/);
});

test('the configured gateway contact timeout applies after restart', async t => {
  const first = await startTestCore(t, undefined, [], 50);
  await first.close();
  const second = await startTestCore(t, first.dataDir);
  await second.registerGateway();
  await new Promise(resolve => setTimeout(resolve, 150));
  const picture = (await second.commandInterface.send('/picture')).body;
  assert.partialDeepStrictEqual(picture, { gateways: [{ inContact: false }] });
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

test('a partial append preserves committed lines and the next registration succeeds', async t => {
  const core = await startTestCore(t);
  const registration = { description: { type: 'quadcopter', reports: [], commands: [], settings: [] }, availableCommands: [] };
  const gateway = await core.registerGateway();
  assert.equal((await gateway.register(registration)).status, 201);
  const committed = await readFile(core.eventLog);
  const append = fs.appendFileSync;
  const fault = t.mock.method(fs, 'appendFileSync', (file: fs.PathOrFileDescriptor) => {
    append(file, '{"partial"');
    throw new Error('injected write failure');
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await gateway.register(registration)).status, 500);
  } finally {
    fault.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await readFile(core.eventLog), committed);
  const next = await gateway.register(registration);
  assert.equal(next.status, 201);
  const asset = next.body;
  assert.ok(isRecord(asset));
  assert.equal(asset.assetId, 'A3');
  assert.equal((await core.events(event => event.assetId === asset.assetId)).filter(event => event.type === 'registration').length, 2);
});

test('Core stops the run when rolling back an append fails', async t => {
  const core = await startTestCore(t);
  const append = fs.appendFileSync;
  const write = t.mock.method(fs, 'appendFileSync', (file: fs.PathOrFileDescriptor) => {
    if (typeof file !== 'number') throw new Error('diagnostic log unavailable');
    append(file, '{');
    throw new Error('injected write failure');
  });
  const truncate = t.mock.method(fs, 'ftruncateSync', () => { throw new Error('injected truncate failure'); });
  syncBuiltinESMExports();
  const previousExitCode = process.exitCode;
  try {
    await assert.rejects(core.client().call('/gateways/registrations', 'POST'), { code: 'ECONNRESET' });
    await assert.rejects(core.client().send('/picture'), { code: 'ECONNREFUSED' });
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = previousExitCode;
    write.mock.restore();
    truncate.mock.restore();
    syncBuiltinESMExports();
  }
});

test('Core starts when the API key watcher is unavailable', async t => {
  const fault = t.mock.method(fs, 'watch', () => { throw new Error('watch limit reached'); });
  syncBuiltinESMExports();
  try {
    const core = await startTestCore(t);
    assert.equal((await core.client().send('/picture')).status, 200);
  } finally {
    fault.mock.restore();
    syncBuiltinESMExports();
  }
});

test('a late append reports a closed log before attempting I/O', async t => {
  const core = await startTestCore(t);
  const { createEventLogStore } = await import('./event-log-store.ts');
  const log = createEventLogStore({ path: join(dirname(core.eventLog), 'late-append.log'), stop: assert.fail });
  log.close();
  assert.throws(() => log.append({}), /Event log is closed/);
});
