import { Reader, Writer } from './bits.ts';

// Base-128, least significant group first. Arithmetic preserves 15-digit IDs.
export function writeVarint(writer: Writer, value: number) {
  do {
    const group = value % 128;
    value = Math.floor(value / 128);
    writer.uint(group + (value ? 128 : 0), 8);
  } while (value);
}

export function readVarint(reader: Reader, maximum: number): number {
  let value = 0;
  for (let scale = 1; scale <= maximum; scale *= 128) {
    const group = reader.uint(8);
    value += (group % 128) * scale;
    if (value > maximum) break;
    if (group < 128) {
      if (scale > 1 && group === 0) break;
      return value;
    }
  }
  throw new Error('Invalid Fieldlink varint');
}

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

export function zigzag(value: number) {
  return value < 0 ? -2 * value - 1 : 2 * value;
}

export function unzigzag(value: number) {
  return value % 2 ? -(value + 1) / 2 : value / 2;
}
