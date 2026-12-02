import { Reader, Writer } from './bits.ts';

export type Distribution = readonly number[];

// Inclusive 16-bit interval with E1/E2/E3 renormalization.
export class RangeEncoder {
  readonly output = new Writer();
  private low = 0;
  private high = 65535;
  private deferred = 0;

  private emit(bit: number) {
    this.output.bit(bit);
    while (this.deferred > 0) {
      this.output.bit(1 - bit);
      this.deferred--;
    }
  }

  interval(start: number, end: number, total: number) {
    const range = this.high - this.low + 1;
    this.high = this.low + Math.floor(range * end / total) - 1;
    this.low += Math.floor(range * start / total);
    for (;;) {
      if (this.high < 32768) this.emit(0);
      else if (this.low >= 32768) {
        this.emit(1);
        this.low -= 32768;
        this.high -= 32768;
      } else if (this.low >= 16384 && this.high < 49152) {
        this.deferred++;
        this.low -= 16384;
        this.high -= 16384;
      } else break;
      this.low *= 2;
      this.high = this.high * 2 + 1;
    }
  }

  symbol(cdf: Distribution, symbol: number) {
    this.interval(cdf[symbol], cdf[symbol + 1], cdf[cdf.length - 1]);
  }

  finish() {
    this.deferred++;
    this.emit(this.low < 16384 ? 0 : 1);
    return this.output;
  }
}

export class RangeDecoder {
  private low = 0;
  private high = 65535;
  private value = 0;

  private readonly source: Reader;

  constructor(source: Reader) {
    this.source = source;
    for (let i = 0; i < 16; i++) this.value = 2 * this.value + this.bit();
  }

  private bit() {
    return this.source.pos < this.source.bytes.length * 8 ? this.source.bit() : 0;
  }

  private position(total: number) {
    return Math.floor(((this.value - this.low + 1) * total - 1) / (this.high - this.low + 1));
  }

  private advance(start: number, end: number, total: number) {
    const range = this.high - this.low + 1;
    this.high = this.low + Math.floor(range * end / total) - 1;
    this.low += Math.floor(range * start / total);
    for (;;) {
      let shift: number;
      if (this.high < 32768) shift = 0;
      else if (this.low >= 32768) shift = 32768;
      else if (this.low >= 16384 && this.high < 49152) shift = 16384;
      else break;
      this.low = (this.low - shift) * 2;
      this.high = (this.high - shift) * 2 + 1;
      this.value = (this.value - shift) * 2 + this.bit();
    }
  }

  uniform(total: number) {
    const slot = this.position(total);
    this.advance(slot, slot + 1, total);
    return slot;
  }

  symbol(cdf: Distribution) {
    const total = cdf[cdf.length - 1];
    const pos = this.position(total);
    let left = 0;
    let right = cdf.length - 1;
    while (right - left > 1) {
      const middle = (left + right) >> 1;
      if (cdf[middle] <= pos) left = middle;
      else right = middle;
    }
    this.advance(cdf[left], cdf[left + 1], total);
    return left;
  }
}
