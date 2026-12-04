import { Ajv } from 'ajv';
import { validationErrors } from '@atlas/protocol';
import taskQueue from '../protocol/definitions/tasks/task-queue.json' with { type: 'json' };
import { maxId } from './fields.ts';
import ids from '../protocol/definitions/ids.json' with { type: 'json' };
import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint, zigzag, unzigzag } from './integers.ts';

// Six bits bound the number of IDs one run token can expand into.
const runBits = 6;
const maxRun = 2 ** runBits;

// The gateway supplies assetId after decoding. Validate the queue-only projection.
const check = new Ajv({ schemas: [ids], ownProperties: true }).compile({
  ...taskQueue, properties: { queue: taskQueue.properties.queue }, required: ['queue'],
});

export function validateQueue(payload: { queue: string[] }) {
  if (!check(payload)) throw new Error(validationErrors(check).join(', '));
}

export function writeQueue(writer: Writer, queue: string[]) {
  writeVarint(writer, queue.length);
  if (queue.length === 0) return;

  let previous = Number(queue[0].slice(1));
  writeVarint(writer, previous);
  for (let i = 1; i < queue.length;) {
    const id = Number(queue[i].slice(1));
    const gap = id - previous;
    const run = Math.abs(gap) === 1;
    writer.uint(Number(run), 1);
    if (run) {
      let length = 1;
      while (length < maxRun && queue[i + length] === 'T' + (id + length * gap)) length++;
      writer.uint(Number(gap < 0), 1);
      writer.uint(length - 1, runBits);
      previous += length * gap;
      i += length;
    } else {
      writeVarint(writer, zigzag(gap));
      previous = id;
      i++;
    }
  }
}

export function readQueue(reader: Reader): string[] {
  const count = readVarint(reader, 0xffff_ffff);
  if (count === 0) return [];

  let id = readVarint(reader, maxId);
  const queue = ['T' + id];
  while (queue.length < count) {
    if (reader.uint(1)) {
      const step = reader.uint(1) ? -1 : 1;
      const length = reader.uint(runBits) + 1;
      if (length > count - queue.length) throw new Error('Task queue run exceeds queue length');
      for (let i = 0; i < length; i++) {
        id += step;
        queue.push('T' + id);
      }
    } else {
      const gap = readVarint(reader, 2 * maxId);
      id += unzigzag(gap);
      queue.push('T' + id);
    }
  }
  return queue;
}
