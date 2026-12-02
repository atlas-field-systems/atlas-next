import assert from 'node:assert/strict';
import { Reader, Writer } from './bits.ts';
import { allTextModes, writeStaticText, readStaticText } from './text-codec.ts';
import { idWidths, readId, writeId } from './short-id.ts';
import { packReason, unpackReason, writeReason, readReason } from './reason-code.ts';

export function checkTailEdges() {
  let count = 0;
  const samples = ['', 'abc', 'ABC def ABc 111 2A04 lower-case 03:14 PM', 'A'.repeat(1000), '\0\ufeff', '井🌧️é', 'e\u0301', '\udc00\ud800',
    Array.from({length: 256}, (_, i) => String.fromCharCode(i)).join('')];
  // Mix independent Unicode ranges, including isolated surrogate code units,
  // across byte boundaries and length-prefix transitions.
  let seed = 0x987abcde;
  const random = () => { seed = (Math.imul(seed,1664525)+1013904223) >>> 0; return seed; };
  for (let i = 0; i < 72; i++) {
    const length = [7,8,63,64,127,128,511,512][i%8];
    const units = Array.from({length}, () => {
      const n = random();
      return n % 3 === 0 ? String.fromCodePoint(n % 0x110000) : String.fromCharCode((n >>> 8) % 65536);
    });
    samples.push(units.join(''));
  }
  for (const mode of allTextModes) for (const s of samples) {
    const w = new Writer();
    w.uint(5, 3);
    writeStaticText(w, mode, s);
    w.uint(27, 5);
    const r = new Reader(w.done());
    assert.equal(r.uint(3), 5);
    assert.equal(readStaticText(r, mode), s);
    assert.equal(r.uint(5), 27);
    count++;
  }
  for (const width of idWidths) {
    const max = 2 ** (width === 'varint' ? 32 : width) - 1;
    for (const n of [0, 1, 127, 128, 16383, 16384, max]) {
      const w = new Writer();
      writeId(w, width, n);
      assert.equal(readId(new Reader(w.done()), width), n);
      count++;
    }
    for (const n of [-1, max + 1, 0.5]) {
      assert.throws(() => writeId(new Writer(), width, n));
      count++;
    }
  }
  for (const s of ['battery below return threshold', 'obstacle in path, closed gate', '', 'obstacle in pathology', '💧\udc00']) {
    const source = packReason(s);
    const w = new Writer();
    writeReason(w, source, 'range');
    const back = readReason(new Reader(w.done()), 'range');
    assert.deepEqual(back, source);
    assert.equal(unpackReason(back), s);
    count++;
  }
  return count;
}
