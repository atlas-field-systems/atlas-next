import { protocolVersion } from '@atlas/protocol';
import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:https';
import { readFile } from 'node:fs/promises';
import { startTestCore } from './harness.ts';

test('a connected program stores and reads an immutable binary Object', async t => {
  const core = await startTestCore(t);
  function call(method: string, path: string, bytes?: Buffer) {
    return new Promise<{status?: number, body: Buffer}>((resolve, reject) => {
      const req = request(new URL(path, core.url), { method, ca: core.cert,
        headers: { 'atlas-protocol-version': protocolVersion, authorization: 'Bearer ' + core.apiKey } }, async res => {
        try {
          const chunks: Buffer[] = [];
          for await (const chunk of res) chunks.push(Buffer.from(chunk));
          resolve({ status: res.statusCode, body: Buffer.concat(chunks) });
        } catch (error) { reject(error); }
      });
      req.on('error', reject).end(bytes);
    });
  }
  const bytes = Buffer.from([0, 255, 128]);
  const uploaded = await call('POST', '/objects?name=photo.jpg', bytes);
  assert.equal(uploaded.status, 201);
  const { objectId } = JSON.parse(uploaded.body.toString());
  const path = '/objects/' + objectId;
  assert.equal((await call('PUT', path, Buffer.from('replacement'))).status, 405);
  assert.deepEqual((await call('GET', path)).body, bytes);
  const event = JSON.parse(await readFile(core.eventLog, 'utf8'));
  assert.equal(event.objectId, objectId);
  assert.equal(event.name, 'photo.jpg');
  assert.equal(event.size, 3);
  assert.ok(event.addedBy && event.addedBy !== core.apiKey);
  assert.ok(Number.isFinite(Date.parse(event.timestamp)));
  assert.equal((await call("DELETE", path)).status, 204);
  assert.equal((await call("GET", path)).status, 404);
  assert.equal((await call("DELETE", path)).status, 404);
  const events = (await readFile(core.eventLog, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  assert.equal(events.length, 2);
  assert.deepEqual(events[0], event);
  assert.equal(events[1].type, "objectDeleted");
  assert.equal(events[1].objectId, objectId);
});
