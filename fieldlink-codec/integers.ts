import { Reader, Writer } from './bits.ts';

// Base-128, least significant group first. Arithmetic preserves 15-digit IDs.
export function writeVarint(writer: Writer, value: number) {
  do {
    const group = value % 128;
    value = Math.floor(value / 128);
    writer.uint(group + (value ? 128 : 0), 8);
  } while (value);
}

export function varintSize(value: number) {
  let size = 1;
  while (value >= 128) {
    value = Math.floor(value / 128);
    size++;
  }
  return size;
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

export function zigzag(value: number) {
  return value < 0 ? -2 * value - 1 : 2 * value;
}

export function unzigzag(value: number) {
  return value % 2 ? -(value + 1) / 2 : value / 2;
}
