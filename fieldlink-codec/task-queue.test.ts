import assert from 'node:assert/strict';
import test from 'node:test';
import { decode, encode } from '@atlas/fieldlink-codec';

function taskQueue(queue: string[]) {
  return { kind: 'taskQueue' as const, payload: { queue } };
}

test('an empty Task queue uses header 6 and carries no Asset ID', () => {
  const record = taskQueue([]);
  const packet = encode(record);
  assert.equal(packet[0] >> 4, 6);
  assert.deepEqual(decode(packet), record);
});

test('shuffled and sparse Task queues preserve signed gaps up to 15 digits', () => {
  for (const queue of [
    ['T4294967296'],
    ['T999999999999999', 'T1', 'T999999999999998', 'T7', 'T128'],
  ]) {
    const record = taskQueue(queue);
    const packet = encode(record);
    assert.deepEqual(decode(packet), record);
  }
});

test('nearby shuffled 15-digit IDs use short gaps', () => {
  const record = taskQueue(['T999999999999990', 'T999999999999986', 'T999999999999992', 'T999999999999988']);
  const packet = encode(record);
  assert.deepEqual(decode(packet), record);
  assert.ok(packet.length < 16, 'four nearby IDs fit in fewer bytes than two absolute 15-digit IDs');
});

test('consecutive and reversed runs stay compact and in the reported order', () => {
  const run = Array.from({ length: 300 }, (_, i) => 'T' + (4294967296 + i));
  for (const queue of [run, run.toReversed(), [...run.slice(200), ...run.slice(0, 200).reverse()]]) {
    const record = taskQueue(queue);
    const packet = encode(record);
    assert.deepEqual(decode(packet), record);
    assert.ok(packet.length <= 51, '300 consecutive Tasks fit in one 51-byte packet');
  }
});

test('refuses duplicate IDs, malformed IDs and gateway-owned Asset IDs', () => {
  for (const queue of [['T2', 'T1', 'T2'], ['T01'], ['T0'], ['A1'], ['T1000000000000000']]) {
    assert.throws(() => encode(taskQueue(queue)));
  }
  const withAsset = { kind: 'taskQueue' as const, payload: { assetId: 'A1', queue: ['T1'] } };
  assert.throws(() => encode(withAsset));
});

test('refuses damaged Task queues before publishing any IDs', () => {
  for (const bytes of [
    [0x60, 0x20, 0x10, 0], // T1 followed by a zero gap
    [0x60, 0x20, 0x18, 0x10], // two more IDs in a queue with one slot left
    [0x60, 0x20, 0x1c, 0], // descending run crosses T0
    [0x60, 0x01], // nonzero padding after empty queue
  ]) assert.throws(() => decode(Uint8Array.from(bytes)));

  const packet = encode(taskQueue(['T5', 'T6', 'T7', 'T1', 'T999999999999999']));
  for (let end = 0; end < packet.length; end++) assert.throws(() => decode(packet.slice(0, end)));
  assert.throws(() => decode(Uint8Array.of(...packet, 0)));
});
