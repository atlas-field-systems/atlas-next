import { Reader, Writer } from './bits.ts';

// Each number has a two-bit form. A decimal stores its scale, sign and magnitude.
export function writeNumber(writer: Writer, value: number) {
  const single = Object.is(Math.fround(value), value);
  for (let scale = 0; scale <= 15; scale++) {
    const coefficient = Math.round(Math.abs(value) * 10 ** scale);
    if (!Number.isSafeInteger(coefficient)) break;
    if (coefficient / 10 ** scale !== Math.abs(value)) continue;
    const width = coefficient.toString(2).length;
    if (11 + width > (single ? 32 : 64)) break;
    writer.uint(0, 2);
    writer.uint(scale, 4);
    writer.uint(Number(value < 0 || Object.is(value, -0)), 1);
    writer.uint(width, 6);
    writer.uint(coefficient, width);
    return;
  }
  const view = new DataView(new ArrayBuffer(8));
  writer.uint(single ? 1 : 2, 2);
  if (single) view.setFloat32(0, value);
  else view.setFloat64(0, value);
  writer.uint(view.getUint32(0), 32);
  if (!single) writer.uint(view.getUint32(4), 32);
}

export function readNumber(reader: Reader): number {
  const form = reader.uint(2);
  if (form === 0) {
    const scale = reader.uint(4);
    const sign = reader.uint(1) ? -1 : 1;
    const width = reader.uint(6);
    if (width > 53) throw new Error('Invalid decimal magnitude width');
    return sign * reader.uint(width) / 10 ** scale;
  }
  if (form === 3) throw new Error('Unknown number form');
  const view = new DataView(new ArrayBuffer(8));
  view.setUint32(0, reader.uint(32));
  if (form === 1) return view.getFloat32(0);
  view.setUint32(4, reader.uint(32));
  return view.getFloat64(0);
}
