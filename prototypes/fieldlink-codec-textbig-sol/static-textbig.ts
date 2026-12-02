// Throwaway static character and word-conditioned range model. Binary tables are little-endian.
import { readFileSync } from 'node:fs';
import type { Reader } from './bits.ts';
import { RangeDecoder, RangeEncoder } from './range.ts';

const alphabet = " abcdefghijklmnopqrstuvwxyz.,'-:;/!?()\"%+&=_[]$#@*\\<>|~`^{}";
const start = 60, end = 61, escape = 62, digit = 63;
const alphabetSize = 64;
const mask24 = 0xffffff;
const wordSeed = 0x9e3779b9;
const rowBytes = 12;
const wordOrder = 9;
const longWidths = [10, 12, 16] as const;
const orders = 10 + longWidths.length;
const headerBytes = 20 + 8 * orders;
const baseLo = 16777619;
const baseHi = 65599;
function power(base: number, length: number) {
  let result = 1;
  for (let i = 0; i < length; i++) result = Math.imul(result, base);
  return result;
}
const longContexts = longWidths.map(width => ({width, loPower: power(baseLo, width), hiPower: power(baseHi, width)}));
const mixture = 1 << 20;
const precision = 12000;
const tokens = new Uint8Array(256).fill(escape);
for (let i = 0; i < alphabet.length; i++) tokens[alphabet.charCodeAt(i)] = i;
for (let i = 65; i <= 90; i++) tokens[i] = i - 64;
for (let i = 48; i <= 57; i++) tokens[i] = digit;

export const budgets = ['128k', '1m', '10m', '100m', 'largest'] as const;
export type Budget = typeof budgets[number];

export type TableName = Budget | `${Budget}-char`;
export function isTableName(value: unknown): value is TableName {
  return budgets.some(budget => value === budget || value === `${budget}-char`);
}
export const settings = [
  {name: 'interpolated', smoothing: 2, words: 0, wordCeiling: 0, endEvery: 96, repeat: 0},
  {name: 'interpolated with repeat', smoothing: 2, words: 0, wordCeiling: 0, endEvery: 96, repeat: 64},
  {name: 'character with more backoff', smoothing: 6, words: 0, wordCeiling: 0, endEvery: 64, repeat: 64},
  {name: 'character with less backoff', smoothing: 1, words: 0, wordCeiling: 0, endEvery: 128, repeat: 32},
  {name: 'word context with repeat', smoothing: 2, words: 4, wordCeiling: 1024, endEvery: 96, repeat: 64},
  {name: 'soft word context', smoothing: 5, words: 12, wordCeiling: 1024, endEvery: 96, repeat: 0},
  {name: 'capped word context', smoothing: 2, words: 4, wordCeiling: 256, endEvery: 96, repeat: 64},
  {name: 'smaller word contribution', smoothing: 2, words: 4, wordCeiling: 96, endEvery: 96, repeat: 0},
] as const;
type Setting = typeof settings[number];

function letter(token: number) { return token >= 1 && token <= 26; }
class History {
  lo = 0;
  hi = 0;
  length = 0;
  word = wordSeed;
  previousWord = 0;
  last = start;
  prior = start;
  casing = 0;
  readonly repeat = new Map<number, number>();
  readonly ring = new Uint8Array(16);
  readonly longLo = new Uint32Array(longWidths.length);
  readonly longHi = new Uint32Array(longWidths.length);

