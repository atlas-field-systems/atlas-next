// All constants ship with the codec. No sample, run state or dictionary negotiation at decode.
import { Reader, Writer } from './bits.ts';
import { RangeDecoder, RangeEncoder } from './range.ts';
import { decodeMixed, encodeMixed, mixedTableCosts, modernLegacyModel, modernModes, type ModernMode } from './modern-text.ts';
import model from './english-model.json' with {type:'json'};

export const textModes = ['packed', 'range', 'fragments'] as const;
export const allTextModes = [...textModes, ...modernModes];
export type TextCodec = {
  encode: (bytes: Uint8Array) => Writer;
  decode: (reader: Reader, bytes: number) => Uint8Array;
};
export type TextMode = typeof textModes[number] | ModernMode | 'raw' | TextCodec;

// ASCII letters, digits, and space fill 63 slots. Slot 63 quotes a byte.
const alphabet = ' abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
const utf8 = new TextEncoder();
const unicode = new TextDecoder('utf-8', {ignoreBOM:true, fatal:true});

function bytesOf(s: string) {
  if (s.isWellFormed()) return utf8.encode(s);
  const bytes = new Uint8Array(1 + 2 * s.length);
  bytes[0] = 255; // impossible first byte of UTF-8
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < s.length; i++) view.setUint16(1 + 2*i, s.charCodeAt(i));
  return bytes;
}
function stringOf(bytes: Uint8Array) {
  if (bytes[0] !== 255) return unicode.decode(bytes);
  if (bytes.length % 2 !== 1) throw new Error('invalid quoted UTF-16');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let s = '';
  for (let i = 1; i < bytes.length; i += 2) s += String.fromCharCode(view.getUint16(i));
  return s;
}

const fragmentBytes = model.fragments.map(s => utf8.encode(s));
const byFirst = Array.from({length:128}, (_, b) => fragmentBytes
  .map((bytes, index) => ({bytes, index})).filter(entry => entry.bytes[0] === b)
  .sort((a,b) => b.bytes.length - a.bytes.length));

function writeFragments(w: Writer, bytes: Uint8Array) {
  for (let i = 0; i < bytes.length;) {
    const b = bytes[i];
    const match = byFirst[b]?.find(entry => entry.bytes.every((v,j) => bytes[i+j] === v));
    if (match) {
      w.uint(128 + match.index, 8);
      i += match.bytes.length;
    } else {
      if (b >= 128) w.uint(255, 8);
      w.uint(b, 8);
      i++;
    }
  }
}

function compileLegacy(data: {frequencies: number[][]; pairs: number[]}) {
  return {
    cdfs: data.frequencies.map(row => {
      const sums = [0];
      for (const f of row) sums.push(sums[sums.length - 1] + f);
      return sums;
    }),
    pairs: new Map(data.pairs.map((pair, i) => [pair, i + 28])),
  };
}
const legacy = { range: compileLegacy(model), 'modern-range': compileLegacy(modernLegacyModel) };
type RangeMode = 'range' | ModernMode | TextCodec;

function nextHistory(history: number, b: number) {
  const lower = b | 32;
  const group = lower >= 97 && lower <= 122 ? lower - 96 : b === 32 ? 0 : 27;
  return history % 28 * 28 + group;
}
const initialHistory = 27 * 28 + 27;

function encodeRange(bytes: Uint8Array, mode: RangeMode) {
  if (typeof mode === 'object') return mode.encode(bytes);
  if (mode !== 'range' && mode !== 'modern-range') return encodeMixed(bytes, mode);
  const data = legacy[mode];
  const coder = new RangeEncoder();
  let history = initialHistory;
  for (const byte of bytes) {
    const symbol = byte >= 32 && byte <= 126 ? byte - 32 : 95;
    coder.symbol(data.cdfs[data.pairs.get(history) ?? history % 28], symbol);
    if (symbol === 95) coder.interval(byte, byte + 1, 256);
    history = nextHistory(history, byte);
  }
  coder.symbol(data.cdfs[data.pairs.get(history) ?? history % 28], 96);
  return coder.finish();
}

function decodeRange(r: Reader, mode: RangeMode, bytes: number) {
  if (typeof mode === 'object') return mode.decode(r, bytes);
  if (mode !== 'range' && mode !== 'modern-range') return decodeMixed(r, mode, bytes);
  const data = legacy[mode];
  const coder = new RangeDecoder(r);
  const output = [];
  let history = initialHistory;
  while (output.length <= 128 * (bytes + 2)) {
    const symbol = coder.symbol(data.cdfs[data.pairs.get(history) ?? history % 28]);
    if (symbol === 96) return Uint8Array.from(output);
    const byte = symbol === 95 ? coder.uniform(256) : symbol + 32;
    output.push(byte);
    history = nextHistory(history, byte);
  }
  throw new Error('arithmetic field missing EOS');
}

function isRange(mode: TextMode): mode is RangeMode {
  return mode !== 'raw' && mode !== 'packed' && mode !== 'fragments';
}

export function writeStaticText(w: Writer, mode: TextMode, s: string, terminal = false) {
  const bytes = bytesOf(s);
  if (isRange(mode)) {
    const encoded = encodeRange(bytes, mode);
    if (terminal) return w.append(encoded);
    const payload = encoded.done();
    w.uvar(payload.length);
    for (const b of payload) w.uint(b,8);
    return;
  }
  w.uvar(bytes.length);
  if (mode === 'fragments') return writeFragments(w,bytes);
  for (const b of bytes) {
    if (mode === 'raw') { w.uint(b,8); continue; }
    const slot = alphabet.indexOf(String.fromCharCode(b));
    w.uint(slot < 0 ? 63 : slot,6);
    if (slot < 0) w.uint(b,8);
  }
}

export function readStaticText(r: Reader, mode: TextMode, terminal = false) {
  if (terminal && isRange(mode)) {
    const remaining = Math.ceil((r.bytes.length * 8 - r.pos) / 8);
    if (!remaining) throw new Error('missing terminal text');
    const value = stringOf(decodeRange(r, mode, remaining));
    r.pos = r.bytes.length * 8;
    return value;
  }
  const size = r.uvar();
  if (!Number.isSafeInteger(size) || size > (r.bytes.length*8-r.pos+1)*8) throw new Error('invalid text length');
  if (isRange(mode) || mode === 'raw') {
    if (size*8 > r.bytes.length*8-r.pos) throw new Error('short text payload');
    const bytes = Uint8Array.from({length:size}, () => r.uint(8));
    return stringOf(mode === 'raw' ? bytes : decodeRange(new Reader(bytes), mode, size));
  }
  const bytes: number[] = [];
  while (bytes.length < size) {
    if (mode === 'packed') {
      const slot = r.uint(6);
      bytes.push(slot === 63 ? r.uint(8) : alphabet.charCodeAt(slot));
    } else {
      const token = r.uint(8);
      if (token < 128) bytes.push(token);
      else if (token === 255) bytes.push(r.uint(8));
      else bytes.push(...fragmentBytes[token-128]);
    }
  }
  if (bytes.length !== size) throw new Error('fragment crosses field end');
  return stringOf(Uint8Array.from(bytes));
}

export const tableCosts = {
  packed: alphabet.length,
  range: legacy.range.cdfs.length*legacy.range.cdfs[0].length*2 + 28*28,
  'modern-range': legacy['modern-range'].cdfs.length*legacy['modern-range'].cdfs[0].length*2 + 28*28,
  ...mixedTableCosts,
  fragments: fragmentBytes.reduce((sum,b) => sum + b.length, 0) + 2*(fragmentBytes.length+1),
};
