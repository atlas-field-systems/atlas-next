import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldlinkReportKinds, reportKinds, validate, validateAssetReport } from './index.ts';

test('publishes the report kinds an Asset can declare', () => {
  assert.deepEqual(new Set(reportKinds),
    new Set(['position', 'battery', 'setting', 'observation', 'camera']));
});

test('lists what an Asset may send in a Fieldlink report frame', () => {
  assert.deepEqual(new Set(fieldlinkReportKinds), new Set(['position', 'battery', 'setting', 'camera', 'commandAvailability']));
});

test('validates the payload for every declarable Asset report kind', () => {
  const description = { type: 'rover', reports: [...reportKinds], commands: [], settings: ['pause'] };
  for (const kind of reportKinds) {
    const result = validateAssetReport(description, kind, null);
    assert.ok('reasons' in result && result.reasons.length > 0, `Missing payload validation for ${kind}`);
  }
});

test('accepts only declared Asset report kinds, even when a report payload is valid', () => {
  const description = { type: 'rover', reports: ['battery'], commands: [], settings: [] };
  const payload = { percent: 50 };
  assert.deepEqual(validateAssetReport(description, 'battery', payload), { kind: 'battery', payload });
  assert.deepEqual(validateAssetReport({ ...description, reports: [] }, 'battery', payload),
    { error: 'Unsupported report kind' });
  assert.deepEqual(validateAssetReport(description, 'observation', {}), { error: 'Unsupported report kind' });
  assert.deepEqual(validateAssetReport(description, 'unknown', {}), { error: 'Unsupported report kind' });
  assert.deepEqual(validateAssetReport(description, 'battery', { percent: 101 }),
    { reasons: ['/percent must be <= 100'] });
});

test('accepts contact and Command availability reports without declaring them', () => {
  const description = { type: 'rover', reports: [], commands: ['move-to'], settings: [] };
  const contact = { inContact: true };
  assert.deepEqual(validateAssetReport(description, 'contact', contact), { kind: 'contact', payload: contact });
  const availability = { availableCommands: ['move-to'] };
  assert.deepEqual(validateAssetReport(description, 'commandAvailability', availability),
    { kind: 'commandAvailability', payload: availability });
  assert.deepEqual(validateAssetReport(description, 'commandAvailability', { availableCommands: ['land'] }),
    { reasons: ['Available Command land is not in the Asset description'] });

  for (const kind of ['contact', 'commandAvailability'] as const) {
    assert.ok(validate('assetDescription', { ...description, reports: [kind] }).length);
  }
  assert.deepEqual(validateAssetReport(description, 'contact', {}),
    { reasons: ["must have required property 'inContact'"] });
  assert.deepEqual(validateAssetReport(description, 'commandAvailability', {}),
    { reasons: ["must have required property 'availableCommands'"] });
});

test('pause requires both the pause setting and the setting report', () => {
  const description = { type: 'rover', reports: ['setting'], commands: [], settings: ['pause'] };
  for (const value of [true, false]) {
    const payload = { name: 'pause', value };
    assert.deepEqual(validateAssetReport(description, 'setting', payload), { kind: 'setting', payload });
    assert.deepEqual(validateAssetReport({ ...description, settings: [] }, 'setting', payload),
      { error: 'Undeclared Asset setting' });
    assert.deepEqual(validateAssetReport({ ...description, reports: [] }, 'setting', payload),
      { error: 'Unsupported report kind' });
  }
  const invalid = { name: 'pause', value: 'true' };
  assert.deepEqual(validateAssetReport({ ...description, settings: [] }, 'setting', invalid),
    { reasons: ['/value must be boolean'] });
});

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
