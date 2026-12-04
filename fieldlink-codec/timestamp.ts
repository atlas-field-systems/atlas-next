import { Reader, Writer } from './bits.ts';

const epoch = Date.UTC(2026, 0, 1);
const bias = 2 ** 48;

export function writeTimestamp(writer: Writer, instant: string) {
  const ms = Date.parse(instant);
  if (instant.length !== 24 || !Number.isFinite(ms) || new Date(ms).toISOString() !== instant) {
    throw new Error('Invalid UTC millisecond timestamp');
  }
  const offset = ms - epoch;
  const compact = offset >= 0 && offset < 2 ** 36;
  writer.uint(Number(compact), 1);
  writer.uint(compact ? offset : ms + bias, compact ? 36 : 49);
}

export function readTimestamp(reader: Reader) {
  const ms = reader.uint(1) ? epoch + reader.uint(36) : reader.uint(49) - bias;
  const instant = new Date(ms).toISOString();
  if (instant.length !== 24) throw new Error('Timestamp outside four-digit years');
  return instant;
}

export function encodeTimestamp(instant: string) {
  const writer = new Writer();
  writeTimestamp(writer, instant);
  return writer.finish();
}

export function decodeTimestamp(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const instant = readTimestamp(reader);
  reader.finish();
  return instant;
}
