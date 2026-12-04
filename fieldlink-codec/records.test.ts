import assert from 'node:assert/strict';
import test from 'node:test';
import { encode, decode, type FieldlinkRecord } from '@atlas/fieldlink-codec';

// Hand-written #110 records from bf9b3638, adapted to Protocol short IDs.
const examples: [number, FieldlinkRecord][] = [
  [2, { kind: 'position', payload: { latitude: 42.6528391, longitude: -73.756262, altitude: 152.437, heading: 271.35 } }],
  [3, { kind: 'camera', payload: { bearing: 271.35, elevation: -35, fovX: 84, fovY: 62.2 } }],
  [4, { kind: 'setting', payload: { name: 'pause', value: true } }],
  [5, { kind: 'commandAvailability', payload: { availableCommands: ['land', 'move-to'] } }],
  [7, { kind: 'task', payload: { taskId: 'T999999999999999', assetId: 'A42', state: 'queued',
    command: { name: 'move-to', latitude: 42.65412834019283, longitude: -73.75398102938475, altitude: -0 } } }],
  [7, { kind: 'task', payload: { taskId: 'T87', assetId: 'A42', state: 'failed', command: { name: 'return-home' },
    reason: 'battery below return threshold' } }],
  [8, { kind: 'registration', payload: { description: { type: 'quadcopter', reports: ['camera', 'battery', 'camera'],
    commands: ['return-home', 'takeoff', 'land', 'move-to'], settings: ['pause', 'pause'] }, availableCommands: ['takeoff', 'land'] } }],
];
for (const [header, record] of examples) {
  test(record.kind + ' preserves the reported fields and their order', () => {
    const bytes = encode(record);
    assert.equal(bytes[0] >> 4, header);
    assert.deepEqual(decode(bytes), record);
    assert.ok(bytes.length <= 51);
    assert.throws(() => decode(bytes.subarray(0, -1)));
    assert.throws(() => decode(Uint8Array.of(...bytes, 0)));
  });
}

test('availability uses Protocol bit N for Command N', () => {
  for (const [bit, command] of ['move-to', 'return-home', 'takeoff', 'land'].entries()) {
    assert.deepEqual(encode({ kind: 'commandAvailability', payload: { availableCommands: [command] } }),
      Uint8Array.of(0x50 | (1 << bit)));
  }
});

test('unbounded altitude preserves finite binary64 values across the exponent range', () => {
  for (let exponent = -1074; exponent <= 1023; exponent += 7) {
    const altitude = (exponent % 2 ? Math.PI / 2 : -Math.SQRT2) * 2 ** exponent;
    const record = { kind: 'position' as const, payload: { latitude: -0, longitude: 180, altitude, heading: 0 } };
    assert.deepEqual(decode(encode(record)), record);
  }
});
