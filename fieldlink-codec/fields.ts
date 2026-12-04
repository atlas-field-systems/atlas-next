import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint } from './literal.ts';

export function writeEnum(writer: Writer, options: readonly string[], value: string) {
  writer.uint(options.indexOf(value), Math.max(1, Math.ceil(Math.log2(options.length))));
}

export function readEnum<T extends string>(reader: Reader, options: readonly T[]): T {
  const value = options[reader.uint(Math.max(1, Math.ceil(Math.log2(options.length))))];
  if (value === undefined) throw new Error('Unknown Fieldlink enum');
  return value;
}

export function writeId(writer: Writer, id: string) {
  writeVarint(writer, Number(id.slice(1)));
}

export function readId(reader: Reader, prefix: string) {
  return prefix + readVarint(reader, 999_999_999_999_999);
}
