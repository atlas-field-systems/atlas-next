import { readPosition, writePosition, readReading, writeReading } from './bounds.ts';
import type { ObservationIndexFields, ObservationMeasurement } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readEnum, readId, writeEnum, writeId } from './fields.ts';
import { readText, readVarint, writeText, writeVarint } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';
import { readTimestamp, writeTimestamp } from './timestamp.ts';

export type Observation = ObservationIndexFields & {
  detectedKind: string; sensor: string; confidence?: number; description?: string; objectId?: string;
};
const kinds = ['rf-emission', 'person', 'vehicle', 'aircraft', 'vessel', 'unknown'];
const sensors = ['camera', 'thermal', 'radar', 'rf', 'acoustic', 'lidar', 'human', 'other'];
const shapes = ['point', 'bearing', 'bearing-range', 'range', 'area'] as const;

type Area = Extract<ObservationMeasurement, { type: 'area' }>;

function writeArea(writer: Writer, area: Area) {
  writeVarint(writer, area.corners.length);
  for (const corner of area.corners) {
    writeNumber(writer, corner.latitude);
    writeNumber(writer, corner.longitude);
  }
  writer.uint(Number(area.altitudeBand !== undefined), 1);
  if (area.altitudeBand) {
    writeNumber(writer, area.altitudeBand.bottom);
    writeNumber(writer, area.altitudeBand.top);
  }
}

function readArea(reader: Reader): Area {
  const length = readVarint(reader, Number.MAX_SAFE_INTEGER);
  const corners: Area['corners'] = [];
  for (let i = 0; i < length; i++) corners.push({ latitude: readNumber(reader), longitude: readNumber(reader) });
  const area: Area = { type: 'area', corners };
  if (reader.uint(1)) area.altitudeBand = { bottom: readNumber(reader), top: readNumber(reader) };
  return area;
}

function writeMeasurement(writer: Writer, measurement: ObservationMeasurement) {
  writeEnum(writer, shapes, measurement.type);
  if (measurement.type === 'area') return writeArea(writer, measurement);
  if (measurement.type === 'point') {
    writePosition(writer, measurement);
    writer.uint(Number(measurement.altitude !== undefined), 1);
    if (measurement.altitude) writeReading(writer, measurement.altitude, 'metres');
    return;
  }
  writePosition(writer, measurement.observer);
  writeReading(writer, measurement.observer.altitude, 'metres');
  if (measurement.type !== 'range') {
    writeReading(writer, measurement.azimuth, 'azimuth');
    writer.uint(Number(measurement.elevation !== undefined), 1);
    if (measurement.elevation) writeReading(writer, measurement.elevation, 'elevation');
  }
  if (measurement.type !== 'bearing') writeReading(writer, measurement.range, 'metres');
}

function readMeasurement(reader: Reader): ObservationMeasurement {
  const type = readEnum(reader, shapes);
  if (type === 'area') return readArea(reader);
  const position = readPosition(reader);
  if (type === 'point') {
    return reader.uint(1) ? { type, ...position, altitude: readReading(reader, 'metres') } : { type, ...position };
  }
  const observer = { ...position, altitude: readReading(reader, 'metres') };
  if (type === 'range') return { type, observer, range: readReading(reader, 'metres') };
  const azimuth = readReading(reader, 'azimuth');
  const elevation = reader.uint(1) ? { elevation: readReading(reader, 'elevation') } : {};
  if (type === 'bearing') return { type, observer, azimuth, ...elevation };
  return { type, observer, azimuth, ...elevation, range: readReading(reader, 'metres') };
}

export function writeObservation(writer: Writer, obs: Observation) {
  writeTimestamp(writer, obs.observedAt);
  writeEnum(writer, kinds, obs.detectedKind);
  writeEnum(writer, sensors, obs.sensor);
  writeMeasurement(writer, obs.measurement);
  for (const key of ['confidence', 'description', 'objectId', 'threadId'] as const) writer.uint(Number(obs[key] !== undefined), 1);
  if (obs.confidence !== undefined) writeNumber(writer, obs.confidence);
  if (obs.description !== undefined) writeText(writer, obs.description);
  if (obs.objectId !== undefined) writeId(writer, obs.objectId);
  if (obs.threadId !== undefined) {
    const [maker, sequence] = obs.threadId.split('.');
    writer.uint(Number(maker[0] === 'P'), 1);
    writeId(writer, maker);
    writeVarint(writer, Number(sequence));
  }
}

export function readObservation(reader: Reader): Observation {
  const observedAt = readTimestamp(reader), detectedKind = readEnum(reader, kinds), sensor = readEnum(reader, sensors);
  const obs: Observation = { observedAt, detectedKind, sensor, measurement: readMeasurement(reader) };
  const options = reader.uint(4);
  if (options & 8) obs.confidence = readNumber(reader);
  if (options & 4) obs.description = readText(reader);
  if (options & 2) obs.objectId = readId(reader, 'O');
  if (options & 1) {
    const maker = readId(reader, reader.uint(1) ? 'P' : 'A');
    obs.threadId = maker + '.' + readVarint(reader, 999_999_999_999_999);
  }
  return obs;
}
