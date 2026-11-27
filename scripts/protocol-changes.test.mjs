import assert from 'node:assert/strict';
import test from 'node:test';
import { changedDefinitions } from './protocol-changes.mjs';

test('lists every changed Protocol file', () => {
  assert.deepEqual(changedDefinitions([
    { filename: 'protocol/definitions/reports/position.json' },
    { filename: 'protocol/package.json' },
    { filename: 'protocol/index.ts' },
    { filename: 'core/example.json' },
  ]), ['protocol/definitions/reports/position.json', 'protocol/index.ts', 'protocol/package.json']);
});

test('includes both sides of renames and removed definitions', () => {
  assert.deepEqual(changedDefinitions([
    { previous_filename: 'protocol/definitions/reports/position.json', filename: 'protocol/definitions/reports/location.json' },
    { filename: 'protocol/definitions/reports/battery.json', status: 'removed' },
  ]), ['protocol/definitions/reports/battery.json', 'protocol/definitions/reports/location.json', 'protocol/definitions/reports/position.json']);
});
