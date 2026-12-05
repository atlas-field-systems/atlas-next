// Fields run most significant bit first. Only the final byte has zero padding.
export class Writer {
  private bytes: number[] = [];
  private offset = 0;

  uint(value: number, width: number) {
    for (let bit = width - 1; bit >= 0; bit--) {
      if (this.offset === 0) this.bytes.push(0);
      this.bytes[this.bytes.length - 1] += (Math.floor(value / 2 ** bit) % 2) << (7 - this.offset);
      this.offset = (this.offset + 1) % 8;
    }
  }

  get bitLength() { return this.bytes.length * 8 - (8 - this.offset) % 8; }

  copy() {
    const writer = new Writer();
    writer.bytes = this.bytes.slice();
    writer.offset = this.offset;
    return writer;
  }

  finish() { return Uint8Array.from(this.bytes); }
}

export class Reader {
  private bytes: Uint8Array;
  private position = 0;

  constructor(bytes: Uint8Array) { this.bytes = bytes; }

  finish() {
    if (this.remaining > 7 || this.uint(this.remaining) !== 0) throw new Error('Trailing Fieldlink data');
  }

  get bitsRead() { return this.position; }

  get remaining() { return this.bytes.length * 8 - this.position; }

  uint(width: number) {
    if (width > this.remaining) throw new Error('Truncated Fieldlink record');
    let value = 0;
    for (let bit = 0; bit < width; bit++) {
      const byte = this.bytes[Math.floor(this.position / 8)];
      value = value * 2 + ((byte >> (7 - this.position % 8)) & 1);
      this.position++;
    }
    return value;
  }
}
