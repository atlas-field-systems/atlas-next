import { Reader, Writer } from './bits.ts';

import { readVarint, writeVarint } from './integers.ts';

export function writeText(writer: Writer, text: string) {
  // Isolated surrogates are valid JSON string data but cannot round-trip through UTF-8.
  if (!text.isWellFormed()) {
    writeVarint(writer, 1 + text.length * 2);
    writer.uint(255, 8);
    for (let i = 0; i < text.length; i++) writer.uint(text.charCodeAt(i), 16);
    return;
  }
  const bytes = new TextEncoder().encode(text);
  writeVarint(writer, bytes.length);
  for (const byte of bytes) writer.uint(byte, 8);
}

export function readText(reader: Reader): string {
  const length = readVarint(reader, Number.MAX_SAFE_INTEGER);
  if (length * 8 > reader.remaining) throw new Error('Truncated literal text');
  const bytes = Uint8Array.from({ length }, () => reader.uint(8));
  if (bytes[0] !== 255) return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  if (length % 2 === 0) throw new Error('Invalid UTF-16 length');
  const units = new DataView(bytes.buffer);
  let text = '';
  for (let i = 1; i < length; i += 2) text += String.fromCharCode(units.getUint16(i));
  return text;
}
