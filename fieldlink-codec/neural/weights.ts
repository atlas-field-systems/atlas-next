import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { endianness } from 'node:os';
import { join } from 'node:path';
import profile from './profile.json' with { type: 'json' };

export function verifiedFile(directory: string, name: 'frozen.bin' | 'tokenizer.json') {
  const bytes = readFileSync(join(directory, name));
  const expected = name === 'frozen.bin' ? profile.frozen : profile.files[name];
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error('Fieldlink neural profile SHA-256 mismatch for ' + name);
  }
  return bytes;
}

export const width = 960, hidden = 2560, heads = 15, headWidth = 64, kvHeads = 5;
export const kvWidth = kvHeads * headWidth, vocab = 49152, windowSize = 128;

// The hash pins dimensions, layout, endianness, lookup tables and quantized weights.
export function readWeights(directory: string) {
  const bytes = verifiedFile(directory, 'frozen.bin');
  let offset = bytes.byteOffset + 10 * 4; // ten little-endian header words
  function words(count: number) {
    const view = Buffer.from(bytes.buffer, offset, count * 4);
    if (endianness() === 'BE') view.swap32();
    offset += view.length;
    return new Int32Array(view.buffer, view.byteOffset, count);
  }
  function matrix(rows: number, columns: number) {
    const scales = words(rows);
    const data = new Int8Array(bytes.buffer, offset, rows * columns);
    offset += data.length;
    return { scales, data, columns };
  }
  const cosine = words(windowSize * headWidth / 2), sine = words(cosine.length);
  const exp = words(5121), embedding = matrix(vocab, width), finalNorm = words(width);
  const layers = Array.from({ length: 32 }, () => ({
    norm: words(width), query: matrix(width, width), key: matrix(kvWidth, width),
    value: matrix(kvWidth, width), output: matrix(width, width), ffNorm: words(width),
    gate: matrix(hidden, width), up: matrix(hidden, width), down: matrix(width, hidden),
    keys: new Int32Array(windowSize * kvWidth), values: new Int32Array(windowSize * kvWidth),
  }));
  return { cosine, sine, exp, embedding, finalNorm, layers };
}
export type Weights = ReturnType<typeof readWeights>;
export type Matrix = Weights['embedding'];
