import { Reader, Writer } from './bits.ts';
import { readVarint, varintSize, writeVarint } from './integers.ts';

// Note text is well-formed Unicode (Protocol note rule, D353), so UTF-8 always round-trips.
export function textBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function fromTextBytes(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
}

// The bits writeText spends on text of this many UTF-8 bytes.
export function literalTextBits(byteLength: number) {
  return 8 * (varintSize(byteLength) + byteLength);
}

export function writeText(writer: Writer, text: string) {
  const bytes = textBytes(text);
  writeVarint(writer, bytes.length);
  for (const byte of bytes) writer.uint(byte, 8);
}

export function readText(reader: Reader): string {
  const length = readVarint(reader, Number.MAX_SAFE_INTEGER);
  if (length * 8 > reader.remaining) throw new Error('Truncated literal text');
  return fromTextBytes(Uint8Array.from({ length }, () => reader.uint(8)));
}
