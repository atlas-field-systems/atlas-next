import type { ObservationHorizontalError, ObservationObserver, ObservationReading } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readNumber, writeNumber } from './numbers.ts';
import { readVarint, writeVarint } from './literal.ts';

// Eight steps per octave. Reserve 1/16 of the expanded bound for centre movement.
const bounds = Array.from({ length: 256 }, (_, i) => 2 ** (Math.floor(i / 8) - 12) * (1 + i % 8 / 8));
function boundCode(error: number) {
  const index = bounds.findIndex(bound => bound * 15 / 16 >= error);
  return bounds[index] <= 1.2 * error ? index : -1;
}

const metresPerDegree = 112000; // Upper bound for either WGS84 coordinate.
function coordinateStep(bound: number) {
  return 2 ** Math.floor(Math.log2(Math.min(1, bound / (8 * Math.SQRT2 * metresPerDegree))));
}

function coordWidth(limit: number, step: number) {
  return Math.ceil(Math.log2(2 * limit / step + 1));
}

function angleDistance(a: number, b: number) {
  const delta = Math.abs(a - b);
  return Math.min(delta, 360 - delta);
}

type Position = Omit<ObservationObserver, 'altitude'>;

export function writePosition(writer: Writer, { latitude, longitude, horizontalError: error }: Position) {
  const ellipse = error.type === 'ellipse';
  writer.uint(Number(ellipse), 1);
  const axes = ellipse ? [error.semiMajor, error.semiMinor] : [error.radius];
  const codes = axes.map(boundCode);
  const bounded = codes.every(code => code >= 0);
  writer.uint(Number(bounded), 1);
  if (!bounded) {
    writeNumber(writer, latitude);
    writeNumber(writer, longitude);
    for (const axis of axes) writeNumber(writer, axis);
    if (ellipse) writeNumber(writer, error.orientation);
    return;
  }

  for (const code of codes) writer.uint(code, 8);
  const expanded = codes.map(code => bounds[code]);
  const minor = Math.min(...expanded);
  const step = coordinateStep(minor);
  const lat = Math.round(latitude / step), lon = Math.round(longitude / step);
  writer.uint(lat + 90 / step, coordWidth(90, step));
  writer.uint(lon + 180 / step, coordWidth(180, step));
  if (ellipse) {
    const index = Math.round(error.orientation * 4) % 1440;
    const shift = Math.hypot(lat * step - latitude, lon * step - longitude) * metresPerDegree;
    const rotation = angleDistance(index / 4, error.orientation) * Math.PI / 180 * Math.max(...axes);
    // Translation and rotation displace every point by at most shift + rotation.
    const margin = 1 - (shift + rotation) / minor;
    const canRotate = axes.every((axis, i) => axis <= expanded[i] * margin);
    writer.uint(Number(canRotate), 1);
    if (canRotate) writer.uint(index, 11);
    else writeNumber(writer, error.orientation);
  }
}

export function readPosition(reader: Reader): Position {
  const ellipse = reader.uint(1);
  let latitude: number, longitude: number, horizontalError: ObservationHorizontalError;
  if (!reader.uint(1)) {
    latitude = readNumber(reader);
    longitude = readNumber(reader);
    horizontalError = ellipse ? { type: 'ellipse', semiMajor: readNumber(reader), semiMinor: readNumber(reader),
      orientation: readNumber(reader) } : { type: 'circle', radius: readNumber(reader) };
  } else {
    const major = bounds[reader.uint(8)];
    const minor = ellipse ? bounds[reader.uint(8)] : major;
    const step = coordinateStep(Math.min(major, minor));
    latitude = reader.uint(coordWidth(90, step)) * step - 90;
    longitude = reader.uint(coordWidth(180, step)) * step - 180;
    horizontalError = ellipse ? { type: 'ellipse', semiMajor: major, semiMinor: minor,
      orientation: reader.uint(1) ? reader.uint(11) / 4 : readNumber(reader) } : { type: 'circle', radius: major };
  }
  return { latitude, longitude, horizontalError };
}

type Unit = 'metres' | 'azimuth' | 'elevation';
function readingStep(bound: number, unit: Unit) {
  // Keep the angular endpoints on the grid.
  return 2 ** Math.floor(Math.log2(Math.min(bound / 8, unit === 'metres' ? Infinity : 1)));
}

export function writeReading(writer: Writer, { value, error }: ObservationReading, unit: Unit) {
  const code = boundCode(error);
  if (code >= 0) {
    const step = readingStep(bounds[code], unit);
    let index = Math.round(value / step);
    if (unit === 'azimuth' && index * step === 360) index = 0;
    const unsigned = index >= 0 ? index * 2 : -index * 2 - 1;
    if (Number.isSafeInteger(unsigned)) {
      writer.uint(1, 1);
      writer.uint(code, 8);
      writeVarint(writer, unsigned);
      return;
    }
  }
  writer.uint(0, 1);
  writeNumber(writer, value);
  writeNumber(writer, error);
}

export function readReading(reader: Reader, unit: Unit): ObservationReading {
  if (!reader.uint(1)) return { value: readNumber(reader), error: readNumber(reader) };
  const error = bounds[reader.uint(8)];
  const unsigned = readVarint(reader, Number.MAX_SAFE_INTEGER);
  const index = unsigned % 2 ? -(unsigned + 1) / 2 : unsigned / 2;
  return { value: index * readingStep(error, unit), error };
}
