import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from './index.ts';

test('validates an Asset description and explains missing fields', () => {
  assert.deepEqual(validate('assetDescription', { type: 'quadcopter', reports: [], commands: [], settings: [] }), []);
  assert.match(validate('assetDescription', { type: 'quadcopter', reports: [], commands: [] }).join(' '), /settings/);
});

test('Object records require attribution and a nonnegative byte count', () => {
  const record = { type: 'object', objectId: 'O1', addedBy: 'program', name: 'a.jpg',
    size: 0, timestamp: '2026-01-01T00:00:00Z' };
  assert.deepEqual(validate('object', record), []);
  assert.ok(validate('object', { ...record, size: -1 }).length);
  assert.ok(validate('object', { ...record, addedBy: '' }).length);
  assert.ok(validate('object', { ...record, objectId: 'T1' }).length);
  assert.ok(validate('objectDeleted', { type: 'objectDeleted', objectId: 'T1', timestamp: record.timestamp }).length);
  assert.deepEqual(validate('objectDeleted', { type: 'objectDeleted', objectId: 'O1',
    timestamp: record.timestamp }), []);
});

test('openRun has only its type', () => {
  assert.deepEqual(validate('openRun', { type: 'openRun' }), []);
  assert.ok(validate('openRun', { type: 'openRun', open: false }).length);
});

test('observed time requires a real UTC date with millisecond precision', () => {
  const record = {
    detectedKind: 'unknown', sensor: 'other',
    measurement: { type: 'point', latitude: 0, longitude: 0,
      horizontalError: { type: 'circle', radius: 1 } },
  };
  assert.deepEqual(validate('observation', { ...record, observedAt: '2000-02-29T12:00:00.000Z' }), []);
  for (const observedAt of ['1900-02-29T12:00:00.000Z', '2024-04-31T12:00:00.000Z',
    '2024-02-29T12:00:00Z', '2024-02-29T12:00:00.000+00:00']) {
    assert.match(validate('observation', { ...record, observedAt }).join(' '), /observedAt/);
  }
});
