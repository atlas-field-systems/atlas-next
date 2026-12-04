import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import test from 'node:test';
import { decode, encode, loadNeuralCodec, type FieldlinkRecord } from '@atlas/fieldlink-codec';
import { modelDirectory, skipModel } from './neural/model-test-path.ts';
import vectors from './neural/tail-vectors.json' with { type: 'json' };

test('a static-only receiver identifies a frame that requires the neural profile', () => {
  assert.throws(() => decode(Buffer.from(vectors['57'], 'hex')), /requires the neural profile/);
  assert.throws(() => loadNeuralCodec(new URL('./missing-model', import.meta.url).pathname), /ENOENT/);
});

test('all corpus records round-trip with independent neural tail frames and no growth', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory);
  const records = JSON.parse(gunzipSync(readFileSync(new URL('./benchmark/corpus.json.gz', import.meta.url)))
    .toString()) as FieldlinkRecord[];
  // Reference arithmetic wires (full360) with #148 headers, tier 1 and the research bounded ending.
  const expected = new Map(Object.entries(vectors).map(([i, hex]) => [Number(i), Buffer.from(hex, 'hex')]));
  for (const [i, record] of records.entries()) {
    const lower = encode(record);
    const frame = codec.encode(record);
    assert.deepEqual(Buffer.from(frame), expected.get(i) ?? Buffer.from(lower), 'frame ' + i);
    assert.ok(frame.length <= lower.length, 'growth in record ' + i);
    assert.deepEqual(codec.decode(frame), decode(lower), 'decoded record ' + i);
  }
  assert.equal(codec.neuralEncodeCalls, 8);
  for (const escape of ['\uD800', '\u{50000}']) {
    const reason = 'The drive cut out near the end of the run. '.repeat(25) + escape;
    const record = { kind: 'taskStateReport' as const, payload: { taskId: 'T1', state: 'failed' as const, reason } };
    const lower = encode(record);
    assert.ok(lower.length > 74);
    assert.deepEqual(codec.encode(record), lower);
    assert.deepEqual(codec.decode(lower), record);
  }
  assert.equal(codec.neuralEncodeCalls, 10);
  // Canonical arithmetic for "battery below return threshold", but the static frame is below the gate.
  assert.throws(() => codec.decode(Buffer.from("a01a29a03554261aa25f18", 'hex')), /Noncanonical neural tier choice/);
  assert.throws(() => codec.decode(Buffer.concat([expected.get(57)!, Buffer.of(0)])), /end marker/);
});
