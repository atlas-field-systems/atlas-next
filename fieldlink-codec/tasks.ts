import { commandNames, destinationName, requiredDestination, optionalDestination, reportStates, additionalTaskStates } from './dist/schema-literals.ts';
import { Reader, Writer } from './bits.ts';
import { readEnum, readId, writeEnum, writeId } from './fields.ts';
import { readText, writeText } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

const taskStates = [...reportStates, ...additionalTaskStates] as const;
type State<S extends string> = { state: S; reason?: string };
export type TaskState = State<typeof reportStates[number]> & { taskId: string };
type Command = { name: Exclude<typeof commandNames[number], typeof destinationName> } |
  ({ name: typeof destinationName } & Record<typeof requiredDestination[number], number> &
    Partial<Record<typeof optionalDestination[number], number>>);
export type Task = State<typeof taskStates[number]> & { taskId: string; assetId: string; command: Command };

function writeState(writer: Writer, states: readonly string[], payload: State<string>) {
  writeEnum(writer, states, payload.state);
  writer.uint(Number(payload.reason !== undefined), 1);
  if (payload.reason !== undefined) writeText(writer, payload.reason);
}

function readState<S extends string>(reader: Reader, states: readonly S[]): State<S> {
  const state = readEnum(reader, states);
  return reader.uint(1) ? { state, reason: readText(reader) } : { state };
}

export function writeTaskState(writer: Writer, payload: TaskState) {
  writeId(writer, payload.taskId);
  writeState(writer, reportStates, payload);
}

export function readTaskState(reader: Reader): TaskState {
  return { taskId: readId(reader, 'T'), ...readState(reader, reportStates) };
}

export function writeTask(writer: Writer, task: Task) {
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
  writeState(writer, taskStates, task);
}

export function readTask(reader: Reader): Task {
  const taskId = readId(reader, 'T'), assetId = readId(reader, 'A');
  const name = readEnum(reader, commandNames);
  const command: Command = name === destinationName ?
    { name, latitude: readNumber(reader), longitude: readNumber(reader) } : { name };
  if (command.name === destinationName) {
    for (const key of optionalDestination) if (reader.uint(1)) command[key] = readNumber(reader);
  }
  return { taskId, assetId, command, ...readState(reader, taskStates) };
}
