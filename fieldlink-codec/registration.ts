import { commandOrder, type AssetRegistration } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readEnum, writeEnum } from './fields.ts';
import { readVarint, writeVarint } from './integers.ts';
import descriptionSchema from '../protocol/definitions/asset/asset-description.json' with { type: 'json' };
import settingSchema from '../protocol/definitions/asset/setting.json' with { type: 'json' };

const types = descriptionSchema.properties.type.enum;
const reports = descriptionSchema.properties.reports.items.enum;
export const settingName = settingSchema.properties.name.const;
const settings = [settingName];

export function writeAvailability(writer: Writer, commands: string[]) {
  const mask = commands.reduce((mask, command) => mask | (1 << commandOrder.indexOf(command)), 0);
  writer.uint(mask, commandOrder.length);
}

export function readAvailability(reader: Reader) {
  const mask = reader.uint(commandOrder.length);
  return commandOrder.filter((_, bit) => mask & (1 << bit));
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
