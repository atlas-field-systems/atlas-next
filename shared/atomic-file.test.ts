import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishFile, renameDurable, writeFileAtomic } from './atomic-file.ts';

function directory(t: test.TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-atomic-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('writeFileAtomic replaces the file, applies the mode and leaves no temporary file', t => {
  const dir = directory(t);
  const path = join(dir, 'state.json');
  writeFileSync(path, 'old');
  writeFileAtomic(path, '{"new":true}', 0o600);
  assert.equal(readFileSync(path, 'utf8'), '{"new":true}');
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir), ['state.json']);
});

test('a failed publish keeps the old target and removes the temporary file', t => {
  const dir = directory(t);
  const path = join(dir, 'target');
  mkdirSync(path);
  assert.throws(() => writeFileAtomic(path, 'data'), { code: 'EISDIR' });
  assert.deepEqual(readdirSync(dir), ['target']);
});

test('publishFile moves an existing temporary file over the target', t => {
  const dir = directory(t);
  writeFileSync(join(dir, 'draft'), 'edited');
  writeFileSync(join(dir, 'settings'), 'old');
  publishFile(join(dir, 'draft'), join(dir, 'settings'));
  assert.equal(readFileSync(join(dir, 'settings'), 'utf8'), 'edited');
  assert.deepEqual(readdirSync(dir), ['settings']);
});

test('renameDurable moves a file between directories', t => {
  const dir = directory(t);
  mkdirSync(join(dir, 'a'));
  mkdirSync(join(dir, 'b'));
  writeFileSync(join(dir, 'a', 'file'), 'x');
  renameDurable(join(dir, 'a', 'file'), join(dir, 'b', 'file'));
  assert.equal(readFileSync(join(dir, 'b', 'file'), 'utf8'), 'x');
  assert.deepEqual(readdirSync(join(dir, 'a')), []);
});

test('renameDurable reports the move as done when the directory cannot be synced afterwards', t => {
  const dir = directory(t);
  const from = join(dir, 'upload.tmp');
  const writeOnly = join(dir, 'objects');
  mkdirSync(writeOnly);
  writeFileSync(from, 'object');
  // Without read permission the directory can still take the file but cannot be opened to sync.
  chmodSync(writeOnly, 0o300);
  try { renameDurable(from, join(writeOnly, 'object')); }
  finally { chmodSync(writeOnly, 0o700); }
  assert.equal(existsSync(from), false);
  assert.equal(readFileSync(join(writeOnly, 'object'), 'utf8'), 'object');
});
