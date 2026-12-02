// Number experiments for the throwaway Fieldlink codec. All profiles have a full-width fallback.
import type { NumKind } from './schema.ts';

type WriteBits = { bit(b: number): void; uint(v: number, width: number): void };
type ReadBits = { bit(): number; uint(width: number): number };

export type NumberExperiments = {
  decimal?: true;
  rice?: true;
  scaled?: true;
  literals?: true;
  float?: true;
  mantissa?: true;
};

export const nonNegative = new Set<NumKind>(['error', 'hError', 'angleError', 'angle360', 'fov', 'percent', 'unit']);
const format64 = { bytes: 8, exponent: 11, fraction: 52, bias: 1023 };
const format32 = { bytes: 4, exponent: 8, fraction: 23, bias: 127 };
type FloatFormat = typeof format64;
const raw = new DataView(new ArrayBuffer(8));

export function decimalForm(v: number): { k: number; n: number } | undefined {
  if (Object.is(v, -0)) return undefined;
  for (let k = 0; k <= 15; k++) {
    const n = Math.round(v * 10 ** k);
    if (Math.abs(n) > 2 ** 53) return undefined;
    if (n / 10 ** k === v) return { k, n };
  }
  return undefined;
}

export function bitWidth(n: number): number {
  const high = Math.floor(n / 2 ** 32);
  return high ? 64 - Math.clz32(high) : 32 - Math.clz32(n);
}

const preferredScale: Record<NumKind, number> = {
  lat: 7, lon: 7, metres: 3, error: 0, hError: 1, angle360: 2, angle90: 2, angleError: 0, fov: 1, percent: 0, unit: 2,
};

// Scale and inclusive-sign field width. The fallback supports all other exact values.
const scaledFields: Record<NumKind, readonly [scale: number, width: number][]> = {
  lat: [[7, 31], [5, 25]], lon: [[7, 32], [5, 26]],
  metres: [[3, 22], [1, 16]], error: [[0, 7]], hError: [[1, 8]],
  angle360: [[2, 16]], angle90: [[2, 15]], angleError: [[1, 7]],
  fov: [[1, 11]], percent: [[0, 7], [1, 10]], unit: [[2, 7]],
};

const widthCentre: Record<NumKind, number> = {
  lat: 28, lon: 29, metres: 18, error: 4, hError: 5, angle360: 15, angle90: 10, angleError: 2, fov: 10, percent: 7, unit: 7,
};

// Seven literals plus escape fit in 3 bits. Frequent error values from the calibration set.
const errorLiterals: Partial<Record<NumKind, readonly number[]>> = {
  hError: [3, 1.8, 5, 2.5, 1.2, 1.5, 2],
  error: [5, 3, 10, 8, 25, 100, 1],
  angleError: [1, 0.5, 2, 5, 10],
};

// An eight-exponent window for each unit. Subnormals, zero and outliers use raw IEEE bits.
const exponentFloor: Record<NumKind, number> = {
  lat: -1, lon: 0, metres: 4, error: 0, hError: -1, angle360: 1, angle90: -2, angleError: -3, fov: -1, percent: -1, unit: -7,
};

function ricePosition(width: number, kind: NumKind) {
  const delta = width - widthCentre[kind];
  return delta < 0 ? -2 * delta - 1 : 2 * delta;
}

function writeWidth(w: WriteBits, width: number, kind: NumKind, options: NumberExperiments) {
  if (!options.rice) {
    w.uint(width, 6);
    return;
  }

  // Zig-zag around the typical bit width, then capped Rice coding (k = 2).
  const zigzag = ricePosition(width, kind);
  const quotient = Math.floor(zigzag / 4);
  if (quotient >= 3) {
    w.uint(7, 3);
    w.uint(width, 6);
    return;
  }
  for (let i = 0; i < quotient; i++) w.bit(1);
  w.bit(0);
  w.uint(zigzag % 4, 2);
}

function readWidth(r: ReadBits, kind: NumKind, options: NumberExperiments): number {
  if (!options.rice) return r.uint(6);
  let quotient = 0;
  while (quotient < 3 && r.bit()) quotient++;
  if (quotient === 3) return r.uint(6);
  const zigzag = quotient * 4 + r.uint(2);
  return widthCentre[kind] + (zigzag % 2 === 0 ? zigzag / 2 : -(zigzag + 1) / 2);
}

function parts(value: number, format: FloatFormat) {
  if (format.bytes === 4) {
    raw.setFloat32(0, value);
    const word = raw.getUint32(0);
    return { sign: word >>> 31, exponent: (word >>> 23) & 0xff, fraction: word & 0x7fffff };
  }
  raw.setFloat64(0, value);
  const high = raw.getUint32(0);
  return { sign: high >>> 31, exponent: (high >>> 20) & 0x7ff, fraction: (high & 0xfffff) * 2 ** 32 + raw.getUint32(4) };
}

