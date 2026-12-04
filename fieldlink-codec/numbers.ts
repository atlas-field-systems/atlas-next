import { Reader, Writer } from './bits.ts';

// Each number has a two-bit form. A decimal stores its scale, sign and magnitude.
function numberForm(value: number) {
  const single = Object.is(Math.fround(value), value);
  for (let scale = 0; scale <= 15; scale++) {
    const factor = 10 ** scale;
    const product = Math.abs(value) * factor;
    const lower = Math.floor(product);
    if (!Number.isSafeInteger(lower)) break;
    // Multiplication may round onto the adjacent integer. Try both sides of that product.
    const coefficient = [lower - 1, lower, lower + 1].find(candidate =>
      candidate >= 0 && Number.isSafeInteger(candidate) && candidate / factor === Math.abs(value));
    if (coefficient === undefined) continue;
    const width = coefficient === 0 ? 0 : coefficient.toString(2).length;
    if (11 + width > (single ? 32 : 64)) break;
    return { form: 0, scale, width, coefficient } as const;
  }
  return { form: single ? 1 : 2 } as const;
}

export function writeNumber(writer: Writer, value: number) {
  const encoding = numberForm(value);
  writer.uint(encoding.form, 2);
  if (encoding.form === 0) {
    writer.uint(encoding.scale, 4);
    writer.uint(Number(value < 0 || Object.is(value, -0)), 1);
    writer.uint(encoding.width, 6);
    writer.uint(encoding.coefficient, encoding.width);
    return;
  }
  const single = encoding.form === 1;
  const view = new DataView(new ArrayBuffer(8));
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
    const coefficient = reader.uint(width);
    const value = sign * coefficient / 10 ** scale;
    const canonical = numberForm(value);
    if (canonical.form !== form || canonical.scale !== scale || canonical.width !== width ||
        canonical.coefficient !== coefficient) throw new Error('Noncanonical decimal');
    return value;
  }
  if (form === 3) throw new Error('Unknown number form');
  const view = new DataView(new ArrayBuffer(8));
  view.setUint32(0, reader.uint(32));
  if (form === 2) view.setUint32(4, reader.uint(32));
  const value = form === 1 ? view.getFloat32(0) : view.getFloat64(0);
  if (!Number.isFinite(value) || numberForm(value).form !== form) throw new Error('Noncanonical binary number');
  return value;
}
