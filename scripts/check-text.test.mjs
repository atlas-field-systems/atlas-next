import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { textProblems } from './check-text.mjs';

// Built at runtime so this file passes the check it tests.
const emDash = String.fromCharCode(0x2014);
const address = ['someone', 'example.com'].join('@');

test('flags em dashes and personal email addresses by line', () => {
  assert.deepEqual(textProblems('a.md', 'fine\nnot ' + emDash + ' fine\nmail ' + address), [
    'a.md:2 has an em dash; use a comma, colon or new sentence',
    'a.md:3 has an email address; refer to "the owner" instead'
  ]);
});

test('allows GitHub and other noreply addresses', () => {
  assert.deepEqual(textProblems('a.md', '1+bot@users.noreply.github.com and noreply@anthropic.com'), []);
});

test('accepts an npm package version in a link', () => {
  assert.deepEqual(textProblems('a.md', 'https://www.npmjs.com/package/pkg@1.2.3'), []);
});

test('the text check tolerates an unstaged file deletion', t => {
  const dir = mkdtempSync(join(tmpdir(), 'atlas-text-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'removed.md');
  execFileSync('git', ['init', '--quiet', dir]);
  writeFileSync(file, 'deleted in the worktree');
  execFileSync('git', ['add', 'removed.md'], { cwd: dir });
  rmSync(file);
  const cli = fileURLToPath(new URL('./check-text.mjs', import.meta.url));
  assert.equal(execFileSync(process.execPath, [cli], { cwd: dir, encoding: 'utf8' }), '');
});
