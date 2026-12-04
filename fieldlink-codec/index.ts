import { validate } from '@atlas/protocol';
import { readQueue, writeQueue } from './task-queue.ts';
import { Reader, Writer } from './bits.ts';
import { readText, readVarint, writeText, writeVarint } from './literal.ts';

// Four-bit joint record/text codes. A missing reason shares the literal code.
const header = { battery: 0, taskStateReport: 1, taskQueue: 6 } as const;
const states = ['running', 'done', 'failed', 'cancelled'] as const;
type TaskState = { taskId: string; state: typeof states[number]; reason?: string };
export type FieldlinkRecord =
  | { kind: 'battery'; payload: { percent: number } }
  | { kind: 'taskStateReport'; payload: TaskState }
  | { kind: 'taskQueue'; payload: { queue: string[] } };

function validated(record: FieldlinkRecord): FieldlinkRecord {
  if (record.kind === 'taskQueue' && Object.hasOwn(record.payload, 'assetId')) {
    throw new Error('A Fieldlink Task queue cannot carry an Asset ID');
  }
  // Only the gateway supplies assetId. Supply one locally to validate the Fieldlink queue.
  const payload = record.kind === 'taskQueue' ? { assetId: 'A1', ...record.payload } : record.payload;
  const errors = validate(record.kind, payload);
  if (errors.length) throw new Error(errors.join(', '));
  return record;
}

export function encode(record: FieldlinkRecord): Uint8Array {
  if (!Object.hasOwn(header, record.kind)) throw new Error('Unknown Fieldlink kind');
  validated(record);
  const writer = new Writer();
  writer.uint(header[record.kind], 4);
  if (record.kind === 'battery') {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setFloat64(0, record.payload.percent);
    for (const byte of bytes) writer.uint(byte, 8);
  } else if (record.kind === 'taskQueue') {
    writeQueue(writer, record.payload.queue);
  } else {
    const { taskId, state, reason } = record.payload;
    writeVarint(writer, Number(taskId.slice(1)));
    writer.uint(states.indexOf(state), 2);
    writer.uint(Number(reason !== undefined), 1);
    if (reason !== undefined) writeText(writer, reason);
  }
  return writer.finish();
}

export function decode(bytes: Uint8Array): FieldlinkRecord {
  const reader = new Reader(bytes);
  const code = reader.uint(4);
  let record: FieldlinkRecord;
  switch (code) {
    case header.battery: {
      const value = Uint8Array.from({ length: 8 }, () => reader.uint(8));
      record = { kind: 'battery', payload: { percent: new DataView(value.buffer).getFloat64(0) } };
      break;
    }
    case header.taskStateReport: {
      const taskId = 'T' + readVarint(reader, 999_999_999_999_999);
      const state = states[reader.uint(2)];
      const payload: TaskState = { taskId, state };
      if (reader.uint(1)) payload.reason = readText(reader);
      record = { kind: 'taskStateReport', payload };
      break;
    }
    case header.taskQueue:
      record = { kind: 'taskQueue', payload: { queue: readQueue(reader) } };
      break;
    default: throw new Error('Unknown Fieldlink header');
  }
  reader.finish();
  return validated(record);
}
export { encodeTimestamp, decodeTimestamp } from './timestamp.ts';
