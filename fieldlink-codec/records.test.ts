import assert from 'node:assert/strict';
import test from 'node:test';
import { encode, decode, type FieldlinkRecord } from '@atlas/fieldlink-codec';

// Hand-written #110 records from bf9b3638, adapted to Protocol short IDs.
const examples: [number, FieldlinkRecord][] = [
  [2, { kind: 'position', payload: { latitude: 42.6528391, longitude: -73.756262, altitude: 152.437, heading: 271.35 } }],
  [3, { kind: 'camera', payload: { bearing: 271.35, elevation: -35, fovX: 84, fovY: 62.2 } }],
  [4, { kind: 'setting', payload: { name: 'pause', value: true } }],
  [5, { kind: 'commandAvailability', payload: { availableCommands: ['move-to', 'land'] } }],
  [7, { kind: 'task', payload: { taskId: 'T999999999999999', assetId: 'A42', state: 'queued',
    command: { name: 'move-to', latitude: 42.65412834019283, longitude: -73.75398102938475, altitude: -0 } } }],
  [11, { kind: 'task', payload: { taskId: 'T87', assetId: 'A42', state: 'failed', command: { name: 'return-home' },
    reason: 'battery below return threshold' } }],
  [8, { kind: 'registration', payload: { description: { type: 'quadcopter', reports: ['camera', 'battery', 'camera'],
    commands: ['return-home', 'takeoff', 'land', 'move-to'], settings: ['pause', 'pause'] }, availableCommands: ['takeoff', 'land'] } }],
];
for (const [header, record] of examples) {
  test(record.kind + ' round-trips its fields', () => {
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

test('multi-Command availability fits in the header byte and decodes in Protocol order', () => {
  const record = { kind: 'commandAvailability' as const, payload: { availableCommands: ['land', 'move-to'] } };
  assert.deepEqual(encode(record), Uint8Array.of(0x59));
  assert.deepEqual(decode(Uint8Array.of(0x59)).payload, { availableCommands: ['move-to', 'land'] });
});

test('registration rejects availability outside the Asset description in either direction', () => {
  const description = { type: 'sensor', reports: [], commands: [], settings: [] };
  assert.throws(() => encode({ kind: 'registration', payload: { description, availableCommands: ['land'] } }), /Asset description/);
  assert.throws(() => decode(Uint8Array.of(0x8c, 0, 0, 2, 0)), /Asset description/);
});

test('Position uses the shortest exact form for a rounded decimal product', () => {
  const record = { kind: 'position' as const, payload: { latitude: 3, longitude: 0, altitude: 38132340888698.88, heading: 0 } };
  assert.equal(encode(record).length, 14);
  assert.deepEqual(decode(encode(record)), record);
});

test('standalone availability checks the supplied Asset description in both directions', () => {
  const record = { kind: 'commandAvailability' as const, payload: { availableCommands: ['land'] } };
  const description = { type: 'sensor', commands: [], reports: [], settings: [] };
  assert.throws(() => encode(record, description), /Asset description/);
  assert.throws(() => decode(Uint8Array.of(0x58), description), /Asset description/);
  const supported = { ...description, commands: ['land'] };
  assert.deepEqual(decode(encode(record, supported), supported), record);
});

test('Position packs four signed zeros into seven bytes', () => {
  const record = { kind: 'position' as const, payload: { latitude: -0, longitude: 0, altitude: -0, heading: 0 } };
  const bytes = encode(record);
  assert.equal(bytes.length, 7);
  assert.deepEqual(decode(bytes), record);
});

test('refuses a battery zero encoded with a redundant magnitude bit or as binary32', () => {
  assert.throws(() => decode(Uint8Array.of(0, 0, 128)));
  assert.throws(() => decode(Uint8Array.of(4, 0, 0, 0, 0)));
});
