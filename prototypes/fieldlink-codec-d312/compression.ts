import { bitsFor, type Reader, type Writer } from './bits.ts';
import type { NumberOptions, Tables } from './numbers.ts';

export type Code = { symbol: number; code: number; width: number };
export type Compression = {
  numbers?: NumberOptions; tables?: Tables;
  epoch?: 35 | 36;
  uuid4?: boolean; gamma?: boolean; compactBounds?: boolean; ellipseOrientation?: boolean;
  presence?: Code[]; tags?: Code[];
  corners?: 'prefix' | 'adaptive';
};

export function writeSymbol(w: Writer, symbol: number, codes: readonly Code[]) {
  const match = codes.find(c => c.symbol === symbol);
  if (!match) throw new Error('symbol absent from codebook');
  w.uint(match.code, match.width);
}

export function readSymbol(r: Reader, codes: readonly Code[]) {
  const max = Math.max(...codes.map(c => c.width));
  let code = 0;
  for (let width = 1; width <= max; width++) {
    code = code * 2 + r.bit();
    const match = codes.find(c => c.width === width && c.code === code);
    if (match) return match.symbol;
  }
  throw new Error('invalid prefix code');
}

export function writeLength(w: Writer, count: number, gamma = false) {
  if (!gamma) return w.uvar(count);
  const width = bitsFor(count + 2);
  w.uint(0, width - 1);
  w.uint(count + 1, width);
}

export function readLength(r: Reader, gamma = false) {
  if (!gamma) return r.uvar();
  let width = 0;
  while (r.bit() === 0) {
    if (++width > 52) throw new Error('invalid length');
  }
  return 2 ** width + r.uint(width) - 1;
}
