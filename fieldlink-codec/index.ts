import { validate, type AssetRegistration, type CameraReport, type CommandAvailability } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readNumber, writeNumber } from './numbers.ts';
import { readObservation, writeObservation, type Observation } from './observation.ts';
import { readAvailability, readRegistration, writeAvailability, writeRegistration } from './registration.ts';
import { readTask, readTaskState, writeTask, writeTaskState, type Task, type TaskState } from './tasks.ts';

// Four-bit joint record/text codes. A missing reason shares the literal code.
const header = { battery: 0, taskStateReport: 1, position: 2, camera: 3, setting: 4,
  commandAvailability: 5, task: 7, registration: 8, observation: 9 } as const;
type Position = { latitude: number; longitude: number; altitude: number; heading: number };
export type FieldlinkRecord =
  | { kind: 'battery'; payload: { percent: number } }
  | { kind: 'taskStateReport'; payload: TaskState }
  | { kind: 'position'; payload: Position }
  | { kind: 'camera'; payload: CameraReport }
  | { kind: 'setting'; payload: { name: 'pause'; value: boolean } }
  | { kind: 'commandAvailability'; payload: CommandAvailability }
  | { kind: 'task'; payload: Task }
  | { kind: 'observation'; payload: Observation }
  | { kind: 'registration'; payload: AssetRegistration };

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
  switch (record.kind) {
    case 'battery': writeNumber(writer, record.payload.percent); break;
    case 'taskStateReport': writeTaskState(writer, record.payload); break;
    case 'position':
      for (const key of ['latitude', 'longitude', 'altitude', 'heading'] as const) writeNumber(writer, record.payload[key]);
      break;
    case 'camera':
      for (const key of ['bearing', 'elevation', 'fovX', 'fovY'] as const) writeNumber(writer, record.payload[key]);
      break;
    case 'setting': writer.uint(Number(record.payload.value), 1); break;
    case 'commandAvailability': writeAvailability(writer, record.payload.availableCommands); break;
    case 'task': writeTask(writer, record.payload); break;
    case 'observation': writeObservation(writer, record.payload); break;
    case 'registration': writeRegistration(writer, record.payload); break;
  }
  return writer.finish();
}

export function decode(bytes: Uint8Array): FieldlinkRecord {
  const reader = new Reader(bytes);
  let record: FieldlinkRecord;
  switch (reader.uint(4)) {
    case header.battery: record = { kind: 'battery', payload: { percent: readNumber(reader) } }; break;
    case header.taskStateReport: record = { kind: 'taskStateReport', payload: readTaskState(reader) }; break;
    case header.position: record = { kind: 'position', payload: { latitude: readNumber(reader), longitude: readNumber(reader),
      altitude: readNumber(reader), heading: readNumber(reader) } }; break;
    case header.camera: record = { kind: 'camera', payload: { bearing: readNumber(reader), elevation: readNumber(reader),
      fovX: readNumber(reader), fovY: readNumber(reader) } }; break;
    case header.setting: record = { kind: 'setting', payload: { name: 'pause', value: !!reader.uint(1) } }; break;
    case header.commandAvailability:
      record = { kind: 'commandAvailability', payload: { availableCommands: readAvailability(reader) } }; break;
    case header.task: record = { kind: 'task', payload: readTask(reader) }; break;
    case header.observation: record = { kind: 'observation', payload: readObservation(reader) }; break;
    case header.registration: record = { kind: 'registration', payload: readRegistration(reader) }; break;
    default: throw new Error('Unknown Fieldlink header');
  }
  reader.finish();
  return validated(record);
}
export { encodeTimestamp, decodeTimestamp } from './timestamp.ts';
