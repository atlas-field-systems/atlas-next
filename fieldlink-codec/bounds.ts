import { longitudeScale } from '../shared/observation-area/area-geometry.ts';
import type { ObservationHorizontalError, ObservationObserver, ObservationReading } from '@atlas/protocol';
import { Reader, Writer } from './bits.ts';
import { readNumber, writeNumber } from './numbers.ts';
import { readVarint, writeVarint, zigzag, unzigzag } from './integers.ts';
import { DEG_TO_RAD } from '../shared/geodesy.ts';

// Eight steps per octave. Reserve 1/16 of the expanded bound for centre movement.
const bounds = Array.from({ length: 256 }, (_, i) => 2 ** (Math.floor(i / 8) - 12) * (1 + i % 8 / 8));
function expandedBound(error: number) {
  if (!error) return error;
  const target = error / (15 / 16);
  const step = Math.max(Number.MIN_VALUE, 2 ** (Math.floor(Math.log2(target)) - 3));
  return Number.isFinite(target) ? Math.min(Number.MAX_VALUE, error * 1.2, Math.ceil(target / step) * step) : Number.MAX_VALUE;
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
  const expanded = axes.map(expandedBound);
  const minor = Math.min(...expanded);
  const major = Math.max(...axes);
  const step = coordinateStep(minor);
  let lat = latitude, lon = longitude;
  const onGrid = Number.isSafeInteger(360 / step);
  if (Number.isSafeInteger(Math.round(lat / step))) lat = Math.round(lat / step) * step;
  if (Number.isSafeInteger(Math.round(lon / step))) lon = Math.round(lon / step) * step;
  const shift = Math.hypot(lat - latitude, lon - longitude) * metresPerDegree;
  // In the decoded frame the east axis stretches by the ratio of Core's longitude scales.
  const distortion = Math.abs(longitudeScale(lat) / longitudeScale(latitude) - 1) * major;
  const slack = Math.min(...axes.map((axis, i) => (1 - axis / expanded[i]) * minor));
  const keepCentre = !(shift + distortion <= slack);
  if (keepCentre) {
    lat = latitude;
    lon = longitude;
  }
  const index = ellipse ? Math.round(error.orientation * 4) % 1440 : 0;
  const rotation = ellipse ? angleDistance(index / 4, error.orientation) * DEG_TO_RAD * major : 0;
  const canRotate = rotation + (keepCentre ? 0 : shift + distortion) <= slack;
  const codes = expanded.map(bound => bounds.indexOf(bound));
  const compact = onGrid && !keepCentre && codes.every(code => code >= 0);
  writer.uint(Number(compact), 1);
  if (!compact) {
    writeNumber(writer, lat);
    writeNumber(writer, lon);
    for (const axis of expanded) writeNumber(writer, axis);
    if (ellipse) writeNumber(writer, canRotate ? index / 4 : error.orientation);
    return;
  }
  for (const code of codes) writer.uint(code, 8);
  writer.uint((lat + 90) / step, coordWidth(90, step));
  writer.uint((lon + 180) / step, coordWidth(180, step));
  if (ellipse) {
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

type ReadingAxis = 'metres' | 'azimuth' | 'elevation';
function readingStep(bound: number, axis: ReadingAxis) {
  // Keep the angular endpoints on the grid.
  return 2 ** Math.floor(Math.log2(Math.min(bound / 8, axis === 'metres' ? Infinity : 1)));
}

export function writeReading(writer: Writer, { value, error }: ObservationReading, axis: ReadingAxis) {
  const bound = expandedBound(error);
  const code = bounds.indexOf(bound);
  const step = readingStep(bound, axis);
  const nearest = Math.round(value / step);
  const rounded = nearest * step;
  if (Math.abs(rounded - value) <= bound - error) {
    value = axis === 'azimuth' && rounded === 360 ? 0 : rounded;
    const unsigned = zigzag(value / step);
    if (code >= 0 && Number.isSafeInteger(unsigned)) {
      writer.uint(1, 1);
      writer.uint(code, 8);
      writeVarint(writer, unsigned);
      return;
    }
  }
  writer.uint(0, 1);
  writeNumber(writer, value);
  writeNumber(writer, bound);
}

export function readReading(reader: Reader, axis: ReadingAxis): ObservationReading {
  if (!reader.uint(1)) return { value: readNumber(reader), error: readNumber(reader) };
  const error = bounds[reader.uint(8)];
  const unsigned = readVarint(reader, Number.MAX_SAFE_INTEGER);
  const index = unzigzag(unsigned);
  return { value: index * readingStep(error, axis), error };
}
