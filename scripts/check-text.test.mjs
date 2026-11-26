import assert from 'node:assert/strict';
import test from 'node:test';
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
