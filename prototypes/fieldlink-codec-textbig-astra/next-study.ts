import assert from 'node:assert/strict';
import { validate } from '../../protocol/index.ts';
import { decode } from './atlas-codec.ts';
import { Reader, Writer } from './bits.ts';
import { fitBoundIndices } from './bound-indices.ts';
import boundIndices from './bound-indices.json' with {type:'json'};
import type { Example } from './corpus.ts';
import { bestMethods, decodeNext, encodeNext, methodName, nextMethods, nextProfile } from './next-codec.ts';
import { readQueue, readRelativeId, writeQueue, writeRelativeId } from './queue-id.ts';
import { changeIds, issueIds, sizeStats } from './tail-study.ts';
import { verifyProfile, type Accuracy } from './verify.ts';

type Obj = Record<string, unknown>;

function checkNextEdges() {
  assert.deepEqual(fitBoundIndices(), boundIndices);
  let checks = 1;
  for (const ids of [[], [0], [2 ** 32 - 1], [0, 2 ** 32 - 1, 0], [999, 1004, 1001, 1003], [8, 8, 8],
    Array.from({length: 300}, (_, i) => i + 126), Array.from({length: 300}, (_, i) => 10_000 - i)]) {
    for (const encoding of ['gaps', 'runs', 'adaptive'] as const) {
      const w = new Writer();
      w.uint(3, 2);
      writeQueue(w, ids, encoding);
      w.uint(9, 4);
      const r = new Reader(w.done());
      assert.equal(r.uint(2), 3);
      assert.deepEqual(readQueue(r, ids.length, encoding), ids);
      assert.equal(r.uint(4), 9);
      checks++;
    }
  }
  for (const previous of [0, 127, 128, 16383, 16384, 2 ** 32 - 1]) for (const id of [0, 1, 126, 128, 2 ** 32 - 1]) {
    const w = new Writer();
    writeRelativeId(w, previous, id);
    assert.equal(readRelativeId(new Reader(w.done()), previous), id);
    checks++;
  }
  for (const method of bestMethods) for (const reason of ['', 'A12 B001 1230', '\uFEFF水\uD800', 'a'.repeat(1000)]) {
    const record = {taskId: method.fields === 'current' ? 'not-a-uuid' : 2 ** 32 - 1, state: 'failed', reason};
    const decoded = decodeNext(encodeNext('taskStateReport', record, method).bytes);
    assert.deepEqual(decoded, {type: 'taskStateReport', record});
    checks++;
  }
  for (const method of bestMethods.filter(m => m.fields === 'current')) {
    for (const millis of [-1, 0, 2 ** 35 - 1, 2 ** 35]) {
      for (const [minor, orientation, rounded] of [[4, 359.9, 0], [0.0005, 359.9, 359.9]]) {
        const observation = {
          observedAt: new Date(Date.UTC(2026, 0, 1) + millis).toISOString(),
          detectedKind: 'person',
          sensor: 'human',
          description: 'Gate B008',
          objectId: 'object',
          threadId: 'track',
          measurement: {type: 'point', latitude: 42, longitude: -73,
            horizontalError: {type: 'ellipse', semiMajor: 34.4, semiMinor: minor, orientation}},
        };
        const back = decodeNext(encodeNext('observation', observation, method).bytes);
        const profile = nextProfile('observation', method.fidelity, method.compactBounds, method.ellipseOrientation);
        assert.deepEqual(validate('observation', back.record), []);
        verifyProfile('observation', observation, back.record, profile);
        const decoded = back.record as typeof observation;
        assert.equal(decoded.measurement.horizontalError.orientation, method.ellipseOrientation ? rounded : orientation);
        checks++;
      }
    }
  }
  assert.throws(() => decodeNext(Uint8Array.of(255)), /unknown Atlas next layout/);
  return checks + 1;
}

export function queueSensitivity(examples: Example[], inputs: Obj[], issued: number) {
  const methods = nextMethods.filter(m => m.fidelity === 'bounded' && m.fields === 'proposed'
    && ['Combined layouts', 'Queue signed gaps', 'Queue runs', 'Queue shortest form'].includes(m.name));
  const queues = examples.flatMap((example, index) => example.type === 'taskQueue' && example.source === 'generated'
    ? [{name: example.name, input: inputs[index]}] : []);
  return (['as issued', '4-way interleaved, reversed', '20-bit dispersed', 'late contiguous'] as const).flatMap(scenario =>
    methods.map(method => {
      const measured = queues.map(({name, input: original}) => {
        const remap = (id: number) => {
          if (scenario === '4-way interleaved, reversed') return 4 * (issued - 1 - id);
          if (scenario === '20-bit dispersed') return (Math.imul(id, 0x9e3779b1) >>> 0) % 2 ** 20;
          if (scenario === 'late contiguous') return id + 2 ** 28;
          return id;
        };
        const record = {assetId: remap(original.assetId as number), queue: (original.queue as number[]).map(remap)};
        const wire = encodeNext('taskQueue', record, method);
        assert.deepEqual(decodeNext(wire.bytes).record, record);
        return {name, count: record.queue.length, bytes: wire.bytes.length};
      });
      return {scenario, method: method.name, ...sizeStats(measured.map(row => row.bytes)),
        outliers: measured.filter(row => row.bytes > 51)};
    }));
}

export function runNextStudy(examples: Example[]) {
  const edgeChecks = checkNextEdges();
  const {inputs, originals, issued} = issueIds(examples);
  const accuracy: Accuracy = {};
  const legacyRejections = new Set<number>();
  const rows = [];
  const outliers: {example: number; method: string; bytes: number; bits: number; spans: {path: string; bits: number}[]}[] = [];
  for (const method of nextMethods) for (const [example, e] of examples.entries()) {
    const name = methodName(method);
    const input = method.fields === 'current' ? e.record : inputs[example];
    const profile = nextProfile(e.type, method.fidelity, method.compactBounds, method.ellipseOrientation);
    try {
      const wire = encodeNext(e.type, input, method);
      assert.equal(wire.spans.reduce((sum, span) => sum + span.bits, 0), wire.bits);
      const back = decodeNext(wire.bytes);
      assert.equal(back.type, e.type);
      verifyProfile(e.type, input, back.record, profile, accuracy);
      const legacy = method.fields === 'current' ? back.record : changeIds(back.record as Obj, id => originals[id as number]);
      assert.deepEqual(validate(e.type, legacy), []);
      verifyProfile(e.type, e.record, legacy, profile);
      if (bestMethods.includes(method)) {
        if (!legacyRejections.has(wire.bytes[0])) {
          assert.throws(() => decode(wire.bytes), /unknown Atlas layout/);
          legacyRejections.add(wire.bytes[0]);
        }
        if (wire.bytes.length > 51) {
          outliers.push({example, method: name, bytes: wire.bytes.length, bits: wire.bits, spans: wire.spans});
        }
      }
      rows.push({example, method: name, context: false, bytes: wire.bytes.length, ok: true});
    } catch (error) {
      rows.push({example, method: name, context: false, bytes: NaN, ok: false, problem: String(error)});
    }
  }
  return {rows, outliers, edgeChecks: edgeChecks + legacyRejections.size, legacyTagsRejected: legacyRejections.size, accuracy, queueSensitivity: queueSensitivity(examples, inputs, issued)};
}
