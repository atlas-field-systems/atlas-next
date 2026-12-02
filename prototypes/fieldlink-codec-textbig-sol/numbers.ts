// Exact numeric alternatives for the throwaway combined wire layouts.
import { bitsFor, type Reader, type Writer } from './bits.ts';
import type { NumKind } from './schema.ts';

export type Grid = [scale: number, min: number, width: number];
export type KindTable = { scale?: number; grids?: Grid[]; literals?: number[]; exponent?: number; centre?: number };
export type Tables = Partial<Record<NumKind, KindTable>>;
export type NumberOptions = {
  native?: boolean; implicit?: boolean; scales?: boolean; fixed?: boolean;
  literals?: boolean; exponents?: boolean; suffixes?: boolean; rice?: boolean;
};

export const native: Record<NumKind, Grid> = {
  lat: [7, -9e8, 31], lon: [7, -18e8, 32], metres: [3, -(2 ** 23), 24],
  angle360: [2, 0, 16], angle90: [2, -9000, 15], fov: [1, 0, 11],
  error: [1, 0, 10], hError: [1, 0, 10], angleError: [1, 0, 8],
  percent: [1, 0, 10], unit: [2, 0, 7],
};
export const nonNegative = new Set<NumKind>(['error', 'hError', 'angleError', 'angle360', 'fov', 'percent', 'unit']);
const raw = new DataView(new ArrayBuffer(8));

export function decimal(value: number) {
  if (Object.is(value, -0)) return;
  for (let scale = 0; scale <= 15; scale++) {
    const n = Math.round(value * 10 ** scale);
    if (!Number.isSafeInteger(n)) return;
    if (n / 10 ** scale === value) return { scale, n, width: bitsFor(Math.abs(n) + 1) };
  }
}

export function gridCode(value: number, [scale, min, width]: Grid) {
  if (Object.is(value, -0)) return;
  const n = Math.round(value * 10 ** scale);
  if (Number.isSafeInteger(n) && n / 10 ** scale === value && n >= min && n - min < 2 ** width) return n - min;
}

function gridsFor(kind: NumKind, options: NumberOptions, table: KindTable) {
  if (options.fixed && table.grids?.length) return table.grids;
  return options.native ? [native[kind]] : [];
}

const binary32 = { bits: 32, fraction: 23, exponent: 8, bias: 127 };
const binary64 = { bits: 64, fraction: 52, exponent: 11, bias: 1023 };
type Format = typeof binary64;

function floatParts(value: number, format: Format) {
  if (format === binary32) {
    raw.setFloat32(0, value);
    const word = raw.getUint32(0);
    return { sign: word >>> 31, exponent: (word >>> 23) & 255, fraction: word & 0x7fffff };
  }
  raw.setFloat64(0, value);
  const high = raw.getUint32(0);
  return { sign: high >>> 31, exponent: (high >>> 20) & 0x7ff, fraction: (high & 0xfffff) * 2 ** 32 + raw.getUint32(4) };
}

function fromFloatParts(sign: number, exponent: number, fraction: number, format: Format) {
  if (format === binary32) {
    raw.setUint32(0, sign * 2 ** 31 + exponent * 2 ** 23 + fraction);
    return raw.getFloat32(0);
  }
  raw.setUint32(0, sign * 2 ** 31 + exponent * 2 ** 20 + Math.floor(fraction / 2 ** 32));
  raw.setUint32(4, fraction % 2 ** 32);
  return raw.getFloat64(0);
}

function floatPlan(value: number, format: Format, signed: boolean, floor: number | undefined, trim: boolean) {
  const { sign, exponent, fraction } = floatParts(value, format);
  const offset = floor === undefined ? -1 : exponent - format.bias - floor;
  const short = offset >= 0 && offset < 8 && exponent > 0 && exponent < 2 ** format.exponent - 1 && (signed || sign === 0);
  const omit = trim ? [24, 16, 8].find(n => n <= format.fraction && fraction % 2 ** n === 0) ?? 0 : 0;
  const tagBits = floor !== undefined && trim ? short ? (omit ? 2 : 1) : 3 : Number(floor !== undefined || trim);
  const signBits = Number(!short || signed);
  return {
    bits: tagBits + signBits + (short ? 3 : format.exponent) + (omit ? 2 : 0) + format.fraction - omit,
    write(w: Writer) {
      if (floor !== undefined && trim) w.uint(short ? (omit ? 2 : 0) : omit ? 7 : 6, tagBits);
      else if (floor !== undefined) w.bit(Number(!short));
      else if (trim) w.bit(Number(omit > 0));
      if (signBits) w.bit(sign);
      w.uint(short ? offset : exponent, short ? 3 : format.exponent);
      if (omit) w.uint(omit / 8 - 1, 2);
      w.uint(fraction / 2 ** omit, format.fraction - omit);
    },
  };
}

function readFloat(r: Reader, format: Format, signed: boolean, floor: number | undefined, trim: boolean) {
  let short = floor !== undefined && r.bit() === 0;
  let omit = false;
  if (trim) {
    if (floor === undefined) omit = r.bit() === 1;
    else if (!short) {
      short = r.bit() === 0;
      omit = short || r.bit() === 1;
    }
  }
  const sign = !short || signed ? r.bit() : 0;
  const exponent = short && floor !== undefined ? r.uint(3) + floor + format.bias : r.uint(format.exponent);
  const removed = omit ? (r.uint(2) + 1) * 8 : 0;
  if (removed > format.fraction) throw new Error('invalid float suffix');
  return fromFloatParts(sign, exponent, r.uint(format.fraction - removed) * 2 ** removed, format);
}

export function zig(n: number) { return n >= 0 ? 2 * n : -2 * n - 1; }
export function unzig(n: number) { return n % 2 === 0 ? n / 2 : -(n + 1) / 2; }

