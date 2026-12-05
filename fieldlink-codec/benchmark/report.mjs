import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { encode, loadNeuralCodec, neuralThreshold } from '@atlas/fieldlink-codec';
import { records, expectedRecords, literalSizes, modelDirectory, skipModel } from './fixtures.mjs';

const { values } = parseArgs({ options: { 'all-tail-notes': { type: 'boolean' } } });
const sizes = records.map(record => encode(record).length);
const notes = records.map(({ kind, payload }, i) => ({
  text: kind === 'observation' ? payload.description : payload.reason,
  literal: literalSizes[i], size: sizes[i],
})).filter(row => row.text !== undefined);
console.log(records.length + ' research records, 51-byte packets');
console.log(notes.filter(row => row.size < row.literal).length + ' of ' + notes.length + ' notes shrink. ' +
  notes.filter(row => row.size > neuralThreshold).length + ' text-bearing records still exceed ' + neuralThreshold + ' bytes.');

function summarize(tier, lengths) {
  const sorted = lengths.toSorted((a, b) => a - b);
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  const max = sorted.at(-1);
  return [0, 8, 14].map(overhead => {
    const capacity = 51 - overhead;
    const packets = bytes => Math.ceil(bytes / capacity);
    const wireBytes = bytes => bytes + packets(bytes) * overhead;
    const over = lengths.filter(bytes => bytes > capacity).length;
    return {
      tier, 'overhead B': overhead, 'over one packet': over,
      'over %': (100 * over / lengths.length).toFixed(2),
      'p95 wire B': wireBytes(p95), 'max wire B': wireBytes(max),
      'max packets': packets(max), 'total packets': lengths.reduce((sum, bytes) => sum + packets(bytes), 0),
    };
  });
}
const summary = [...summarize('literal', literalSizes), ...summarize('static', sizes)];
if (!skipModel) {
  const allTailNotes = values['all-tail-notes'];
  const codec = loadNeuralCodec(modelDirectory, allTailNotes ? { maxEncodeTokens: Number.MAX_SAFE_INTEGER } : {});
  console.log(allTailNotes ? 'Work limit raised to cover all tail notes.' : 'Default work limit (64 tokens).');
  const tail = [];
  const all = records.map((record, i) => {
    const crossings = codec.neuralThresholdCrossings;
    const calls = codec.neuralEncodeCalls;
    const start = performance.now();
    const bytes = codec.encode(record);
    const encoded = performance.now();
    const back = codec.decode(bytes);
    const decoded = performance.now();
    assert.deepEqual(back, expectedRecords[i], 'record ' + i);
    assert.ok(bytes.length <= sizes[i], 'growth in record ' + i);
    if (codec.neuralThresholdCrossings > crossings) {
      tail.push({ index: i, kind: record.kind, 'static B': sizes[i], 'selected B': bytes.length,
        'ran model': codec.neuralEncodeCalls > calls,
        'encode ms': Math.round(encoded - start), 'decode ms': Math.round(decoded - encoded) });
    }
    return bytes.length;
  });
  console.table(tail);
  const selected = tail.filter(row => row['selected B'] < row['static B']).length;
  console.log(codec.neuralThresholdCrossings + ' notes crossed the threshold. The model encoded ' +
    codec.neuralEncodeCalls + ' notes. ' + selected + ' neural frames selected. Largest selected record: ' +
    Math.max(...all) + ' B.');
  summary.push(...summarize('static + neural', all));
} else console.log('Static-only benchmark (model absent). Run uv run --script fieldlink-codec/fetch-model.py to include neural.');
console.table(summary);
