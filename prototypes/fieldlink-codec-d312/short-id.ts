// Core supplies the value. Reading a Fieldlink record has no allocator dependency.
import { Writer, Reader } from './bits.ts';

export const idWidths = [16, 24, 32, 'varint'] as const;
export type IdWidth = typeof idWidths[number];

export function checkId(n: unknown, bits = 32): number {
  if (typeof n !== 'number' || !Number.isInteger(n) || Object.is(n, -0) || n < 0 || n >= 2 ** bits) {
    throw new RangeError('ID outside issuance range');
  }
  return n;
}

export function writeId(w: Writer, width: IdWidth, n: number) {
  checkId(n, width === 'varint' ? 32 : width);
  if (width !== 'varint') return w.uint(n, width);
  while (n >= 128) {
    w.uint(128 + n % 128, 8);
    n = Math.floor(n / 128);
  }
  w.uint(n, 8);
}

export function readId(r: Reader, width: IdWidth) {
  if (width !== 'varint') return r.uint(width);
  let n = 0;
  for (let shift = 0; shift <= 28; shift += 7) {
    const b = r.uint(8);
    if (shift === 28 && b >= 16) throw new RangeError('ID above uint32');
    n += (b % 128) * 2 ** shift;
    if (b < 128) return n;
  }
  throw new RangeError('unterminated ID');
}
