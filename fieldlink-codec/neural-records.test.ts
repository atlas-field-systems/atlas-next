import assert from 'node:assert/strict';
import { closeSync, copyFileSync, mkdtempSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { decode, encode, loadNeuralCodec } from '@atlas/fieldlink-codec';
import { records, expectedRecords, modelDirectory, skipModel } from './benchmark/fixtures.mjs';
import vectors from './neural/tail-vectors.json' with { type: 'json' };

test('a static-only receiver identifies a frame that requires the neural profile', () => {
  assert.throws(() => decode(Buffer.from(vectors['57'], 'hex')), /requires the neural profile/);
  assert.throws(() => loadNeuralCodec(new URL('./missing-model', import.meta.url).pathname), /ENOENT/);
});

test('an invalid encode token limit is rejected before loading the model', () => {
  for (const maxEncodeTokens of [-1, 0.5, NaN, Infinity]) {
    assert.throws(() => loadNeuralCodec(modelDirectory, { maxEncodeTokens }), /maxEncodeTokens/);
  }
});

test('the public loader rejects neural weights with a changed byte at the expected size', { skip: skipModel }, t => {
  const directory = mkdtempSync(join(tmpdir(), 'atlas-fieldlink-model-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const weights = join(directory, 'frozen.bin');
  copyFileSync(join(modelDirectory, 'tokenizer.json'), join(directory, 'tokenizer.json'));
  copyFileSync(join(modelDirectory, 'frozen.bin'), weights);
  const fd = openSync(weights, 'r+');
  try {
    const byte = Buffer.alloc(1);
    assert.equal(readSync(fd, byte, 0, 1, 0), 1);
    byte[0] ^= 1;
    assert.equal(writeSync(fd, byte, 0, 1, 0), 1);
  } finally {
    closeSync(fd);
  }
  assert.throws(() => loadNeuralCodec(directory), /SHA-256 mismatch for frozen\.bin/);
});

test('damaged neural frames above the token cap are rejected before inference', { skip: skipModel }, t => {
  const getExports = Object.getOwnPropertyDescriptor(WebAssembly.Instance.prototype, 'exports')?.get;
  assert.ok(getExports);
  let inferenceCalls = 0;
  const mockExports = t.mock.getter(WebAssembly.Instance.prototype, 'exports', function (this: WebAssembly.Instance) {
    const wasm: unknown = getExports.call(this);
    assert.ok(wasm && typeof wasm === 'object' && 'forward' in wasm);
    const forward = wasm.forward;
    assert.ok(typeof forward === 'function');
    return {
      ...wasm,
      forward(...args: number[]) {
        inferenceCalls++;
        const result: unknown = Reflect.apply(forward, undefined, args);
        return result;
      },
    };
  });
  const codec = loadNeuralCodec(modelDirectory);
  mockExports.mock.restore();
  inferenceCalls = 0;
  for (const hex of [
    'a01bf82bae856702af0ed58973ae8e80', // The context-boundary vector with its count changed to 105.
    'a01bf80000017d7830b0', // Claims 100,000,000 tokens.
  ]) {
    assert.throws(() => codec.decode(Buffer.from(hex, 'hex')), /Neural token count exceeds 104/);
    assert.equal(inferenceCalls, 0);
  }
  assert.deepEqual(codec.decode(Buffer.from(vectors['57'], 'hex')), expectedRecords[57]);
  assert.ok(inferenceCalls > 0);
});

test('a requested encode limit above 104 still sends longer notes without inference', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: Number.MAX_SAFE_INTEGER });
  const record = { kind: 'taskStateReport' as const, payload: {
    taskId: 'T1', state: 'failed' as const, reason: ' fence'.repeat(105),
  } };
  const lower = encode(record);
  assert.ok(lower.length > 74);
  assert.deepEqual(codec.encode(record), lower);
  assert.equal(codec.neuralEncodeCalls, 0);
});

test('the default work limit keeps the 76-token note static and accepts a neural frame from a peer', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory);
  const record = records[2976];
  const lower = encode(record);
  assert.equal(lower.length, 99);
  const frame = codec.encode(record);
  assert.deepEqual(frame, lower);
  assert.equal(codec.neuralEncodeCalls, 0);
  assert.equal(codec.neuralThresholdCrossings, 1);
  assert.deepEqual(decode(frame), record);
  assert.deepEqual(codec.decode(Buffer.from(vectors['2976'], 'hex')), record);
});

test('a zero work limit counts tail notes without running the model', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 0 });
  for (const record of records) assert.deepEqual(codec.encode(record), encode(record));
  assert.equal(codec.neuralEncodeCalls, 0);
  assert.equal(codec.neuralThresholdCrossings, 8);
});

