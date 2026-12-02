import type { NumKind } from './schema.ts';

export class Writer {
  bytes: number[] = []; bitCount = 0; spans: { path: string; bits: number }[] = [];
  readonly observeNumber?: (value: number, kind: NumKind) => void;
  constructor(observeNumber?: (value: number, kind: NumKind) => void) { this.observeNumber = observeNumber; }
  bit(b: number) {
    if (this.bitCount % 8 === 0) this.bytes.push(0);
    if (b) this.bytes[this.bytes.length - 1] |= 0x80 >> (this.bitCount % 8);
    this.bitCount++;
  }
  uint(value: number, width: number) {     // width up to 53
    for (let i = width - 1; i >= 0; i--) this.bit(Math.floor(value / 2 ** i) % 2);
  }
  uvar(value: number) {                    // 3 data bits + 1 continue bit per group
    const groups: number[] = [];
    do { groups.push(value % 8); value = Math.floor(value / 8); } while (value > 0);
    groups.reverse().forEach((g, i) => { this.bit(i < groups.length - 1 ? 1 : 0); this.uint(g, 3); });
  }
  append(other: Writer) {
    for (let i = 0; i < other.bitCount; i++) this.bit((other.bytes[i >> 3] >> (7 - i % 8)) & 1);
  }
  done() { return Uint8Array.from(this.bytes); }
}
export class Reader {
  pos = 0;
  bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  bit() {
    const byte = this.bytes[this.pos >> 3];
    if (byte === undefined) throw new Error('read past end');
    return (byte >> (7 - (this.pos++ % 8))) & 1;
  }
  uint(width: number) { let v = 0; for (let i = 0; i < width; i++) v = v * 2 + this.bit(); return v; }
  uvar() { let v = 0, more = 1; while (more) { more = this.bit(); v = v * 8 + this.uint(3); } return v; }
}

export function bitsFor(count: number) {
  if (count <= 1) return 0;
  const max = count - 1;
  const high = Math.floor(max / 2 ** 32);
  return high ? 64 - Math.clz32(high) : 32 - Math.clz32(max);
}
