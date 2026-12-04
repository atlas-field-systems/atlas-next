import { commandOrder, type AssetRegistration } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readEnum, writeEnum } from './fields.ts';
import { readVarint, writeVarint } from './literal.ts';

const types = ['quadcopter', 'fixed-wing', 'rover', 'sensor'];
const reports = ['position', 'battery', 'setting', 'observation', 'camera'];
const settings = ['pause'];

export function writeAvailability(writer: Writer, commands: string[]) {
  const mask = commands.reduce((mask, command) => mask | (1 << commandOrder.indexOf(command)), 0);
  writer.uint(mask, commandOrder.length);
  if (commands.length < 2) return;
  // Preserve the reported order when the mask alone cannot recover it.
  const ordered = commandOrder.filter(command => commands.includes(command));
  const reordered = commands.some((command, index) => command !== ordered[index]);
  writer.uint(Number(reordered), 1);
  if (reordered) for (const command of commands) writeEnum(writer, commandOrder, command);
}

export function readAvailability(reader: Reader) {
  const mask = reader.uint(commandOrder.length);
  const commands = commandOrder.filter((_, bit) => mask & (1 << bit));
  if (commands.length < 2 || !reader.uint(1)) return commands;
  const ordered = commands.map(() => readEnum(reader, commandOrder));
  if (!commands.every(command => ordered.includes(command))) throw new Error('Invalid availability order');
  return ordered;
}

function writeList(writer: Writer, options: readonly string[], values: string[]) {
  writeVarint(writer, values.length);
  for (const value of values) writeEnum(writer, options, value);
}

function readList(reader: Reader, options: readonly string[]) {
  const length = readVarint(reader, Number.MAX_SAFE_INTEGER);
  const values: string[] = [];
  for (let i = 0; i < length; i++) values.push(readEnum(reader, options));
  return values;
}

export function writeRegistration(writer: Writer, { description, availableCommands }: AssetRegistration) {
  writeEnum(writer, types, description.type);
  writeList(writer, reports, description.reports);
  writeList(writer, commandOrder, description.commands);
  writeList(writer, settings, description.settings);
  writeAvailability(writer, availableCommands);
}

export function readRegistration(reader: Reader): AssetRegistration {
  const description = { type: readEnum(reader, types), reports: readList(reader, reports),
    commands: readList(reader, commandOrder), settings: readList(reader, settings) };
  return { description, availableCommands: readAvailability(reader) };
}
