import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint } from './integers.ts';

export function textBytes(text: string): Uint8Array {
  if (text.isWellFormed()) return new TextEncoder().encode(text);
  // Isolated surrogates are valid JSON string data but cannot round-trip through UTF-8.
  const bytes = new Uint8Array(1 + text.length * 2);
  bytes[0] = 255;
  const units = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++) units.setUint16(1 + i * 2, text.charCodeAt(i));
  return bytes;
}

export function fromTextBytes(bytes: Uint8Array): string {
  if (bytes[0] !== 255) return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (bytes.length % 2 === 0) throw new Error('Invalid UTF-16 length');
  const units = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let text = '';
  for (let i = 1; i < bytes.length; i += 2) text += String.fromCharCode(units.getUint16(i));
  if (text.isWellFormed()) throw new Error('Noncanonical UTF-16 literal');
  return text;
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
