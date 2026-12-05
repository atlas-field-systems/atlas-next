import assert from 'node:assert/strict';
import test from 'node:test';
import { emailProblems } from './check-commit-emails.mjs';

const address = (name, domain) => name + '@' + domain;
const noreply = address('183743141+the-Drunken-coder', 'users.noreply.github.com');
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
