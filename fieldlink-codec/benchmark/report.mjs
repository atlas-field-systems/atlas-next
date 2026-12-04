import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { encode } from '@atlas/fieldlink-codec';

const file = new URL('./corpus.json.gz', import.meta.url);
const records = JSON.parse(gunzipSync(readFileSync(file)).toString('utf8'));
const sizes = records.map(record => encode(record).length).sort((a, b) => a - b);
console.log(sizes.length + ' research records, 51-byte packets');
console.table([0, 8, 14].map(overhead => {
  const capacity = 51 - overhead;
  const packets = bytes => Math.ceil(bytes / capacity);
  const wireBytes = bytes => bytes + packets(bytes) * overhead;
  const over = sizes.filter(bytes => bytes > capacity).length;
  const p95 = sizes[Math.ceil(0.95 * sizes.length) - 1];
  const max = sizes.at(-1);
  return {
    'overhead B': overhead, 'over one packet': over,
    'over %': (100 * over / sizes.length).toFixed(2),
    'p95 wire B': wireBytes(p95), 'max wire B': wireBytes(max),
    'max packets': packets(max), 'total packets': sizes.reduce((sum, bytes) => sum + packets(bytes), 0),
  };
}));
