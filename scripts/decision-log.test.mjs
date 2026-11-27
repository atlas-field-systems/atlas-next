import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('each decision has a unique ID in the decision log', () => {
  const log = readFileSync(new URL('../docs/decision-log.md', import.meta.url), 'utf8');
  const ids = new Set();
  for (const [, id] of log.matchAll(/^\s*\|\s*(D\d+)\s*\|/gm)) {
    assert.ok(!ids.has(id), 'Duplicate decision ID ' + id);
    ids.add(id);
  }
  assert.ok(ids.size > 0, 'Expected decision rows in the log');
});
