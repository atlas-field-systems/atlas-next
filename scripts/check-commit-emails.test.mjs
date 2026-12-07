import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { emailProblems } from './check-commit-emails.mjs';

const address = (name, domain) => name + '@' + domain;
const noreply = address('1+example', 'users.noreply.github.com');
const githubNoreply = address('noreply', 'github.com');
const personal = address('owner', 'mail.test');
const row = (sha, author, committer) => sha + '\t' + author + '\t' + committer + '\n';

test('accepts GitHub noreply author and committer addresses', () => {
  assert.deepEqual(emailProblems(row('a1b2c3d4', noreply, noreply) + row('e5f6a7b8', noreply, githubNoreply)), []);
});

test('names the commit and role for any other address', () => {
  const problems = emailProblems(row('9508c41f', personal, githubNoreply) + row('0123abcd', noreply, personal));
  assert.equal(problems.length, 2);
  assert.match(problems[0], /^9508c41 has author email owner@mail\.test/);
  assert.match(problems[1], /^0123abc has committer email/);
});

test('rejects lookalike noreply domains', () => {
  assert.equal(emailProblems(row('a1b2c3d4', noreply + '.evil.test', githubNoreply + '.evil.test')).length, 2);
});

test('checks only the pushed head when the push range has no known base', t => {
  const repo = mkdtempSync(join(tmpdir(), 'commit-emails-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (email, ...args) => spawnSync('git', args, {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_COMMITTER_NAME: 'a', GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email },
  });
  git(noreply, 'init', '-q');
  git(personal, 'commit', '-q', '--allow-empty', '-m', 'older commit outside the push');
  git(noreply, 'commit', '-q', '--allow-empty', '-m', 'pushed head');
  const head = git(noreply, 'rev-parse', 'HEAD').stdout.trim();
  const script = fileURLToPath(new URL('./check-commit-emails.mjs', import.meta.url));
  for (const base of ['0'.repeat(40), 'f'.repeat(40)]) {
    const run = spawnSync(process.execPath, [script, base + '..' + head], { cwd: repo, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stderr, /is not in this clone; checking only/);
  }
});

test('skips merge commits but still checks the commits they bring in', t => {
  const repo = mkdtempSync(join(tmpdir(), 'commit-emails-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (email, ...args) => spawnSync('git', args, {
    cwd: repo, encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 'a', GIT_COMMITTER_NAME: 'a', GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email },
  });
  const script = fileURLToPath(new URL('./check-commit-emails.mjs', import.meta.url));
  const check = range => spawnSync(process.execPath, [script, range], { cwd: repo, encoding: 'utf8' });
  git(noreply, 'init', '-q', '-b', 'main');
  git(noreply, 'commit', '-q', '--allow-empty', '-m', 'base');
  const base = git(noreply, 'rev-parse', 'HEAD').stdout.trim();
  git(noreply, 'checkout', '-q', '-b', 'feature');
  git(noreply, 'commit', '-q', '--allow-empty', '-m', 'feature work');
  git(noreply, 'checkout', '-q', 'main');
  git(personal, 'merge', '-q', '--no-ff', '-m', 'web merge', 'feature');
  const run = check(base + '..HEAD');
  assert.equal(run.status, 0, run.stderr);

  git(personal, 'checkout', '-q', '-b', 'leaky', base);
  git(personal, 'commit', '-q', '--allow-empty', '-m', 'personal commit');
  git(noreply, 'checkout', '-q', 'main');
  git(noreply, 'merge', '-q', '--no-ff', '-m', 'merge leaky', 'leaky');
  const leaky = check(base + '..HEAD');
  assert.equal(leaky.status, 1);
  assert.match(leaky.stderr, /has author email owner@mail\.test/);
});
