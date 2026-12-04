import commandSchema from '../protocol/definitions/tasks/command.json' with { type: 'json' };
import { commandOrder } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readEnum, readId, writeEnum, writeId } from './fields.ts';
import { readText, writeText } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

const reportStates = ['running', 'done', 'failed', 'cancelled'] as const;
const taskStates = [...reportStates, 'pending', 'queued'] as const;
type State<S extends string> = { state: S; reason?: string };
export type TaskState = State<typeof reportStates[number]> & { taskId: string };
const destination = commandSchema.oneOf.find(form => form.properties.name.$ref.endsWith('/withDestination'))!;
type Parameter = Exclude<keyof typeof destination.properties, 'name'>;
const required = new Set(destination.required);
// Required numbers precede optional numbers, alphabetically within each group.
const fields = Object.keys(destination.properties).filter((key): key is Parameter => key !== 'name').sort();
const parameters = [...fields.filter(key => required.has(key)), ...fields.filter(key => !required.has(key))];
type Command = { name: string } & Partial<Record<Parameter, number>>;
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
  writeEnum(writer, commandOrder, command.name);
  if (command.name === commandSchema.definitions.withDestination.const) {
    for (const key of parameters) {
      const value = command[key];
      if (!required.has(key)) writer.uint(Number(value !== undefined), 1);
      if (value !== undefined) writeNumber(writer, value);
    }
  }
  writeState(writer, taskStates, task);
}

export function readTask(reader: Reader): Task {
  const taskId = readId(reader, 'T'), assetId = readId(reader, 'A');
  const command: Command = { name: readEnum(reader, commandOrder) };
  if (command.name === commandSchema.definitions.withDestination.const) {
    for (const key of parameters) {
      if (required.has(key) || reader.uint(1)) command[key] = readNumber(reader);
    }
  }
  return { taskId, assetId, command, ...readState(reader, taskStates) };
}