  caseRow() {
    if (letter(this.last)) return this.casing;
    if (this.last === start || this.last === 34 || this.last === 35 || this.last === 27) return 4;
    if (this.last === 0 && (this.prior === 27 || this.prior === 34 || this.prior === 35)) return 4;
    if (this.last === 30 || this.last === 29) return 5;
    return this.last === 0 ? 6 : 7;
  }
  update(token: number, upper: boolean, adapt: boolean, useLong: boolean) {
    if (useLong) {
      for (let i = 0; i < longContexts.length; i++) {
        const {width, loPower, hiPower} = longContexts[i];
        const old = this.length < width ? 0 : this.ring[(this.length - width) & 15];
        this.longLo[i] = Math.imul(this.longLo[i], baseLo) + token - Math.imul(old, loPower);
        this.longHi[i] = Math.imul(this.longHi[i], baseHi) + token - Math.imul(old, hiPower);
      }
      this.ring[this.length & 15] = token;
    }
    if (adapt && this.length >= 4) this.repeat.set(this.lo, token);
    if (letter(token)) {
      this.casing = upper ? (letter(this.last) ? 2 : 1) : (letter(this.last) && this.casing ? 3 : 0);
      this.word = Math.imul(this.word ^ token, 16777619) >>> 0;
    } else {
      this.previousWord = token === 0 && letter(this.last) ? this.word : 0;
      this.word = wordSeed;
    }
    this.prior = this.last;
    this.last = token;
    this.hi = ((this.hi << 6) | (this.lo >>> 18)) & mask24;
    this.lo = ((this.lo << 6) | token) & mask24;
    this.length++;
  }
}

type Section = {index: number; count: number; pool: number};
export class StaticTable {
  readonly view: DataView;
  readonly sections: Section[] = [];

  constructor(budget: TableName) {
    const path = new URL('./.models/' + budget + '.bin', import.meta.url);
    let data: Uint8Array;
    try { data = readFileSync(path); }
    catch (error) { throw new Error(`Cannot read text model .models/${budget}.bin. See MODEL-SOURCES.md to build it.`, {cause: error}); }
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    if (data.length < headerBytes || this.view.getUint32(0, false) !== 0x53544232) throw new Error('Invalid STB2 model header');
    let index = headerBytes;
    for (let order = 0; order < orders; order++) {
      const count = this.view.getUint32(20 + 8 * order, true);
      const bytes = this.view.getUint32(24 + 8 * order, true);
      const pool = index + count * rowBytes;
      this.sections.push({index, count, pool});
      index = pool + bytes;
    }
    if (index !== data.length || this.sections[0].count !== 1) throw new Error('Invalid STB2 model sections');
  }

  row(order: number, lo: number, hi: number) {
    const {index, count} = this.sections[order];
    let left = 0, right = count;
    while (left < right) {
      const mid = (left + right) >>> 1;
      const offset = index + mid * rowBytes;
      const rowHi = this.view.getUint32(offset + 4, true);
      const rowLo = this.view.getUint32(offset, true) & mask24;
      if (rowHi === hi && rowLo === lo) return offset;
      if (rowHi < hi || (rowHi === hi && rowLo < lo)) left = mid + 1;
      else right = mid;
    }
    return -1;
  }
}

class Predictor {
  private readonly history = new History();
  private readonly probabilities = new Uint32Array(alphabetSize);
  private readonly cdf = new Uint32Array(alphabetSize + 1);

  private readonly table: StaticTable;
  private readonly setting: Setting;
  private readonly useLong: boolean;

  constructor(table: StaticTable, setting: Setting) {
    this.table = table;
    this.setting = setting;
    this.useLong = table.sections.slice(10).some(section => section.count !== 0);
  }

  private addRow(order: number, row: number, mass: number, smoothing: number) {
    if (row < 0 || mass === 0) return mass;
    const {view, sections} = this.table;
    const length = view.getUint8(row + 3);
    const first = sections[order].pool + view.getUint32(row + 8, true);
    const stop = first + 3 * length;
    let count = 0;
    for (let at = first; at < stop; at += 3) count += view.getUint16(at + 1, true);
    const denominator = count + smoothing * (length + 1);
    let assigned = 0;
    for (let at = first; at < stop; at += 3) {
      const value = Math.floor(mass * view.getUint16(at + 1, true) / denominator);
      this.probabilities[view.getUint8(at)] += value;
      assigned += value;
    }
    return mass - assigned;
  }

