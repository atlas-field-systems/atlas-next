import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { decode, encode, loadNeuralCodec } from '@atlas/fieldlink-codec';

function fixture(name) {
  return JSON.parse(gunzipSync(readFileSync(new URL(name, import.meta.url))).toString('utf8'));
}

const records = fixture('./corpus.json.gz');
const literal = fixture('./literal-sizes.json.gz');
const sizes = records.map(record => encode(record).length);
const notes = records.map(({ kind, payload }, i) => ({
  text: kind === 'observation' ? payload.description : payload.reason,
  literal: literal[i], size: sizes[i],
})).filter(row => row.text !== undefined);
console.log(records.length + ' research records, 51-byte packets');
console.log(notes.filter(row => row.size < row.literal).length + ' of ' + notes.length + ' notes shrink. ' +
  notes.filter(row => row.size > 74).length + ' text-bearing records still exceed 74 bytes.');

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
const summary = [...summarize('literal', literal), ...summarize('static', sizes)];
const directory = process.env.ATLAS_NEURAL_MODEL_DIR ?? fileURLToPath(new URL('../.model', import.meta.url));
if (process.env.ATLAS_NEURAL_MODEL_DIR || ['frozen.bin', 'tokenizer.json'].some(file => existsSync(join(directory, file)))) {
  const codec = loadNeuralCodec(directory);
  const tail = [];
  const all = records.map((record, i) => {
    const calls = codec.neuralEncodeCalls;
    const start = performance.now();
    const bytes = codec.encode(record);
    const encoded = performance.now();
    const back = codec.decode(bytes);
    const decoded = performance.now();
    assert.deepEqual(back, decode(encode(record)), 'record ' + i);
    assert.ok(bytes.length <= sizes[i], 'growth in record ' + i);
    if (codec.neuralEncodeCalls > calls) {
      tail.push({ index: i, kind: record.kind, 'static B': sizes[i], 'selected B': bytes.length,
        'encode ms': Math.round(encoded - start), 'decode ms': Math.round(decoded - encoded) });
    }
    return bytes.length;
  });
  console.table(tail);
  const selected = tail.filter(row => row['selected B'] < row['static B']).length;
  console.log(selected + ' of ' + tail.length + ' tail notes sent as neural frames. Largest selected record: ' +
    Math.max(...all) + ' B.');
  summary.push(...summarize('static + neural', all));
} else console.log('Static-only benchmark (model absent). Run uv run --script fieldlink-codec/fetch-model.py to include neural.');
console.table(summary);
