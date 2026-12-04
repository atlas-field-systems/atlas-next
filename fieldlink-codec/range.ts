// Inclusive 32-bit arithmetic interval. Model totals stay below 2^15,
// so all products fit exactly in JavaScript's 53-bit integer precision.
import { Writer } from './bits.ts';

const half = 2 ** 31;
const quarter = half / 2;

abstract class Range {
  protected low = 0;
  protected high = 2 ** 32 - 1;

  protected abstract shift(base: number): void;

  narrow(start: number, end: number, total: number) {
    const width = this.high - this.low + 1;
    this.high = this.low + Math.floor(width * end / total) - 1;
    this.low += Math.floor(width * start / total);

    for (;;) {
      let base: number;
      if (this.high < half) base = 0;
      else if (this.low >= half) base = half;
      else if (this.low >= quarter && this.high < half + quarter) base = quarter;
      else return;
      this.shift(base);
      this.low = (this.low - base) * 2;
      this.high = (this.high - base) * 2 + 1;
    }
  }
}

export class RangeEncoder extends Range {
  private writer = new Writer();
  private pending = 0;

  private emit(bit: number) {
    this.writer.uint(bit, 1);
    while (this.pending > 0) {
      this.writer.uint(1 - bit, 1);
      this.pending--;
    }
  }

  protected shift(base: number) {
    if (base === quarter) this.pending++;
    else this.emit(Number(base === half));
  }

  finish() {
    this.pending++;
    this.emit(Number(this.low >= quarter));
    return this.writer.finish();
  }
}

export class RangeDecoder extends Range {
  private bytes: Uint8Array;
  private position = 0;
  private code = 0;

  constructor(bytes: Uint8Array) {
    super();
    this.bytes = bytes;
    for (let i = 0; i < 32; i++) this.code = this.code * 2 + this.bit();
  }

  private bit() {
    const position = this.position++;
    if (position < this.bytes.length * 8) return (this.bytes[Math.floor(position / 8)] >> (7 - position % 8)) & 1;
    // Termination allows zero lookahead for the code register only.
    if (position >= this.bytes.length * 8 + 32) throw new Error('Truncated static text');
    return 0;
  }

  protected shift(base: number) {
    this.code = (this.code - base) * 2 + this.bit();
  }

  point(total: number) {
    return Math.floor(((this.code - this.low + 1) * total - 1) / (this.high - this.low + 1));
  }
}