  distribution() {
    const {history, table, setting, probabilities, cdf} = this;
    probabilities.fill(0);
    const endMass = Math.floor(mixture / setting.endEvery);
    probabilities[end] = endMass;
    let mass = mixture - endMass;
    if (setting.repeat) {
      const remembered = history.repeat.get(history.lo);
      if (history.length >= 4 && remembered !== undefined) {
        const assigned = Math.floor(mass * setting.repeat / 1024);
        probabilities[remembered] += assigned;
        mass -= assigned;
      }
    }

    if (setting.words && history.previousWord) {
      const lo = ((history.previousWord << 16) | ((history.word ^ (history.word >>> 16)) & 0xffff)) & mask24;
      const available = Math.floor(mass * setting.wordCeiling / 1024);
      mass -= available - this.addRow(wordOrder, table.row(wordOrder, lo, history.previousWord >>> 8), available, setting.words);
    }
    if (this.useLong) for (let i = longWidths.length - 1; i >= 0; i--) {
      if (history.length < longWidths[i]) continue;
      const hash = history.longLo[i];
      const hi = ((history.longHi[i] & 0xffff) << 8) | (hash >>> 24);
      mass = this.addRow(10 + i, table.row(10 + i, hash & mask24, hi), mass, 2 * setting.smoothing);
    }
    for (let order = Math.min(history.length, 8); order > 0; order--) {
      const lo = order < 4 ? history.lo & ((1 << (order * 6)) - 1) : history.lo;
      const hi = order <= 4 ? 0 : history.hi & ((1 << ((order - 4) * 6)) - 1);
      mass = this.addRow(order, table.row(order, lo, hi), mass, setting.smoothing);
    }
    probabilities[escape] += this.addRow(0, table.sections[0].index, mass, 0);
    let sum = 0;
    for (let token = 0; token < alphabetSize; token++) {
      sum += probabilities[token];
      cdf[token + 1] = token + 1 + Math.floor(sum * precision / mixture);
    }
    return cdf;
  }
  caseSplit() { return this.table.view.getUint16(4 + 2 * this.history.caseRow(), true); }
  update(token: number, upper: boolean) { this.history.update(token, upper, this.setting.repeat !== 0, this.useLong); }
}

export function staticCodec(table: StaticTable, setting: Setting) {
  return {
    encode(bytes: Uint8Array) {
      const coder = new RangeEncoder();
      const predictor = new Predictor(table, setting);
      for (const byte of bytes) {
        const token = tokens[byte];
        const upper = byte >= 65 && byte <= 90;
        coder.symbol(predictor.distribution(), token);
        if (letter(token)) {
          const split = predictor.caseSplit();
          coder.interval(upper ? split : 0, upper ? 4096 : split, 4096);
        } else if (token === digit) coder.interval(byte - 48, byte - 47, 10);
        else if (token === escape) coder.interval(byte, byte + 1, 256);
        predictor.update(token, upper);
      }
      coder.symbol(predictor.distribution(), end);
      return coder.finish();
    },
    decode(source: Reader, bytes: number) {
      const coder = new RangeDecoder(source);
      const predictor = new Predictor(table, setting);
      const output: number[] = [];
      const caseCdf = [0, 0, 4096];
      // Every symbol's range is at most 12001/12064 of the interval. A valid
      // stream needs fewer than 2048 output symbols per input byte, including
      // the arithmetic decoder's final zero padding.
      while (output.length <= 2048 * (bytes + 2)) {
        const token = coder.symbol(predictor.distribution());
        if (token === end) return Uint8Array.from(output);
        const isLetter = letter(token);
        caseCdf[1] = isLetter ? predictor.caseSplit() : 1;
        const upper = isLetter && coder.symbol(caseCdf) === 1;
        const byte = token === escape ? coder.uniform(256) :
          token === digit ? 48 + coder.uniform(10) : alphabet.charCodeAt(token);
        if (Number.isNaN(byte)) throw new Error('Invalid text symbol');
        predictor.update(token, upper);
        output.push(byte - (upper ? 32 : 0));
      }
      throw new Error('Arithmetic field missing EOS');
    },
  };
}
