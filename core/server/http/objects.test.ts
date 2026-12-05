import { protocolVersion, validate } from '@atlas/protocol';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readFile } from 'node:fs/promises';
import { request } from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join } from 'node:path';
import { parseJson, startTestCore } from '../testing/harness.ts';
import { isRecord } from '../../../shared/record.ts';

function callObject(core: Pick<Awaited<ReturnType<typeof startTestCore>>, 'url' | 'cert' | 'apiKey'>,
  method: string, path: string, bytes?: Buffer) {
  return new Promise<{ status?: number; body: Buffer }>((resolve, reject) => {
    const req = request(new URL(path, core.url), { method, ca: core.cert,
      headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + core.apiKey } }, async res => {
      try {
        const chunks: Buffer[] = [];
        for await (const chunk of res) if (Buffer.isBuffer(chunk)) chunks.push(chunk);
        resolve({ status: res.statusCode, body: Buffer.concat(chunks) });
      } catch (error) { reject(error); }
    });
    req.on('error', reject).end(bytes);
  });
}

test('a connected program stores and reads an immutable binary Object', async t => {
  const core = await startTestCore(t);
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  const { type, ...picture } = await stream.next();
  assert.equal(type, 'picture');
  assert.deepEqual(picture, (await core.commandInterface.send('/picture')).body);
  const bytes = Buffer.from([0, 255, 128]);
  const uploaded = await callObject(core, 'POST', '/objects??name=ignored.jpg&name=photo.jpg', bytes);
  assert.equal(uploaded.status, 201);
  const created = parseJson(uploaded.body);
  assert.ok(isRecord(created) && typeof created.objectId === 'string');
  const { objectId } = created;
  assert.equal(objectId, 'O1');
  const path = '/objects/' + objectId;
  const refused = await callObject(core, 'PUT', path, Buffer.from('replacement'));
  assert.equal(refused.status, 405);
  assert.deepEqual(parseJson(refused.body), { error: 'Method Not Allowed' });
  assert.deepEqual((await callObject(core, 'GET', path + '/file')).body, bytes);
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
  assert.deepEqual(validate('object', record), []);
  assert.ok(typeof record.timestamp === 'string' && Number.isFinite(Date.parse(record.timestamp)));
  assert.equal((await callObject(core, 'DELETE', path)).status, 204);
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {}, removed: { objects: [objectId] } });
  assert.equal((await callObject(core, 'GET', path)).status, 404);
  assert.equal((await callObject(core, 'DELETE', path)).status, 404);
  assert.deepEqual((await core.commandInterface.send('/objects')).body, []);
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [] });
  assert.equal((await callObject(core, 'GET', path + '/file')).status, 404);
  const events = await core.events(event => event.type === 'objectDeleted');
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], event);
  const { cursor: deletionCursor, timestamp, ...deletion } = events[1];
  assert.equal(deletion.objectId, objectId);
  assert.ok(typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)));
  assert.deepEqual(validate('objectDeleted', { ...deletion, timestamp }), []);
  assert.notDeepEqual(validate('objectDeleted', deletion), []);
});

test('Object deletion rolls back a failed append and acknowledges a committed deletion despite cleanup failure', async t => {
  const core = await startTestCore(t);
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.equal((await stream.next()).type, 'picture');
  const bytes = Buffer.from('image');
  const upload = await callObject(core, 'POST', '/objects?name=image', bytes);
  assert.equal(upload.status, 201);
  const created = parseJson(upload.body);
  assert.ok(isRecord(created) && typeof created.objectId === 'string');
  const { objectId } = created;
  const path = '/objects/' + objectId;
  const record = (await core.commandInterface.send(path)).body;
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: { objects: [record] }, removed: {} });

  const append = fs.appendFileSync;
  const write = t.mock.method(fs, 'appendFileSync', (file: fs.PathOrFileDescriptor, data: string | Uint8Array) => {
    if (typeof file === 'number') throw new Error('injected event append failure');
    append(file, data);
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await callObject(core, 'DELETE', path)).status, 500);
  } finally {
    write.mock.restore();
    syncBuiltinESMExports();
  }
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [record] });
  assert.deepEqual(await callObject(core, 'GET', path + '/file'), { status: 200, body: bytes });

  const tombstone = join(dirname(core.eventLog), 'objects', objectId + '.deleted');
  const unlink = fs.unlinkSync;
  const cleanup = t.mock.method(fs, 'unlinkSync', (file: fs.PathLike) => {
    if (file === tombstone) throw new Error('injected tombstone unlink failure');
    unlink(file);
  });
  syncBuiltinESMExports();
  try {
    assert.equal((await callObject(core, 'DELETE', path)).status, 204);
  } finally {
    cleanup.mock.restore();
    syncBuiltinESMExports();
  }
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: {}, removed: { objects: [objectId] } });
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [] });
  assert.equal((await callObject(core, 'GET', path + '/file')).status, 404);
  assert.equal((await callObject(core, 'DELETE', path)).status, 404);
  assert.deepEqual(await readFile(tombstone), bytes);
  const diagnostic = await readFile(join(dirname(core.eventLog), 'diagnostic.log'), 'utf8');
  assert.ok(diagnostic.includes(objectId));
  assert.match(diagnostic, /injected tombstone unlink failure/);

  const marker = await callObject(core, 'POST', '/objects?name=marker', bytes);
  assert.equal(marker.status, 201);
  const markerRecord = parseJson(marker.body);
  assert.ok(isRecord(markerRecord));
  const markerId = markerRecord.objectId;
  const events = await core.events(event => event.type === 'object' && event.objectId === markerId);
  assert.deepEqual(events.filter(event => event.type === 'objectDeleted').map(event => event.objectId), [objectId]);
});

test('revoking a key cuts off its upload at once and publishes nothing', { timeout: 5000 }, async t => {
  const uploadKey = 'upload-key';
  const core = await startTestCore(t, undefined, [uploadKey]);
  const { readdir } = await import('node:fs/promises');
  const { setTimeout: delay } = await import('node:timers/promises');
  const { DatabaseSync } = await import('node:sqlite');
  const { createHash } = await import('node:crypto');
  const dir = join(dirname(core.eventLog), 'objects');
  const stream = await core.liveEvents(t, undefined, { stream: 'picture' });
  assert.equal((await stream.next()).type, 'picture');
  const upload = request(new URL('/objects?name=sample', core.url), { method: 'POST', ca: core.cert,
    headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + uploadKey } });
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
      db.prepare('INSERT INTO revoked_config VALUES (?)').run(createHash('sha256').update(uploadKey).digest('hex'));
    } finally { db.close(); }
    // The upload is never finished: Core must close it on its own.
    await assert.rejects(result);
    while ((await readdir(dir)).length) {
      assert.ok(Date.now() < deadline + 2000, 'Core removed the partial upload');
      await delay(10);
    }
  } finally { upload.destroy(); }

  const marker = await callObject(core, 'POST', '/objects?name=marker', Buffer.from('complete'));
  assert.equal(marker.status, 201);
  const created = parseJson(marker.body);
  assert.ok(isRecord(created));
  const markerId = created.objectId;
  const events = await core.events(event => event.type === 'object' && event.objectId === markerId);
  const objects = events.filter(event => event.type === 'object');
  assert.equal(objects.length, 1);
  const [{ cursor, ...record }] = objects;
  assert.partialDeepStrictEqual((await core.commandInterface.send('/picture')).body, { objects: [record] });
  assert.deepEqual(await stream.next(), { type: 'pictureChange', changed: { objects: [record] }, removed: {} });
});
