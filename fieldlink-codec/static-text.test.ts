import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode } from '@atlas/fieldlink-codec';
import { records, expectedRecords, literalSizes } from './benchmark/fixtures.mjs';

test('a Task state report compresses its reason and decodes independently', () => {
  const record = { kind: 'taskStateReport' as const, payload: {
    taskId: 'T1', state: 'failed' as const, reason: 'obstacle in path, could not find a way around',
  } };
  const wire = encode(record);
  assert.equal(wire[0] >> 4, 10);
  // Independent research coder for the note, framed as T1, failed, 45 bytes.
  assert.deepEqual(Buffer.from(wire), Buffer.from('a0196d88c3c8c202acb5e091a9a6f8e500', 'hex'));
  assert.deepEqual(decode(wire), record);
});

test('a compact Observation preserves its description after the optional IDs', () => {
  const record = { kind: 'observation' as const, payload: {
    observedAt: '2026-11-29T22:41:09.502Z', detectedKind: 'unknown', sensor: 'camera',
    measurement: { type: 'point' as const, latitude: 0, longitude: 0,
      horizontalError: { type: 'circle' as const, radius: 0 } },
    confidence: 0.5, objectId: 'O123456', threadId: 'P7.12',
    description: 'The water level has risen since the last observation. 🌲',
  } };
  const wire = encode(record);
  assert.equal(wire[0] >> 4, 12);
  assert.deepEqual(decode(wire), record);
});

test('rejects redundant compressed representations and keeps the literal on a tie', () => {
  // T1, failed. Independent research coder applied to "a" and "one".
  for (const hex of ['a0180a37dc80', 'a0181db7ec80']) {
    assert.throws(() => decode(Buffer.from(hex, 'hex')), /[Nn]oncanonical/);
  }
  const record = { kind: 'taskStateReport' as const, payload: { taskId: 'T1', state: 'failed' as const, reason: 'one' } };
  assert.deepEqual(Buffer.from(encode(record)), Buffer.from('101a06dedcca', 'hex'));
  // Redundant literal for the 45-byte reason in the reference vector.
  assert.throws(() => decode(Buffer.from(
    '101a5adec4e6e8c2c6d8ca40d2dc40e0c2e8d05840c6deead8c840dcdee840ccd2dcc840c240eec2f240c2e4deeadcc8', 'hex')),
  /[Nn]oncanonical/);
});

test('all 3,790 corpus records round-trip within their #147 literal sizes', () => {
  assert.equal(records.length, 3790);
  assert.equal(records.length, literalSizes.length);
  for (const [i, record] of records.entries()) {
    const wire = encode(record);
    assert.ok(wire.length <= literalSizes[i], 'record ' + i + ' grew');
    assert.deepEqual(decode(wire), expectedRecords[i], 'decoded record ' + i);
  }
});

test('static notes preserve byte counts across the packed boundary and literal escapes', () => {
  for (const reason of [
    ...[62, 63, 64, 190, 191, 16384].map(length => 'the '.repeat(Math.ceil(length / 4)).slice(0, length)),
    '\uFEFFthe water level is rising 🌲 e\u0301\r\n' + 'and rising '.repeat(10),
    // The raw UTF-16BE bytes of these code units spell "the water " before the lone surrogate.
    '\u7468\u6520\u7761\u7465\u7220'.repeat(12) + '\uD800',
  ]) {
    const record = { kind: 'taskStateReport' as const, payload: { taskId: 'T128', state: 'failed' as const, reason } };
    const frame = encode(record);
    assert.equal(frame[0] >> 4, 10);
    assert.deepEqual(decode(frame), record);
  }
});

test('refuses a different tier, incorrect count, noncanonical arithmetic bits and damaged padding', () => {
  const valid = Buffer.from('a0196d88c3c8c202acb5e091a9a6f8e500', 'hex');
  for (let i = 0; i < valid.length; i++) assert.throws(() => decode(valid.subarray(0, i)));
  for (const [offset, mask] of [[1, 2], [2, 8], [valid.length - 1, 8], [valid.length - 1, 1]]) {
    const altered = Buffer.from(valid);
    altered[offset] ^= mask;
    assert.throws(() => decode(altered));
  }
  assert.throws(() => decode(Buffer.concat([valid, Buffer.of(0)])), /Noncanonical static text/);
});
