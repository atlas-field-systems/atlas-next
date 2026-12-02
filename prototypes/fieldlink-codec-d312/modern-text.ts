import { RangeDecoder, RangeEncoder } from './range.ts';
import type { Reader } from './bits.ts';
import data from './modern-model.json' with {type:'json'};

import wide from './wide-model.json' with {type:'json'};
import compact from './compact-model.json' with {type:'json'};

export const modernModes = ['modern-range', 'mixed-32', 'mixed-128', 'words-128', 'wide-words-128', 'sparse-128', 'sparse-words-128'] as const;
export type ModernMode = typeof modernModes[number];
type MixedMode = Exclude<ModernMode, 'modern-range'>;
type MixedTable = {
  keys: number[];
  rows: number[][];
  case: number[];
  words?: string[];
  wordCdf?: number[];
  sparse?: SparseRow[];
};

type SparseRow = {key: number; symbols: number[]; cdf: number[]};

function sparseRows(rows: (number | number[])[][]): SparseRow[] {
  return rows.map(([key, symbols, thresholds]) => {
    if (typeof key !== 'number' || !Array.isArray(symbols) || !Array.isArray(thresholds)) {
      throw new Error('invalid static sparse text row');
    }
    return {key, symbols, cdf: [0, ...thresholds, 256]};
  });
}

const models: Record<MixedMode, MixedTable> = {
  'mixed-32': data.small, 'mixed-128': data.large, 'words-128': data.words,
  'wide-words-128': wide,
  'sparse-128': {...compact['sparse-128'], sparse: sparseRows(compact['sparse-128'].sparse)},
  'sparse-words-128': {...compact['sparse-words-128'], sparse: sparseRows(compact['sparse-words-128'].sparse)},
};
const alphabet = data.alphabet;
const digit = alphabet.length;
const escape = digit + 1;
const end = digit + 2;
const word = digit + 3;
const groups = 30;
const historyLimit = groups ** 5;
const encoder = new TextEncoder();
function compileWords(table: MixedTable) {
  return {
    bytes: (table.words ?? []).map(s => encoder.encode(s)),
    index: new Map((table.words ?? []).map((s, i) => [s, i])),
  };
}
const wordTables: Record<MixedMode, ReturnType<typeof compileWords>> = {
  'mixed-32': compileWords(models['mixed-32']),
  'mixed-128': compileWords(models['mixed-128']),
  'words-128': compileWords(models['words-128']),
  'wide-words-128': compileWords(models['wide-words-128']),
  'sparse-128': compileWords(models['sparse-128']),
  'sparse-words-128': compileWords(models['sparse-words-128']),
};
const caseDistributions = Object.fromEntries(Object.entries(models).map(([mode, table]) =>
  [mode, table.case.map(upper => [0, 4096 - upper, 4096])]));

function isUpper(byte: number) { return byte >= 65 && byte <= 90; }
function isLetter(byte: number) { return (byte | 32) >= 97 && (byte | 32) <= 122; }
function isDigit(byte: number) { return byte >= 48 && byte <= 57; }
function group(byte: number) {
  if (isLetter(byte)) return (byte | 32) - 96;
  if (byte === 32) return 0;
  return isDigit(byte) ? 27 : 28;
}

class History {
  private context = historyLimit - 1;
  private previous?: number;

  update(byte: number) {
    this.context = this.context % (groups ** 4) * groups + group(byte);
    this.previous = byte;
  }

  caseRow() {
    if (this.previous === undefined) return 0;
    if (isUpper(this.previous)) return 1;
    return this.previous === 32 ? 2 : 3;
  }

  *sparseRows(rows: SparseRow[]) {
    for (let order = 5; order >= 2; order--) {
      const key = (order - 2) * historyLimit + this.context % groups ** order;
      let lo = 0;
      let hi = rows.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (rows[mid].key < key) lo = mid + 1;
        else hi = mid;
      }
      if (rows[lo]?.key === key) yield rows[lo];
    }
  }

  distribution(table: MixedTable) {
    const triple = groups * groups + this.context % groups ** 3;
    const pair = this.context % (groups * groups);
    for (const key of [triple, pair]) {
      let lo = 0;
      let hi = table.keys.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (table.keys[mid] < key) lo = mid + 1;
        else hi = mid;
      }
      if (table.keys[lo] === key) return table.rows[groups + lo];
    }
    return table.rows[this.context % groups];
  }
}

