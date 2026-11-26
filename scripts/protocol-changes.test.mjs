import assert from 'node:assert/strict';
import test from 'node:test';
import { changedDefinitions } from './protocol-changes.mjs';

test('lists changed definitions, excluding workspace metadata and implementation', () => {
  assert.deepEqual(changedDefinitions([
    { filename: 'protocol/position.json' },
    { filename: 'protocol/package.json' },
    { filename: 'protocol/index.ts' },
    { filename: 'core/example.json' },
  ]), ['position']);
});

test('includes both sides of renames and removed definitions', () => {
  assert.deepEqual(changedDefinitions([
    { previous_filename: 'protocol/position.json', filename: 'protocol/location.json' },
    { filename: 'protocol/battery.json', status: 'removed' },
  ]), ['battery', 'location', 'position']);
});