function fromParts(sign: number, exponent: number, fraction: number, format: FloatFormat): number {
  if (format.bytes === 4) {
    raw.setUint32(0, sign * 2 ** 31 + exponent * 2 ** 23 + fraction);
    return raw.getFloat32(0);
  }
  raw.setUint32(0, sign * 2 ** 31 + exponent * 2 ** 20 + Math.floor(fraction / 2 ** 32));
  raw.setUint32(4, fraction % 2 ** 32);
  return raw.getFloat64(0);
}

function floatPlan(value: number, format: FloatFormat, kind: NumKind, options: NumberExperiments) {
  const { sign, exponent, fraction } = parts(value, format);
  const signed = !nonNegative.has(kind);
  const offset = exponent - format.bias - exponentFloor[kind];
  const shortExponent = options.float && offset >= 0 && offset < 8 && (signed || sign === 0);
  // A small choice of suffix lengths avoids specifying an arbitrary bit count.
  const suffix = options.mantissa ? [24, 16, 8].find(n => n <= format.fraction && fraction % 2 ** n === 0) ?? 0 : 0;
  const shortMantissa = suffix !== 0;
  const both = options.float && options.mantissa;
  // Most floats fit the exponent window. Give its full-width mantissa the shortest tag.
  const flags = both ? shortExponent ? (shortMantissa ? 2 : 1) : 3 : Number(!!options.float || !!options.mantissa);
  const exponentBits = shortExponent ? 3 + Number(signed) : format.exponent + 1;
  const bits = flags + exponentBits + (shortMantissa ? 2 : 0) + format.fraction - suffix;
  return {
    bits,
    write(w: WriteBits) {
      if (both) {
        if (shortExponent) w.uint(shortMantissa ? 2 : 0, flags);
        else w.uint(shortMantissa ? 7 : 6, flags);
      } else if (options.float) w.bit(shortExponent ? 0 : 1);
      else if (options.mantissa) w.bit(Number(shortMantissa));
      if (!shortExponent || signed) w.bit(sign);
      w.uint(shortExponent ? offset : exponent, shortExponent ? 3 : format.exponent);
      if (shortMantissa) w.uint(suffix / 8 - 1, 2);
      w.uint(fraction / 2 ** suffix, format.fraction - suffix);
    },
  };
}

function readFloat(r: ReadBits, format: FloatFormat, kind: NumKind, options: NumberExperiments): number {
  let shortExponent = false;
  let shortMantissa = false;
  if (options.float && options.mantissa) {
    shortExponent = r.bit() === 0;
    if (!shortExponent) {
      shortExponent = r.bit() === 0;
      shortMantissa = shortExponent || r.bit() === 1;
    }
  } else if (options.float) shortExponent = r.bit() === 0;
  else if (options.mantissa) shortMantissa = r.bit() === 1;
  const sign = !shortExponent || !nonNegative.has(kind) ? r.bit() : 0;
  const exponent = shortExponent ? r.uint(3) + format.bias + exponentFloor[kind] : r.uint(format.exponent);
  const removed = shortMantissa ? 8 * (1 + r.uint(2)) : 0;
  const fraction = r.uint(format.fraction - removed) * 2 ** removed;
  return fromParts(sign, exponent, fraction, format);
}

function decimalPlan(value: number, kind: NumKind, options: NumberExperiments) {
  const d = decimalForm(value);
  if (!d) return undefined;
  const magnitude = Math.abs(d.n);
  const width = bitWidth(magnitude);
  const signed = !nonNegative.has(kind);
  const preferred = d.k === preferredScale[kind];
  const delta = d.k - preferredScale[kind];
  // Skip the preferred scale when writing the four-bit escape.
  const otherScale = delta > 0 ? d.k - 1 : d.k;
  const quotient = Math.floor(ricePosition(width, kind) / 4);
  const lengthBits = options.rice ? (quotient < 3 ? quotient + 3 : 9) : 6;
  const implicitHighBit = (options.decimal || options.rice) && width > 0 ? 1 : 0;
  return {
    bits: (options.decimal ? preferred ? 2 : 6 : 6) + Number(signed) + lengthBits + width - implicitHighBit,
    write(w: WriteBits) {
      if (options.decimal) {
        w.bit(0);
        w.bit(preferred ? 0 : 1);
        if (!preferred) w.uint(otherScale, 4);
      } else {
        w.uint(0, 2);
        w.uint(d.k, 4);
      }
      if (signed) w.bit(d.n < 0 ? 1 : 0);
      writeWidth(w, width, kind, options);
      if (implicitHighBit) w.uint(magnitude - 2 ** (width - 1), width - 1);
      else w.uint(magnitude, width);
    },
  };
}

function sharedPrefix(previous: number, next: number) {
  raw.setFloat64(0, previous);
  const prevHigh = raw.getUint32(0);
  const prevLow = raw.getUint32(4);
  raw.setFloat64(0, next);
  const high = raw.getUint32(0);
  const low = raw.getUint32(4);
  const leadingHigh = Math.clz32(prevHigh ^ high);
  const leading = leadingHigh === 32 ? 32 + Math.clz32(prevLow ^ low) : leadingHigh;
  return { high, low, leading: Math.min(43, leading) };
}