function decimalPlan(value: number, signed: boolean, preferred: number | undefined, implicit: boolean, centre: number | undefined) {
  const d = decimal(value);
  if (!d) return;
  const omit = implicit && d.width > 0 ? 1 : 0;
  const rice = centre === undefined ? 12 : zig(d.width - centre);
  const q = Math.floor(rice / 4);
  const widthBits = centre === undefined ? 6 : q < 3 ? q + 3 : 9;
  const scaleBits = preferred === undefined ? 4 : d.scale === preferred ? 1 : 5;
  return {
    bits: scaleBits + Number(signed) + widthBits + d.width - omit,
    write(w: Writer) {
      if (preferred === undefined) w.uint(d.scale, 4);
      else {
        w.bit(Number(d.scale !== preferred));
        if (d.scale !== preferred) w.uint(d.scale > preferred ? d.scale - 1 : d.scale, 4);
      }
      if (signed) w.bit(Number(d.n < 0));
      if (centre === undefined) w.uint(d.width, 6);
      else if (q < 3) {
        w.uint(2 ** (q + 1) - 2, q + 1);
        w.uint(rice % 4, 2);
      } else {
        w.uint(7, 3);
        w.uint(d.width, 6);
      }
      w.uint(Math.abs(d.n) - (omit ? 2 ** (d.width - 1) : 0), d.width - omit);
    },
  };
}

function readDecimal(r: Reader, signed: boolean, preferred: number | undefined, implicit: boolean, centre: number | undefined) {
  let scale = preferred;
  if (scale === undefined) scale = r.uint(4);
  else if (r.bit()) {
    const other = r.uint(4);
    scale = other < scale ? other : other + 1;
  }
  const negative = signed && r.bit() === 1;
  let width: number;
  if (centre === undefined) width = r.uint(6);
  else {
    let q = 0;
    while (q < 3 && r.bit()) q++;
    width = q < 3 ? centre + unzig(q * 4 + r.uint(2)) : r.uint(6);
  }
  if (width < 0 || width > 53) throw new Error('invalid decimal width');
  const omit = implicit && width > 0;
  const magnitude = omit ? 2 ** (width - 1) + r.uint(width - 1) : r.uint(width);
  return (negative ? -magnitude : magnitude) / 10 ** scale;
}

export function numberPlan(value: number, kind: NumKind, options: NumberOptions, table: KindTable = {}) {
  const signed = !nonNegative.has(kind);
  const format = Object.is(Math.fround(value), value) ? binary32 : binary64;
  const floating = floatPlan(value, format, signed, options.exponents ? table.exponent : undefined, !!options.suffixes);
  const d = decimalPlan(value, signed, options.scales ? table.scale : undefined, !!options.implicit, options.rice ? table.centre : undefined);
  const useDecimal = d !== undefined && d.bits + (options.implicit ? 1 : 2) <= floating.bits + 2;
  const coreBits = useDecimal ? d.bits + (options.implicit ? 1 : 2) : floating.bits + 2;
  const grids = gridsFor(kind, options, table);
  const gridSelector = bitsFor(grids.length);
  let fixed: { index: number; width: number; code: number } | undefined;
  for (const [index, grid] of grids.entries()) {
    const code = gridCode(value, grid);
    if (code !== undefined && grid[2] + gridSelector <= coreBits && (!fixed || grid[2] < fixed.width)) {
      fixed = { index, width: grid[2], code };
    }
  }
  const literals = options.literals ? table.literals : undefined;
  const literal = literals?.findIndex(n => Object.is(n, value)) ?? -1;
  return {
    bits: literal >= 0 ? 3 : (literals?.length ? 3 : 0) + Number(grids.length > 0) + (fixed ? fixed.width + gridSelector : coreBits),
    write(w: Writer) {
      if (literals?.length) {
        w.uint(literal < 0 ? 7 : literal, 3);
        if (literal >= 0) return;
      }
      if (grids.length) w.bit(Number(fixed !== undefined));
      if (fixed) {
        w.uint(fixed.index, gridSelector);
        w.uint(fixed.code, fixed.width);
      } else if (useDecimal) {
        w.uint(0, options.implicit ? 1 : 2);
        d.write(w);
      } else {
        w.uint((options.implicit ? 2 : 1) + Number(format === binary64), 2);
        floating.write(w);
      }
    },
  };
}

export function readNumber(r: Reader, kind: NumKind, options: NumberOptions, table: KindTable = {}) {
  const literals = options.literals ? table.literals : undefined;
  if (literals?.length) {
    const i = r.uint(3);
    if (i !== 7) {
      const literal = literals[i];
      if (literal === undefined) throw new Error('invalid error literal');
      return literal;
    }
  }
  const grids = gridsFor(kind, options, table);
  if (grids.length && r.bit()) {
    const [scale, min, width] = grids[r.uint(bitsFor(grids.length))];
    return (r.uint(width) + min) / 10 ** scale;
  }
  const signed = !nonNegative.has(kind);
  const form = options.implicit ? (r.bit() === 0 ? 0 : 1 + r.bit()) : r.uint(2);
  if (form === 0) return readDecimal(r, signed, options.scales ? table.scale : undefined, !!options.implicit, options.rice ? table.centre : undefined);
  return readFloat(r, form === 1 ? binary32 : binary64, signed, options.exponents ? table.exponent : undefined, !!options.suffixes);
}

export function floatExponent(value: number) {
  const format = Object.is(Math.fround(value), value) ? binary32 : binary64;
  const { exponent } = floatParts(value, format);
  if (exponent > 0 && exponent < 2 ** format.exponent - 1) return exponent - format.bias;
}
