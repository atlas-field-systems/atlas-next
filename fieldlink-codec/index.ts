import { validate } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readText, readVarint, writeText, writeVarint } from './literal.ts';

// Four-bit joint record/text codes. A missing reason shares the literal code.
const header = { battery: 0, taskStateReport: 1 } as const;
const states = ['running', 'done', 'failed', 'cancelled'] as const;
type TaskState = { taskId: string; state: typeof states[number]; reason?: string };
export type FieldlinkRecord =
  | { kind: 'battery'; payload: { percent: number } }
  | { kind: 'taskStateReport'; payload: TaskState };

function validated(record: FieldlinkRecord): FieldlinkRecord {
  const errors = validate(record.kind, record.payload);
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
    default: throw new Error('Unknown Fieldlink header');
  }
  reader.finish();
  return validated(record);
}
export { encodeTimestamp, decodeTimestamp } from './timestamp.ts';
