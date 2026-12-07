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
  for (const current of [store, openBindingStore(path)]) {
    assert.equal(current.gatewayId, 'G1');
    assert.deepEqual([...current.entries()], [['quad', connected], ['spare', disconnected]]);
    assert.deepEqual(current.pending('returning'), receipt);
    assert.equal(current.pending('quad'), undefined);
  }
  assert.equal(store.inContact('quad'), true);

  fail = false;
  store.startRun('G2');
  const reopened = openBindingStore(path);
  assert.equal(reopened.gatewayId, 'G2');
  assert.deepEqual([...reopened.entries()], [['quad', connected]]);
  assert.partialDeepStrictEqual(reopened.pending('quad'), registration);
  assert.equal(reopened.pending('returning'), undefined);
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
  assert.equal(store.pending('quad'), undefined);
  assert.equal(openBindingStore(path).pending('quad'), undefined);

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
  for (const current of [store, openBindingStore(path)]) {
    assert.equal(current.get('quad'), undefined);
    assert.deepEqual(current.pending('quad'), attempt);
  }

  fail = false;
  store.finishRegistration('quad', binding);
  for (const current of [store, openBindingStore(path)]) {
    assert.deepEqual(current.get('quad'), binding);
    assert.equal(current.pending('quad'), undefined);
  }
});
