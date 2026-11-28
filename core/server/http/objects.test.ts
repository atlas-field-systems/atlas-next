import { protocolVersion } from '@atlas/protocol';
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { isRecord, parseJson, startTestCore } from '../testing/harness.ts';

test('a connected program stores and reads an immutable binary Object', async t => {
  const core = await startTestCore(t);
  function call(method: string, path: string, bytes?: Buffer) {
    return new Promise<{status?: number, body: Buffer}>((resolve, reject) => {
      const req = request(new URL(path, core.url), { method, ca: core.cert,
        headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + core.apiKey } }, async res => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of res) { const data: unknown = chunk; if (Buffer.isBuffer(data)) chunks.push(data); }
          resolve({ status: res.statusCode, body: Buffer.concat(chunks) });
        } catch (error) { reject(error); }
      });
      req.on('error', reject).end(bytes);
    });
  }
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type, ...picture } = await stream.next();
  assert.equal(type, 'picture');
  assert.deepEqual(picture, (await core.commandInterface.send('/picture')).body);
  const bytes = Buffer.from([0, 255, 128]);
  const uploaded = await call('POST', '/objects?name=photo.jpg', bytes);
  assert.equal(uploaded.status, 201);
  const created = parseJson(uploaded.body);
  assert.ok(isRecord(created) && typeof created.objectId === 'string');
  const { objectId } = created;
  const path = '/objects/' + objectId;
  const refused = await call('PUT', path, Buffer.from('replacement'));
  assert.equal(refused.status, 405);
  assert.deepEqual(parseJson(refused.body), { error: 'Method Not Allowed' });
  assert.deepEqual((await call('GET', path + '/file')).body, bytes);
  const event = (await core.events(() => true))[0];
  const { cursor, ...record } = event;
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: { objects: [record] }, removed: {} });
  assert.deepEqual((await core.commandInterface.send(path)).body, record);
  assert.deepEqual((await core.commandInterface.send('/objects')).body, [objectId]);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [record] });
  assert.equal(event.objectId, objectId);
  assert.equal(event.name, 'photo.jpg');
  assert.equal(event.size, 3);
  assert.ok(event.addedBy && event.addedBy !== core.apiKey);
  assert.ok(Number.isFinite(Date.parse(String(event.timestamp))));
  assert.equal((await call("DELETE", path)).status, 204);
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {}, removed: { objects: [objectId] } });
  assert.equal((await call("GET", path)).status, 404);
  assert.equal((await call("DELETE", path)).status, 404);
  assert.deepEqual((await core.commandInterface.send('/objects')).body, []);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [] });
  assert.equal((await call('GET', path + '/file')).status, 404);
  const events = await core.events(event => event.type === 'objectDeleted');
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], event);
  assert.equal(events[1].type, "objectDeleted");
  assert.equal(events[1].objectId, objectId);
});

test('revoking a key cuts off its upload at once and publishes nothing', { timeout: 5000 }, async t => {
  const core = await startTestCore(t);
  const { readdir } = await import('node:fs/promises');
  const { dirname, join } = await import('node:path');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { DatabaseSync } = await import('node:sqlite');
  const { createHash } = await import('node:crypto');
  const dir = join(dirname(core.eventLog), 'objects');
  const upload = request(new URL('/objects?name=sample', core.url), { method: 'POST', ca: core.cert,
    headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + core.apiKey } });
  const result = new Promise<number | undefined>((resolve, reject) => {
    upload.once('response', res => { res.resume(); resolve(res.statusCode); }).once('error', reject);
  });
  try {
    upload.write('first bytes');
    const deadline = Date.now() + 2000;
    while (!(await readdir(dir).catch(() => [])).some(name => name.endsWith('.upload'))) {
      assert.ok(Date.now() < deadline, 'Core started receiving the upload');
      await delay(10);
    }
    const db = new DatabaseSync(join(core.dataDir, 'api-keys.sqlite'));
    try {
      db.prepare('INSERT INTO revoked_config VALUES (?)').run(createHash('sha256').update(core.apiKey).digest('hex'));
    } finally { db.close(); }
    // The upload is never finished: Core must close it on its own.
    await assert.rejects(result);
    while ((await readdir(dir)).length) {
      assert.ok(Date.now() < deadline + 2000, 'Core removed the partial upload');
      await delay(10);
    }
  } finally { upload.destroy(); }
});
