import { commandAvailabilityErrors, validate, type AssetDescription, type AssetRegistration, type CameraReport, type CommandAvailability } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { checkLiteralChoice, lowerTierSize, readStaticText, tryStaticText } from './static-text.ts';
import { loadNeuralProfile, type NeuralProfile } from './neural/profile.ts';
import { maxNeuralTokens, readNeuralText, writeNeuralText } from './neural/framing.ts';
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
  compact?: {
    header: number;
    field: Extract<keyof Payloads[K], 'reason' | 'description'>;
  };
  write(writer: Writer, payload: Payloads[K], compact: boolean): void;
  read(reader: Reader, compact: boolean): Payloads[K];
};

// Four-bit joint record/text codes. A missing reason shares the literal code.
const codecs: { [K in Kind]: Codec<K> } = {
  battery: { header: 0, write: (writer, payload) => writeNumber(writer, payload.percent), read: reader => ({ percent: readNumber(reader) }) },
  taskStateReport: { header: 1, compact: { header: 10, field: 'reason' }, write: writeTaskState, read: readTaskState },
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
  task: { header: 7, compact: { header: 11, field: 'reason' }, write: writeTask, read: readTask },
  registration: { header: 8, write: writeRegistration, read: readRegistration },
  observation: { header: 9, compact: { header: 12, field: 'description' }, write: writeObservation, read: readObservation },
};
const kinds = new Map<number, Kind>();
for (const kind of Object.keys(codecs) as Kind[]) {
  const { header, compact } = codecs[kind];
  kinds.set(header, kind);
  if (compact) kinds.set(compact.header, kind);
}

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

function writeRecord<K extends Kind>(record: RecordOf<K>, header = codecs[record.kind].header) {
  const writer = new Writer();
  const codec = codecs[record.kind];
  writer.uint(header, 4);
  codec.write(writer, record.payload, header !== codec.header);
  return writer;
}

function noteOf<K extends Kind>(record: RecordOf<K>) {
  const compact = codecs[record.kind].compact;
  if (compact) {
    const note = record.payload[compact.field];
    if (typeof note === 'string') return note;
  }
}

function readRecord<K extends Kind>(kind: K, reader: Reader, compact: boolean): RecordOf<K> {
  return { kind, payload: codecs[kind].read(reader, compact) };
}

// Records still over this many bytes after the static and literal tiers try neural (D346, D356).
export const neuralThreshold = 74;

function createCodec(profile?: NeuralProfile) {
  let neuralThresholdCrossings = 0;
  let neuralEncodeCalls = 0;
  function encode(record: FieldlinkRecord, description?: AssetDescription): Uint8Array {
    if (!Object.hasOwn(codecs, record.kind)) throw new Error('Unknown Fieldlink kind');
    validated(record, description);
    const note = noteOf(record), header = codecs[record.kind].compact?.header;
    if (note === undefined || header === undefined) return writeRecord(record).finish();

    const prefix = writeRecord(record, header);
    const staticWriter = profile ? prefix.copy() : prefix;
    const lower = tryStaticText(staticWriter, note) ? staticWriter.finish() : writeRecord(record).finish();
    if (!profile || lower.length <= neuralThreshold) return lower;
    neuralThresholdCrossings++;
    const code = profile.tryEncode(note);
    if (!code) return lower;
    neuralEncodeCalls++;
    writeNeuralText(prefix, code);
    const frame = prefix.finish();
    return frame.length < lower.length ? frame : lower;
  }

  function decode(bytes: Uint8Array, description?: AssetDescription): FieldlinkRecord {
    const reader = new Reader(bytes);
    const header = reader.uint(4);
    const kind = kinds.get(header);
    if (!kind) throw new Error('Unknown Fieldlink header');
    const compact = codecs[kind].compact;
    const hasCompactText = header === compact?.header;
    const record = readRecord(kind, reader, hasCompactText);
    if (hasCompactText) {
      const metadata = reader.bitsRead;
      let text;
      if (reader.uint(1)) {
        if (!profile) throw new Error('Fieldlink frame requires the neural profile');
        text = profile.decodeCompact(readNeuralText(reader));
        const lower = lowerTierSize(metadata, text);
        if (lower <= neuralThreshold || bytes.length >= lower) throw new Error('Noncanonical neural tier choice');
      } else text = readStaticText(reader);
      Object.assign(record.payload, { [compact.field]: text });
    } else {
      const note = noteOf(record);
      if (note !== undefined) checkLiteralChoice(note, reader.bitsRead);
    }
    reader.finish();
    return validated(record, description);
  }

  return {
    encode, decode,
    get neuralThresholdCrossings() { return neuralThresholdCrossings; },
    get neuralEncodeCalls() { return neuralEncodeCalls; },
  };
}

export const { encode, decode } = createCodec();

export function loadNeuralCodec(modelDirectory: string, { maxEncodeTokens = 76 }: { maxEncodeTokens?: number } = {}) {
  if (!Number.isSafeInteger(maxEncodeTokens) || maxEncodeTokens < 0) {
    throw new RangeError('maxEncodeTokens must be a nonnegative safe integer');
  }
  return createCodec(loadNeuralProfile(modelDirectory, Math.min(maxEncodeTokens, maxNeuralTokens)));
}
export { encodeTimestamp, decodeTimestamp } from './timestamp.ts';
