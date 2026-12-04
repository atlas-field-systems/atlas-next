import { commandOrder } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readEnum, readId, writeEnum, writeId } from './fields.ts';
import { readText, writeText } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

const reportStates = ['running', 'done', 'failed', 'cancelled'] as const;
const taskStates = [...reportStates, 'pending', 'queued'] as const;
type State<S extends string> = { state: S; reason?: string };
export type TaskState = State<typeof reportStates[number]> & { taskId: string };
type Command = { name: string; latitude?: number; longitude?: number; altitude?: number };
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
  if (command.name === 'move-to') {
    writeNumber(writer, command.latitude!);
    writeNumber(writer, command.longitude!);
    writer.uint(Number(command.altitude !== undefined), 1);
    if (command.altitude !== undefined) writeNumber(writer, command.altitude);
  }
  writeState(writer, taskStates, task);
}

export function readTask(reader: Reader): Task {
  const taskId = readId(reader, 'T'), assetId = readId(reader, 'A');
  const command: Command = { name: readEnum(reader, commandOrder) };
  if (command.name === 'move-to') {
    command.latitude = readNumber(reader);
    command.longitude = readNumber(reader);
    if (reader.uint(1)) command.altitude = readNumber(reader);
  }
  return { taskId, assetId, command, ...readState(reader, taskStates) };
}
