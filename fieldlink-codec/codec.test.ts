import assert from 'node:assert/strict';
import test from 'node:test';
import { validate } from '@atlas/protocol';
import { encode, decode } from '@atlas/fieldlink-codec';

// Battery and Task state examples from #110, bf9b3638, fieldlink-codec-d312/corpus.ts.
test('integer and fractional battery status survive the radio format exactly', () => {
  for (const percent of [76, 76.4, -0, Number.MIN_VALUE, 100]) {
    const record = { kind: 'battery' as const, payload: { percent } };
    assert.deepEqual(decode(encode(record)), record);
  }
});

test('refuses partial, trailing, and Protocol-invalid battery records', () => {
  const packet = encode({ kind: 'battery', payload: { percent: Math.fround(0.91) } });
  assert.throws(() => decode(Uint8Array.of(...packet, 0)));
  for (let i = 0; i < packet.length; i++) assert.throws(() => decode(packet.slice(0, i)));
  for (const bit of [1, 2]) {
    const bad = packet.slice();
    bad[bad.length - 1] |= bit;
    assert.throws(() => decode(bad));
  }
  // Header 0, binary32 128.0, two padding bits.
  assert.throws(() => decode(Uint8Array.of(5, 12, 0, 0, 0)));
  assert.throws(() => encode({ kind: 'battery', payload: { percent: Infinity } }));
});

test('Task state reports preserve short IDs and optional reasons', () => {
  for (const taskId of ['T1', 'T127', 'T128', 'T4294967296', 'T999999999999999']) {
    for (const payload of [
      { state: 'running' as const, taskId },
      { state: 'failed' as const, taskId, reason: 'obstacle in path, could not find a way around' },
      { state: 'done' as const, taskId, reason: '\uFEFF🌲 e\u0301' },
    ]) {
      const record = { kind: 'taskStateReport' as const, payload };
      assert.deepEqual(decode(encode(record)), record);
    }
  }
  const packet = (taskId: string) => encode({ kind: 'taskStateReport', payload: { taskId, state: 'done' } });
  assert.equal(packet('T1').length, 2);
  assert.equal(packet('T128').length, 3);
});

test('refuses reserved headers, malformed IDs, invalid literal text and incomplete failed reports', () => {
  // Header 1, T1, failed, no reason, zero padding.
  assert.throws(() => decode(Uint8Array.of(0x10, 0x18)));
  for (const packet of [
    [0xd0], [0xf0], [0x10, 0x00], [0x0c], // reserved headers, T0, reserved number form
    [0x18, 0x10, 0x00], // overlong T1
    [0x1f, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x00],
    [0x10, 0x12, 0xff, 0xfe], // length exceeds remaining bytes
    [0x10, 0x12, 0x03, 0x00], // one invalid UTF-8 continuation byte
    [0x10, 0x12, 0x05, 0xfe, 0x00], // a byte that never appears in UTF-8
  ]) assert.throws(() => decode(Uint8Array.from(packet)));
});

test('refuses note text outside the Protocol note rule before encoding', () => {
  for (const reason of ['\uD800x\uDC00', 'drive\u0004 cut out', 'page\fbreak', '\u{50000}']) {
    assert.throws(() => encode({ kind: 'taskStateReport', payload: { taskId: 'T1', state: 'failed', reason } }));
  }
  // Swap the literal 'x' for U+0004 wherever its bits fall in the frame.
  const frame = encode({ kind: 'taskStateReport', payload: { taskId: 'T1', state: 'failed', reason: 'x' } });
  const bits = Array.from(frame, byte => byte.toString(2).padStart(8, '0')).join('');
  assert.equal(bits.split('01111000').length, 2);
  const swapped = bits.replace('01111000', '00000100').match(/.{8}/g)!.map(byte => parseInt(byte, 2));
  assert.throws(() => decode(Uint8Array.from(swapped)), /pattern/);
});

test('packet mutations either fail closed or produce a complete Protocol-valid record', () => {
  const packet = encode({ kind: 'taskStateReport', payload: { taskId: 'T128', state: 'failed', reason: 'low battery' } });
  for (let length = 0; length < packet.length; length++) assert.throws(() => decode(packet.subarray(0, length)));
  for (let bit = 0; bit < packet.length * 8; bit++) {
    const mutated = packet.slice();
    mutated[Math.floor(bit / 8)] ^= 1 << (bit % 8);
    let record;
    try { record = decode(mutated); } catch { continue; }
    assert.deepEqual(validate(record.kind, record.payload), []);
    assert.deepEqual(decode(encode(record)), record);
  }
});

test('battery selects the shortest exact decimal, binary32 or binary64 form', () => {
  for (const [percent, length] of [[76, 3], [76.4, 4], [Math.fround(0.91), 5], [Math.PI, 9]]) {
    const record = { kind: 'battery' as const, payload: { percent } };
    assert.equal(encode(record).length, length);
    assert.deepEqual(decode(encode(record)), record);
  }
});
