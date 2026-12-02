import { bitsFor, Reader, Writer } from './bits.ts';
import { readLength, writeLength } from './compression.ts';
import { unzig, zig } from './numbers.ts';
import { readId, writeId } from './short-id.ts';

export type QueueEncoding = 'gaps' | 'runs' | 'adaptive';
const maxId = 2 ** 32 - 1;

function idValue(id: number) {
  if (!Number.isSafeInteger(id) || id < 0 || id > maxId) throw new RangeError('ID outside issuance range');
  return id;
}

export function writeRelativeId(w: Writer, previous: number, id: number) {
  const gap = zig(idValue(id) - previous - 1);
  const useGap = 2 * (bitsFor(gap + 2) - 1) + 1 < 8 * Math.max(1, Math.ceil(bitsFor(id + 1) / 7));
  w.bit(Number(useGap));
  if (useGap) writeLength(w, gap, true);
  else writeId(w, 'varint', id);
}

export function readRelativeId(r: Reader, previous: number) {
  return r.bit() ? idValue(previous + 1 + unzig(readLength(r, true))) : readId(r, 'varint');
}

function writeGaps(w: Writer, ids: number[]) {
  writeId(w, 'varint', ids[0]);
  for (let i = 1; i < ids.length; i++) writeLength(w, zig(ids[i] - ids[i - 1] - 1), true);
}

function readGaps(r: Reader, count: number) {
  const ids = [readId(r, 'varint')];
  while (ids.length < count) ids.push(idValue(ids[ids.length - 1] + 1 + unzig(readLength(r, true))));
  return ids;
}

function writeRuns(w: Writer, ids: number[]) {
  // Every run starts with an absolute ID and gives the number of following +1 IDs.
  for (let i = 0; i < ids.length;) {
    let stop = i + 1;
    while (stop < ids.length && ids[stop] === ids[stop - 1] + 1) stop++;
    writeId(w, 'varint', ids[i]);
    writeLength(w, stop - i - 1, true);
    i = stop;
  }
}

function readRuns(r: Reader, count: number) {
  const ids = [];
  while (ids.length < count) {
    const start = readId(r, 'varint');
    const extras = readLength(r, true);
    if (extras >= count - ids.length) throw new Error('Task queue run crosses end');
    idValue(start + extras);
    for (let i = 0; i <= extras; i++) ids.push(start + i);
  }
  return ids;
}

function writeFrame(w: Writer, ids: number[]) {
  let min = ids[0];
  let max = ids[0];
  for (const id of ids) {
    min = Math.min(min, id);
    max = Math.max(max, id);
  }
  const width = bitsFor(max - min + 1);
  writeId(w, 'varint', min);
  w.uint(width, 6);
  for (const id of ids) w.uint(id - min, width);
}

function readFrame(r: Reader, count: number) {
  const min = readId(r, 'varint');
  const width = r.uint(6);
  if (width > 32) throw new Error('invalid Task queue frame width');
  return Array.from({length: count}, () => idValue(min + r.uint(width)));
}

const encodings = [
  {write: (w: Writer, ids: number[]) => ids.forEach(id => writeId(w, 'varint', id)),
    read: (r: Reader, n: number) => Array.from({length: n}, () => readId(r, 'varint'))},
  {write: writeGaps, read: readGaps},
  {write: writeRuns, read: readRuns},
  {write: writeFrame, read: readFrame},
];

export function writeQueue(w: Writer, ids: number[], encoding: QueueEncoding) {
  ids.forEach(idValue);
  if (ids.length === 0) return;
  if (encoding === 'gaps') return writeGaps(w, ids);
  if (encoding === 'runs') return writeRuns(w, ids);
  if (ids.length === 1) return writeId(w, 'varint', ids[0]);
  const candidates = encodings.map(({write}, index) => {
    const payload = new Writer();
    payload.uint(index, 2);
    write(payload, ids);
    return payload;
  });
  w.append(candidates.reduce((best, candidate) => candidate.bitCount < best.bitCount ? candidate : best));
}

export function readQueue(r: Reader, count: number, encoding: QueueEncoding) {
  if (count === 0) return [];
  // At least one bit per count for gaps and one absolute ID per run or frame.
  // Repeated IDs can be represented by a frame with width 0.
  if (!Number.isSafeInteger(count) || count >= 2 ** 32) throw new RangeError('Task queue exceeds prototype decode limit');
  if (encoding === 'gaps') return readGaps(r, count);
  if (encoding === 'runs') return readRuns(r, count);
  if (count === 1) return [readId(r, 'varint')];
  return encodings[r.uint(2)].read(r, count);
}
