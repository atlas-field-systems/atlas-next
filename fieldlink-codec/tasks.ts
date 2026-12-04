import { commandNames, destinationName, requiredDestination, optionalDestination, reportStates, additionalTaskStates } from './dist/schema-literals.ts';
import { Reader, Writer } from './bits.ts';
import { readEnum, readId, writeEnum, writeId } from './fields.ts';
import { readStaticText } from './static-text.ts';
import { readText, writeText } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

const taskStates = [...reportStates, ...additionalTaskStates] as const;
type State<S extends string> = { state: S; reason?: string };
export type TaskState = State<typeof reportStates[number]> & { taskId: string };
type Command = { name: Exclude<typeof commandNames[number], typeof destinationName> } |
  ({ name: typeof destinationName } & Record<typeof requiredDestination[number], number> &
    Partial<Record<typeof optionalDestination[number], number>>);
export type Task = State<typeof taskStates[number]> & { taskId: string; assetId: string; command: Command };

function writeState(writer: Writer, states: readonly string[], payload: State<string>, compact: boolean) {
  writeEnum(writer, states, payload.state);
  if (compact) return;
  writer.uint(Number(payload.reason !== undefined), 1);
  if (payload.reason !== undefined) writeText(writer, payload.reason);
}

function readState<S extends string>(reader: Reader, states: readonly S[], compact: boolean): State<S> {
  const state = readEnum(reader, states);
  if (compact) return { state, reason: readStaticText(reader) };
  return reader.uint(1) ? { state, reason: readText(reader) } : { state };
}

export function writeTaskState(writer: Writer, payload: TaskState, compact: boolean) {
  writeId(writer, payload.taskId);
  writeState(writer, reportStates, payload, compact);
}

export function readTaskState(reader: Reader, compact: boolean): TaskState {
  return { taskId: readId(reader, 'T'), ...readState(reader, reportStates, compact) };
}

export function writeTask(writer: Writer, task: Task, compact: boolean) {
  writeId(writer, task.taskId);
  writeId(writer, task.assetId);
  const command = task.command;
  writeEnum(writer, commandNames, command.name);
  if (command.name === destinationName) {
    for (const key of requiredDestination) writeNumber(writer, command[key]);
    for (const key of optionalDestination) {
      const value = command[key];
      writer.uint(Number(value !== undefined), 1);
      if (value !== undefined) writeNumber(writer, value);
    }
  }
  writeState(writer, taskStates, task, compact);
}

export function readTask(reader: Reader, compact: boolean): Task {
  const taskId = readId(reader, 'T'), assetId = readId(reader, 'A');
  const name = readEnum(reader, commandNames);
  const command: Command = name === destinationName ?
    { name, latitude: readNumber(reader), longitude: readNumber(reader) } : { name };
  if (command.name === destinationName) {
    for (const key of optionalDestination) if (reader.uint(1)) command[key] = readNumber(reader);
  }
  return { taskId, assetId, command, ...readState(reader, taskStates, compact) };
}
