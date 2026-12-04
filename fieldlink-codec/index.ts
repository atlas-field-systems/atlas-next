import { commandAvailabilityErrors, validate, type AssetDescription, type AssetRegistration, type CameraReport, type CommandAvailability } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readNumber, writeNumber } from './numbers.ts';
import { readObservation, writeObservation, type Observation } from './observation.ts';
import { readAvailability, readRegistration, settingName, writeAvailability, writeRegistration } from './registration.ts';
import { validateQueue, readQueue, writeQueue } from './task-queue.ts';
import { readTask, readTaskState, writeTask, writeTaskState, type Task, type TaskState } from './tasks.ts';

type Payloads = {
  battery: { percent: number };
  taskStateReport: TaskState;
  position: { latitude: number; longitude: number; altitude: number; heading: number };
  camera: CameraReport;
  setting: { name: typeof settingName; value: boolean };
  commandAvailability: CommandAvailability;
  taskQueue: { queue: string[] };
  task: Task;
  registration: AssetRegistration;
  observation: Observation;
};
type Kind = keyof Payloads;
type RecordOf<K extends Kind> = { [P in K]: { kind: P; payload: Payloads[P] } }[K];

export type FieldlinkRecord = RecordOf<Kind>;

type Codec<K extends Kind> = {
  header: number;
  write(writer: Writer, payload: Payloads[K]): void;
  read(reader: Reader): Payloads[K];
};

// Four-bit joint record/text codes. A missing reason shares the literal code.
const codecs: { [K in Kind]: Codec<K> } = {
  battery: { header: 0, write: (writer, payload) => writeNumber(writer, payload.percent), read: reader => ({ percent: readNumber(reader) }) },
  taskStateReport: { header: 1, write: writeTaskState, read: readTaskState },
  position: {
    header: 2,
    write(writer, payload) {
      for (const key of ['latitude', 'longitude', 'altitude', 'heading'] as const) writeNumber(writer, payload[key]);
    },
    read: reader => ({
      latitude: readNumber(reader), longitude: readNumber(reader), altitude: readNumber(reader), heading: readNumber(reader),
    }),
  },
  camera: {
    header: 3,
    write(writer, payload) {
      for (const key of ['bearing', 'elevation', 'fovX', 'fovY'] as const) writeNumber(writer, payload[key]);
    },
    read: reader => ({
      bearing: readNumber(reader), elevation: readNumber(reader), fovX: readNumber(reader), fovY: readNumber(reader),
    }),
  },
  setting: {
    header: 4,
    write: (writer, payload) => writer.uint(Number(payload.value), 1),
    read: reader => ({ name: settingName, value: !!reader.uint(1) }),
  },
  commandAvailability: {
    header: 5,
    write: (writer, payload) => writeAvailability(writer, payload.availableCommands),
    read: reader => ({ availableCommands: readAvailability(reader) }),
  },
  taskQueue: {
    header: 6,
    write: (writer, payload) => writeQueue(writer, payload.queue),
    read: reader => ({ queue: readQueue(reader) }),
  },
  task: { header: 7, write: writeTask, read: readTask },
  registration: { header: 8, write: writeRegistration, read: readRegistration },
  observation: { header: 9, write: writeObservation, read: readObservation },
};
const kinds = new Map<number, Kind>();
for (const kind of Object.keys(codecs) as Kind[]) kinds.set(codecs[kind].header, kind);

function validated(record: FieldlinkRecord, description?: AssetDescription): FieldlinkRecord {
  if (record.kind === 'taskQueue') {
    validateQueue(record.payload);
    return record;
  }
  const errors = validate(record.kind, record.payload);
  if (!errors.length) {
    if (record.kind === 'registration') errors.push(...commandAvailabilityErrors(record.payload.description, record.payload));
    if (record.kind === 'commandAvailability' && description) errors.push(...commandAvailabilityErrors(description, record.payload));
  }
  if (errors.length) throw new Error(errors.join(', '));
  return record;
}

function writeRecord<K extends Kind>(writer: Writer, record: RecordOf<K>) {
  const codec = codecs[record.kind];
  writer.uint(codec.header, 4);
  codec.write(writer, record.payload);
}

export function encode(record: FieldlinkRecord, description?: AssetDescription): Uint8Array {
  if (!Object.hasOwn(codecs, record.kind)) throw new Error('Unknown Fieldlink kind');
  validated(record, description);
  const writer = new Writer();
  writeRecord(writer, record);
  return writer.finish();
}

function readRecord<K extends Kind>(kind: K, reader: Reader): RecordOf<K> {
  return { kind, payload: codecs[kind].read(reader) };
}

export function decode(bytes: Uint8Array, description?: AssetDescription): FieldlinkRecord {
  const reader = new Reader(bytes);
  const kind = kinds.get(reader.uint(4));
  if (!kind) throw new Error('Unknown Fieldlink header');
  const record = readRecord(kind, reader);
  reader.finish();
  return validated(record, description);
}
export { encodeTimestamp, decodeTimestamp } from './timestamp.ts';