function readSharedPrefix(r: ReadBits, previous: number): number {
  const leading = 12 + r.uint(5);
  raw.setFloat64(0, previous);
  if (leading >= 32) {
    const remaining = 64 - leading;
    const highPrefix = Math.floor(raw.getUint32(4) / 2 ** remaining) * 2 ** remaining;
    raw.setUint32(4, highPrefix + r.uint(remaining));
  } else {
    const remaining = 32 - leading;
    const highPrefix = Math.floor(raw.getUint32(0) / 2 ** remaining) * 2 ** remaining;
    raw.setUint32(0, highPrefix + r.uint(remaining));
    raw.setUint32(4, r.uint(32));
  }
  return raw.getFloat64(0);
}

export function writeExactNumber(w: WriteBits, value: number, kind: NumKind, options: NumberExperiments, previous?: number) {
  const literals = options.literals ? errorLiterals[kind] : undefined;
  if (literals) {
    const index = literals.findIndex(literal => Object.is(literal, value));
    w.uint(index >= 0 ? index : 7, 3);
    if (index >= 0) return;
  }

  const binary32 = Object.is(Math.fround(value), value);
  const float = floatPlan(value, binary32 ? format32 : format64, kind, options);
  const decimal = decimalPlan(value, kind, options);
  const useDecimal = decimal !== undefined && decimal.bits <= float.bits + 2;
  const baseBits = useDecimal ? decimal.bits : float.bits + 2;

  const profiles = options.scaled ? scaledFields[kind] : [];
  const signed = Number(!nonNegative.has(kind));
  const selector = profiles.length === 2 ? 1 : 0;
  const fixed = Object.is(value, -0) ? [] : profiles.flatMap(([scale, width], index) => {
    const n = Math.round(value * 10 ** scale);
    return Number.isSafeInteger(n) && n / 10 ** scale === value && bitWidth(Math.abs(n)) <= width - signed ? [{ n, width, index }] : [];
  }).sort((a, b) => a.width - b.width);
  const scale = fixed[0];
  const useFixed = scale !== undefined && scale.width + selector <= baseBits;

  const prefix = previous === undefined ? undefined : sharedPrefix(previous, value);
  if (prefix) {
    const usePrefix = prefix.leading >= 12 && 69 - prefix.leading < (useFixed ? 1 + selector + scale.width : Number(options.scaled === true) + baseBits);
    w.bit(usePrefix ? 1 : 0);
    if (usePrefix) {
      w.uint(prefix.leading - 12, 5);
      if (prefix.leading < 32) w.uint(prefix.high % 2 ** (32 - prefix.leading), 32 - prefix.leading);
      w.uint(prefix.low % 2 ** (64 - Math.max(32, prefix.leading)), 64 - Math.max(32, prefix.leading));
      return;
    }
  }

  if (options.scaled) {
    w.bit(useFixed ? 0 : 1);
    if (useFixed) {
      w.uint(scale.index, selector);
      if (signed) w.bit(scale.n < 0 ? 1 : 0);
      w.uint(Math.abs(scale.n), scale.width - signed);
      return;
    }
  }
  if (useDecimal) decimal.write(w);
  else {
    w.uint(options.decimal ? (binary32 ? 2 : 3) : binary32 ? 1 : 2, 2);
    float.write(w);
  }
}

export function readExactNumber(r: ReadBits, kind: NumKind, options: NumberExperiments, previous?: number): number {
  const literals = options.literals ? errorLiterals[kind] : undefined;
  if (literals) {
    const index = r.uint(3);
    if (index !== 7) return literals[index];
  }
  if (previous !== undefined && r.bit()) return readSharedPrefix(r, previous);

  const signed = !nonNegative.has(kind);
  if (options.scaled && r.bit() === 0) {
    const profiles = scaledFields[kind];
    const [scale, width] = profiles[profiles.length === 2 ? r.bit() : 0];
    const negative = signed && r.bit() === 1;
    const magnitude = r.uint(width - Number(signed));
    return (negative ? -magnitude : magnitude) / 10 ** scale;
  }

  const form = options.decimal ? (r.bit() === 0 ? 0 : 1 + r.bit()) : r.uint(2);
  if (form !== 0) return readFloat(r, form === 1 ? format32 : format64, kind, options);

  let scale = preferredScale[kind];
  if (!options.decimal) scale = r.uint(4);
  else if (r.bit()) {
    const other = r.uint(4);
    scale = other < scale ? other : other + 1;
  }
  const negative = signed && r.bit() === 1;
  const width = readWidth(r, kind, options);
  const implicit = (options.decimal || options.rice) && width > 0;
  const magnitude = implicit ? 2 ** (width - 1) + r.uint(width - 1) : r.uint(width);
  return (negative ? -magnitude : magnitude) / 10 ** scale;
}
