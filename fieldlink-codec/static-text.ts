import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint } from './integers.ts';
import { fromTextBytes, textBytes } from './literal.ts';
import { compress, decompress } from './static-model.ts';

const countBits = 6;
const extendedCount = 2 ** countBits - 1;

function varintSize(value: number) {
  let size = 1;
  while (value >= 128) {
    value = Math.floor(value / 128);
    size++;
  }
  return size;
}

function literalBits(raw: number) {
  return 1 + 8 * (varintSize(raw) + raw); // Presence bit, byte count, text.
}

function staticWins(metadataBits: number, raw: number, coded: number) {
  const extra = raw >= extendedCount ? varintSize(raw - extendedCount) : 0;
  const compactBits = 1 + countBits + 8 * (extra + coded);
  return Math.ceil((metadataBits + compactBits) / 8) < Math.ceil((metadataBits + literalBits(raw)) / 8);
}

export function tryStaticText(writer: Writer, text: string) {
  const raw = textBytes(text), coded = compress(raw);
  if (!staticWins(writer.bitLength, raw.length, coded.length)) return false;
  writer.uint(0, 1); // Tier bit 1 is reserved for neural text under the same kind header.
  writer.uint(Math.min(raw.length, extendedCount), countBits);
  if (raw.length >= extendedCount) writeVarint(writer, raw.length - extendedCount);
  for (const byte of coded) writer.uint(byte, 8);
  return true;
}

export function checkLiteralChoice(text: string, recordBits: number) {
  const raw = textBytes(text);
  if (staticWins(recordBits - literalBits(raw.length), raw.length, compress(raw).length)) {
    throw new Error('Noncanonical literal text');
  }
}

export function readStaticText(reader: Reader) {
  const metadataBits = reader.bitsRead;
  if (reader.uint(1)) throw new Error('Unknown text tier');
  let length = reader.uint(countBits);
  if (length === extendedCount) length += readVarint(reader, Number.MAX_SAFE_INTEGER - extendedCount);
  const coded = Uint8Array.from({ length: Math.floor(reader.remaining / 8) }, () => reader.uint(8));
  if (!staticWins(metadataBits, length, coded.length)) throw new Error('Noncanonical static text');
  const raw = decompress(coded, length);
  if (Buffer.compare(coded, compress(raw)) !== 0) throw new Error('Noncanonical static text');
  return fromTextBytes(raw);
}