function writeMain(coder: RangeEncoder, history: History, table: MixedTable, symbol: number) {
  if (table.sparse) for (const row of history.sparseRows(table.sparse)) {
    const index = row.symbols.indexOf(symbol);
    coder.symbol(row.cdf, index < 0 ? row.symbols.length : index);
    if (index >= 0) return;
  }
  coder.symbol(history.distribution(table), symbol);
}

function readMain(coder: RangeDecoder, history: History, table: MixedTable) {
  if (table.sparse) for (const row of history.sparseRows(table.sparse)) {
    const index = coder.symbol(row.cdf);
    if (index < row.symbols.length) return row.symbols[index];
  }
  return coder.symbol(history.distribution(table));
}

export function encodeMixed(bytes: Uint8Array, mode: MixedMode) {
  const coder = new RangeEncoder();
  const table = models[mode];
  const history = new History();
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (table.wordCdf && isLetter(byte) && !isLetter(bytes[i - 1])) {
      let j = i + 1;
      while (isLetter(bytes[j]) && j - i <= 18) j++;
      if (j - i <= 18) {
        const index = wordTables[mode].index.get(String.fromCharCode(...bytes.subarray(i, j)));
        if (index !== undefined) {
          writeMain(coder, history, table, word);
          coder.symbol(table.wordCdf, index);
          for (const b of wordTables[mode].bytes[index]) history.update(b);
          i = j - 1;
          continue;
        }
      }
    }
    const lower = isUpper(byte) ? byte | 32 : byte;
    const slot = alphabet.indexOf(String.fromCharCode(lower));
    const symbol = isDigit(byte) ? digit : slot < 0 ? escape : slot;
    writeMain(coder, history, table, symbol);
    if (isLetter(byte)) coder.symbol(caseDistributions[mode][history.caseRow()], Number(isUpper(byte)));
    else if (symbol === digit) coder.interval(byte - 48, byte - 47, 10);
    else if (symbol === escape) coder.interval(byte, byte + 1, 256);
    history.update(byte);
  }
  writeMain(coder, history, table, end);
  return coder.finish();
}

export function decodeMixed(source: Reader, mode: MixedMode, bytes: number) {
  const coder = new RangeDecoder(source);
  const table = models[mode];
  const history = new History();
  const output: number[] = [];
  // Each main interval consumes entropy even if it expands to an 18-byte word.
  // Limit corrupt inputs that keep decoding from zero extension.
  while (output.length <= 1024 * (bytes + 2)) {
    const symbol = readMain(coder, history, table);
    if (symbol === end) return Uint8Array.from(output);
    if (symbol === word && table.wordCdf) {
      for (const byte of wordTables[mode].bytes[coder.symbol(table.wordCdf)]) {
        output.push(byte);
        history.update(byte);
      }
      continue;
    }
    let byte = symbol === digit ? 48 + coder.uniform(10)
      : symbol === escape ? coder.uniform(256) : alphabet.charCodeAt(symbol);
    if (isLetter(byte) && coder.symbol(caseDistributions[mode][history.caseRow()])) byte -= 32;
    output.push(byte);
    history.update(byte);
  }
  throw new Error('arithmetic field missing EOS');
}

function flashBytes(table: MixedTable) {
  // Fixed 0/4096 endpoints are implicit in C. A sorted uint16 permutation of
  // the word IDs gives the encoder a binary lookup without duplicating words.
  const wordsBytes = table.words ? table.words.reduce((sum, token) => sum + token.length, 0)
    + 2 * (table.words.length + 1) + 2 * table.words.length + 2 * ((table.wordCdf?.length ?? 2) - 2) : 0;
  const sparseBytes = table.sparse ? 2 + table.sparse.reduce((sum, row) => sum + 7 + 2 * row.symbols.length, 0) : 0;
  return alphabet.length + 8 + 2 * table.keys.length + 2 * table.rows.length * (table.rows[0].length - 2)
    + wordsBytes + sparseBytes;
}

export const modernSource = {url: data.source, sha256: data.sha256, files: data.documents, bytes: data.bytes};
export const mixedTableCosts = {
  'mixed-32': flashBytes(data.small), 'mixed-128': flashBytes(data.large), 'words-128': flashBytes(data.words),
  'wide-words-128': flashBytes(wide),
  'sparse-128': flashBytes(models['sparse-128']), 'sparse-words-128': flashBytes(models['sparse-words-128']),
};
export const modernLegacyModel = data.legacy;
