/// <reference path="./table.d.ts" />
import table from './medium.table';
import { RangeDecoder, RangeEncoder } from './range.ts';

const order = 5;
const endOfNote = 256;
const historyBase = 256 ** order;

// One packed array of symbol/frequency pairs avoids a JS object per pair on the Asset.
function loadModel() {
  let position = 0;
  function varint() {
    let value = 0;
    for (let scale = 1; position < table.length; scale *= 128) {
      const byte = table[position++];
      value += (byte % 128) * scale;
      if (byte < 128) return value;
    }
    throw new Error('Incomplete static table');
  }
  if (varint() !== order || varint() !== 10) throw new Error('Invalid static table');
  const count = varint();
  const offsets = new Map<number, number>();
  // Each stored integer occupied at least one byte in the file.
  const entries = new Uint32Array(table.length);
  let next = 0, key = 0;
  for (let i = 0; i < count; i++) {
    key += varint();
    offsets.set(key, next);
    const size = varint();
    entries[next++] = size;
    const start = next;
    let total = 0;
    for (let j = 0; j < size; j++) {
      entries[next++] = varint();
      const frequency = varint();
      entries[next++] = frequency;
      total += frequency;
    }
    let shift = 0;
    while ((total >> shift) > 30000) shift++;
    for (let j = start + 1; j < next; j += 2) entries[j] = Math.max(1, entries[j] >> shift);
  }
  if (position !== table.length) throw new Error('Trailing static table data');
  return { offsets, entries };
}

let model: ReturnType<typeof loadModel>;
class Note {
  private history = 0;
  private depth = 0;
  private excluded = new Uint8Array(endOfNote + 1);

  constructor() { model ??= loadModel(); }

  // PPM exclusion: an escape backs off one context byte and removes the
  // symbols that were already offered. At order -1 the rest are equiprobable.
  symbol(stream: RangeEncoder | RangeDecoder, value?: number): number {
    this.excluded.fill(0);
    const { entries, offsets } = model;
    for (let k = this.depth; k >= 0; k--) {
      const base = 256 ** k;
      const offset = offsets.get(base + this.history % base);
      if (offset === undefined) continue;
      const end = offset + 1 + 2 * entries[offset];
      let total = 0, unique = 0;
      for (let j = offset + 1; j < end; j += 2) {
        if (this.excluded[entries[j]]) continue;
        total += entries[j + 1];
        unique++;
      }
      if (!unique) continue;
      const limit = total + unique;
      const point = stream instanceof RangeDecoder ? stream.point(limit) : undefined;
      let start = 0;
      for (let j = offset + 1; j < end; j += 2) {
        const symbol = entries[j];
        if (this.excluded[symbol]) continue;
        const stop = start + entries[j + 1];
        if (point === undefined ? symbol === value : point < stop) {
          stream.narrow(start, stop, limit);
          return this.remember(symbol);
        }
        this.excluded[symbol] = 1;
        start = stop;
      }
      stream.narrow(total, limit, limit);
    }
    const remaining = this.excluded.reduce((n, excluded) => n + 1 - excluded, 0);
    if (!remaining) throw new Error('Invalid static text escape');
    const point = stream instanceof RangeDecoder ? stream.point(remaining) : undefined;
    let rank = 0;
    for (let symbol = 0; symbol <= endOfNote; symbol++) {
      if (this.excluded[symbol]) continue;
      if (point === undefined ? symbol === value : point === rank) {
        stream.narrow(rank, rank + 1, remaining);
        return this.remember(symbol);
      }
      rank++;
    }
    throw new Error('Invalid static text symbol');
  }

  private remember(symbol: number) {
    this.history = (this.history * 256 + symbol) % historyBase;
    this.depth = Math.min(this.depth + 1, order);
    return symbol;
  }
}

export function compress(bytes: Uint8Array) {
  const note = new Note(), stream = new RangeEncoder();
  for (const byte of bytes) note.symbol(stream, byte);
  note.symbol(stream, endOfNote);
  return stream.finish();
}

export function decompress(bytes: Uint8Array, expected: number) {
  const note = new Note(), stream = new RangeDecoder(bytes);
  // Do not allocate from an untrusted count before decoding its bytes.
  const result: number[] = [];
  while (result.length <= expected) {
    const symbol = note.symbol(stream);
    if (symbol === endOfNote) {
      if (result.length === expected) return Uint8Array.from(result);
      break;
    }
    result.push(symbol);
  }
  throw new Error('Static text length mismatch');
}
