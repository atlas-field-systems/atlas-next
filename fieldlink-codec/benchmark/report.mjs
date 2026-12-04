import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { encode } from '@atlas/fieldlink-codec';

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
console.table([...summarize('literal', literal), ...summarize('static', sizes)]);
