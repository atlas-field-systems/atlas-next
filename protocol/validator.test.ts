import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from './index.ts';

test('validates an Asset description and explains missing fields', () => {
  assert.deepEqual(validate('assetDescription', { type: 'quadcopter', reports: [], commands: [], settings: [] }), []);
  assert.match(validate('assetDescription', { type: 'quadcopter', reports: [], commands: [] }).join(' '), /settings/);
});

test('Object records require attribution and a nonnegative byte count', () => {
  const record = { type: 'object', objectId: 'id', addedBy: 'program', name: 'a.jpg',
    size: 0, timestamp: '2026-01-01T00:00:00Z' };
  assert.deepEqual(validate('object', record), []);
  assert.ok(validate('object', { ...record, size: -1 }).length);
  assert.ok(validate('object', { ...record, addedBy: '' }).length);
  assert.deepEqual(validate('objectDeleted', { type: 'objectDeleted', objectId: 'id',
    timestamp: record.timestamp }), []);
});

test('openRun has only its type', () => {
  assert.deepEqual(validate('openRun', { type: 'openRun' }), []);
  assert.ok(validate('openRun', { type: 'openRun', open: false }).length);
});
