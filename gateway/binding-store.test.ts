import assert from 'node:assert/strict';
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { writeFileAtomic } from '../shared/atomic-file.ts';
import { openBindingStore } from './binding-store.ts';

const registration = {
  description: { type: 'quadcopter', commands: ['takeoff'], reports: [], settings: [] },
  availableCommands: ['takeoff']
};

test('opening damaged saved bindings refuses startup', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'atlas-bindings-'));
  const path = join(dir.path, 'gateway.state');

  writeFileSync(path, '{"gatewayId":"G1","assets":[');
  assert.throws(() => openBindingStore(path), SyntaxError);

  writeFileSync(path, '{"gatewayId":"G1","assets":[["quad",{"assetId":"A1"}]]}');
  assert.throws(() => openBindingStore(path), /Invalid saved Asset registration/);
});

test('a failed Run reset preserves saved bindings and can be retried', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'atlas-bindings-'));
  const path = join(dir.path, 'gateway.state');
  const connected = { assetId: 'A1', ...registration };
  const disconnected = { assetId: 'A2', ...registration };
  const receipt = { key: 'old-key', ...registration };
  writeFileSync(path, JSON.stringify({ gatewayId: 'G1', assets: [['quad', connected], ['spare', disconnected]],
    attempts: [['returning', receipt]] }));
  const failure = new Error('disk full');
  let fail = true;
  const store = openBindingStore(path, (file, data) => {
    if (fail) throw failure;
    writeFileAtomic(file, data);
  });
  store.setContact('quad', true);

  assert.throws(() => store.startRun('G2'), failure);
  fail = false;
  for (const current of [store, openBindingStore(path)]) {
    assert.equal(current.gatewayId, 'G1');
    assert.deepEqual([...current.entries()], [['quad', connected], ['spare', disconnected]]);
    assert.deepEqual([...current.pendingIdentities()], ['returning']);
    assert.deepEqual(current.beginRegistration('returning', registration), receipt);
  }
  assert.equal(store.inContact('quad'), true);

  store.startRun('G2');
  const reopened = openBindingStore(path);
  assert.equal(reopened.gatewayId, 'G2');
  assert.deepEqual([...reopened.entries()], [['quad', connected]]);
  assert.deepEqual([...reopened.pendingIdentities()], ['quad']);
  assert.partialDeepStrictEqual(reopened.beginRegistration('quad', registration), registration);
  assert.equal(reopened.inContact('quad'), false);
});

test('a failed attempt save leaves the link identity free to register with a corrected description', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'atlas-bindings-'));
  const path = join(dir.path, 'gateway.state');
  writeFileSync(path, '{"gatewayId":"G1","assets":[]}');
  const failure = new Error('disk full');
  let fail = true;
  const store = openBindingStore(path, (file, data) => {
    if (fail) {
      writeFileSync(file + '.partial', data.slice(0, 20));
      throw failure;
    }
    writeFileAtomic(file, data);
  });

  assert.throws(() => store.beginRegistration('quad', registration), failure);
  assert.deepEqual([...store.pendingIdentities()], []);
  assert.deepEqual([...openBindingStore(path).pendingIdentities()], []);

  fail = false;
  const corrected = { description: { ...registration.description, commands: ['land'] }, availableCommands: ['land'] };
  const attempt = store.beginRegistration('quad', corrected);
  assert.partialDeepStrictEqual(attempt, corrected);
  assert.deepEqual(openBindingStore(path).beginRegistration('quad', corrected), attempt);
});

test('a failed registration finish preserves the attempt until the binding is saved', () => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'atlas-bindings-'));
  const path = join(dir.path, 'gateway.state');
  const failure = new Error('disk full');
  let fail = false;
  const store = openBindingStore(path, (file, data) => {
    if (fail) throw failure;
    writeFileAtomic(file, data);
  });
  store.startRun('G1');
  const attempt = store.beginRegistration('quad', registration);
  const binding = { assetId: 'A1', ...registration };

  fail = true;
  assert.throws(() => store.finishRegistration('quad', binding), failure);
  fail = false;
  for (const current of [store, openBindingStore(path)]) {
    assert.equal(current.get('quad'), undefined);
    assert.deepEqual([...current.pendingIdentities()], ['quad']);
    assert.deepEqual(current.beginRegistration('quad', registration), attempt);
  }

  store.finishRegistration('quad', binding);
  for (const current of [store, openBindingStore(path)]) {
    assert.deepEqual(current.get('quad'), binding);
    assert.deepEqual([...current.pendingIdentities()], []);
  }
});