test('over the work limit, a literal smaller than static is sent unchanged (D355)', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 1 });
  const record = { kind: 'taskStateReport' as const, payload: {
    taskId: 'T1', state: 'failed' as const, reason: '目'.repeat(90),
  } };
  const frame = codec.encode(record);
  assert.ok(frame.length > 74);
  assert.equal(frame[0] >> 4, 1, 'literal Task state report header');
  assert.deepEqual(frame, encode(record));
  assert.equal(codec.neuralEncodeCalls, 0);
  assert.deepEqual(codec.decode(frame), record);
});

test('a long digit run falls back within the work of sending the lower tier', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 1 });
  const record = { kind: 'taskStateReport' as const, payload: {
    taskId: 'T1', state: 'failed' as const, reason: '1'.repeat(32_768),
  } };
  function measure(encodeRecord: typeof encode) {
    const start = process.threadCpuUsage();
    const frame = encodeRecord(record);
    const { user, system } = process.threadCpuUsage(start);
    return { frame, micros: user + system };
  }
  const lower = measure(encode);
  const limited = measure(codec.encode);
  assert.deepEqual(limited.frame, lower.frame);
  // Compare thread CPU on the same input. Allow headroom for timer resolution and JIT warmup.
  assert.ok(limited.micros <= 10 * lower.micros + 100_000,
    `limited encoder took ${limited.micros} µs, static encoder took ${lower.micros} µs`);
});

test('all corpus records round-trip with independent neural tail frames and no growth', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 76 });
  // Reference arithmetic wires (full360) with #148 headers, tier 1 and the research bounded ending.
  const expected = new Map(Object.entries(vectors).map(([i, hex]) => [Number(i), Buffer.from(hex, 'hex')]));
  let largestFrame = 0;
  for (const [i, record] of records.entries()) {
    const lower = encode(record);
    const frame = codec.encode(record);
    assert.deepEqual(Buffer.from(frame), expected.get(i) ?? Buffer.from(lower), 'frame ' + i);
    assert.ok(frame.length <= lower.length, 'growth in record ' + i);
    largestFrame = Math.max(largestFrame, frame.length);
    assert.deepEqual(codec.decode(frame), expectedRecords[i], 'decoded record ' + i);
  }
  assert.equal(largestFrame, 74);
  assert.equal(codec.neuralThresholdCrossings, 8);
  assert.equal(codec.neuralEncodeCalls, 8);
  // Canonical arithmetic for "battery below return threshold", but the static frame is below the gate.
  assert.throws(() => codec.decode(Buffer.from("a01a29a03554261aa25f18", 'hex')), /Noncanonical neural tier choice/);
  // The same arithmetic stream with its redundant suffix.
  assert.throws(() => codec.decode(Buffer.from('a01a29a03554261aa25f12', 'hex')), /Noncanonical neural text/);
  assert.throws(() => codec.decode(Buffer.concat([expected.get(57)!, Buffer.of(0)])), /end marker/);
});

test('a one-token Observation uses the smaller complete frame', { skip: skipModel }, () => {
  const codec = loadNeuralCodec(modelDirectory, { maxEncodeTokens: 1 });
  const reading = { value: Math.PI, error: 0 };
  const record = { kind: 'observation' as const, payload: {
    observedAt: '2026-11-29T22:41:09.502Z', sensor: 'camera', detectedKind: 'unknown',
    measurement: { type: 'bearing-range' as const, observer: {
      latitude: Math.PI, longitude: Math.E, horizontalError: { type: 'circle' as const, radius: 0 }, altitude: reading,
    }, azimuth: reading, elevation: reading, range: reading },
    objectId: 'O111111111111111', threadId: 'A1111111111111.11111111', confidence: 0.064, description: 'H',
  } };
  assert.equal(encode(record).length, 87);
  const frame = codec.encode(record);
  assert.equal(frame.length, 86);
  assert.deepEqual(codec.decode(frame), record);

  const tie = { ...record, payload: { ...record.payload, confidence: 0.025 } };
  const literal = encode(tie);
  assert.equal(literal.length, 86);
  assert.deepEqual(codec.encode(tie), literal);
  assert.equal(codec.neuralEncodeCalls, 2);
  // Same tied Observation, with H's canonical one-token arithmetic field.
  const tiedNeural = Buffer.from(
    'cb594ebebf5083da594a18512b6909ed26a10d3b2388940003da594a18512b69080007b4b29430a256d2100047' +
    'b4b29430a256d210000f6965286144ada42000e185ce3f1ddc970d08cb1e8e226eac831e5698160880', 'hex');
  assert.equal(tiedNeural.length, literal.length);
  assert.throws(() => codec.decode(tiedNeural), /Noncanonical neural tier choice/);
});
