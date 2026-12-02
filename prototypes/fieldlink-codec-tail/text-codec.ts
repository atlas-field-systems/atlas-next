// All constants ship with the codec. No sample, run state or dictionary negotiation at decode.
import { Reader, Writer } from './bits.ts';
import model from './english-model.json' with {type:'json'};

export const textModes = ['packed', 'range', 'fragments'] as const;
export type TextMode = typeof textModes[number] | 'raw';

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

const cdfs = model.frequencies.map(row => {
  const sums = [0];
  for (const f of row) sums.push(sums.at(-1)! + f);
  return sums;
});
const pairRows = new Map(model.pairs.map((pair, i) => [pair, i+28]));
function nextHistory(history: number, b: number) {
  const lower = b | 32;
  const group = lower >= 97 && lower <= 122 ? lower - 96 : b === 32 ? 0 : 27;
  return history % 28 * 28 + group;
}
const initialHistory = 27 * 28 + 27; // two non-letter, non-space start contexts
const distribution = (history: number) => cdfs[pairRows.get(history) ?? history % 28];

// Integer arithmetic coding with a 16-bit inclusive interval and E1/E2/E3 renormalization.
// The byte-count frame delimits the last partial byte. EOS delimits decoded output.
function arithmeticEncode(bytes: Uint8Array) {
  const out = new Writer();
  let low = 0, high = 65535, deferred = 0, history = initialHistory;
  function emit(bit: number) {
    out.bit(bit);
    while (deferred > 0) { out.bit(1-bit); deferred--; }
  }
  function interval(start: number, end: number, total: number) {
    const range = high-low+1;
    high = low + Math.floor(range*end/total)-1;
    low += Math.floor(range*start/total);
    for (;;) {
      if (high < 32768) emit(0);
      else if (low >= 32768) { emit(1); low -= 32768; high -= 32768; }
      else if (low >= 16384 && high < 49152) { deferred++; low -= 16384; high -= 16384; }
      else break;
      low *= 2; high = high*2+1;
    }
  }
  for (let i = 0; i <= bytes.length; i++) {
    const b = bytes[i];
    const symbol = i === bytes.length ? 96 : b >= 32 && b <= 126 ? b-32 : 95;
    const cdf = distribution(history);
    interval(cdf[symbol], cdf[symbol+1], cdf[97]);
    if (symbol === 95) interval(b,b+1,256);
    history = nextHistory(history,b);
  }
  deferred++;
  emit(low < 16384 ? 0 : 1);
  return out.done();
}

function arithmeticDecode(bytes: Uint8Array) {
  const r = new Reader(bytes);
  const bit = () => r.pos < bytes.length*8 ? r.bit() : 0;
  let low = 0, high = 65535, value = 0, history = initialHistory;
  for (let i = 0; i < 16; i++) value = 2*value + bit();
  function position(total: number) {
    return Math.floor(((value-low+1)*total-1)/(high-low+1));
  }
  function advance(start: number, end: number, total: number) {
    const range = high-low+1;
    high = low + Math.floor(range*end/total)-1;
    low += Math.floor(range*start/total);
    for (;;) {
      let shift: number;
      if (high < 32768) shift = 0;
      else if (low >= 32768) shift = 32768;
      else if (low >= 16384 && high < 49152) shift = 16384;
      else break;
      low = (low-shift)*2; high = (high-shift)*2+1; value = (value-shift)*2 + bit();
    }
  }
  const output: number[] = [];
  // Every symbol probability in the fixed table is below 7/8, so 64 bytes
  // of output per input byte also leaves room for initialization/termination.
  while (output.length <= 64*(bytes.length+2)) {
    const cdf = distribution(history);
    const pos = position(cdf[97]);
    let left = 0, right = 97;
    while (right-left > 1) {
      const mid = (left+right) >> 1;
      if (cdf[mid] <= pos) left = mid; else right = mid;
    }
    if (left === 96) return Uint8Array.from(output);
    advance(cdf[left],cdf[left+1],cdf[97]);
    let b = left+32;
    if (left === 95) { b = position(256); advance(b,b+1,256); }
    output.push(b);
    history = nextHistory(history,b);
  }
  throw new Error('arithmetic field missing EOS');
}

export function writeStaticText(w: Writer, mode: TextMode, s: string) {
  const bytes = bytesOf(s);
  if (mode === 'range') {
    const payload = arithmeticEncode(bytes);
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

export function readStaticText(r: Reader, mode: TextMode) {
  const size = r.uvar();
  if (!Number.isSafeInteger(size) || size > (r.bytes.length*8-r.pos+1)*8) throw new Error('invalid text length');
  if (mode === 'range' || mode === 'raw') {
    if (size*8 > r.bytes.length*8-r.pos) throw new Error('short text payload');
    const bytes = Uint8Array.from({length:size}, () => r.uint(8));
    return stringOf(mode === 'raw' ? bytes : arithmeticDecode(bytes));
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
  range: cdfs.length*cdfs[0].length*2 + 28*28, // uint16 CDF + direct uint8 context lookup
  fragments: fragmentBytes.reduce((sum,b) => sum + b.length, 0) + 2*(fragmentBytes.length+1),
};
