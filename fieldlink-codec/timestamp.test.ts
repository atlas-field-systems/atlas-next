import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeTimestamp, decodeTimestamp } from '@atlas/fieldlink-codec';

test('timestamps keep milliseconds on both sides of the 36-bit window', () => {
  for (const [instant, compact] of [
    ['0000-01-01T00:00:00.000Z', false],
    ['2025-12-31T23:59:59.999Z', false],
    ['2026-01-01T00:00:00.000Z', true],
    ['2028-03-06T08:44:36.735Z', true],
    ['2028-03-06T08:44:36.736Z', false],
    ['9999-12-31T23:59:59.999Z', false],
  ] as const) {
    const bytes = encodeTimestamp(instant);
    assert.equal(bytes.length, compact ? 5 : 7);
    assert.equal(decodeTimestamp(bytes), instant);
    assert.throws(() => decodeTimestamp(bytes.slice(0, -1)));
  }
  assert.throws(() => encodeTimestamp('2026-02-30T12:00:00.000Z'));
  assert.throws(() => decodeTimestamp(new Uint8Array(7)));
});
