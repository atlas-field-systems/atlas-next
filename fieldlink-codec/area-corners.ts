import { wrapLongitude } from '../shared/observation-area/area-geometry.ts';
import { isObservationArea, type ObservationMeasurement } from '@atlas/protocol';
import { computeCornerArea } from '../shared/observation-area/area.ts';
import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint, zigzag, unzigzag } from './integers.ts';
import { readNumber, writeNumber } from './numbers.ts';

type Corners = Extract<ObservationMeasurement, { type: 'area' }>['corners'];

// Half a microdegree on each axis moves a corner by at most 7.92 cm on WGS84.
const scale = 1_000_000;

// Binary64 coordinates are integer multiples of 2^-1074. Test edge orientation
// without losing the sign of a nearly collinear determinant.
const coordinateBits = new DataView(new ArrayBuffer(8));

function exactUnits(value: number) {
  const fractionMask = (1n << 52n) - 1n;
  coordinateBits.setFloat64(0, Math.abs(value));
  const raw = coordinateBits.getBigUint64(0);
  const exponent = raw >> 52n, fraction = raw & fractionMask;
  const magnitude = exponent ? ((1n << 52n) + fraction) << (exponent - 1n) : fraction;
  return value < 0 ? -magnitude : magnitude;
}

function ringCrosses(corners: Corners, onGrid: boolean) {
  const points = corners.map(({ latitude, longitude }) => {
    const delta = wrapLongitude(longitude - corners[0].longitude);
    return onGrid ? { x: BigInt(Math.round(delta * scale)), y: BigInt(Math.round(latitude * scale)) } :
      { x: exactUnits(delta), y: exactUnits(latitude) };
  });
  type Point = typeof points[number];
  function side(a: Point, b: Point, p: Point) {
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    return cross < 0n ? -1 : cross > 0n ? 1 : 0;
  }
  function apart(a: bigint, b: bigint, c: bigint, d: bigint) {
    return (a < c && a < d && b < c && b < d) || (a > c && a > d && b > c && b > d);
  }
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 2; j < points.length; j++) {
      if (i === 0 && j === points.length - 1) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if (apart(a.x, b.x, c.x, d.x) || apart(a.y, b.y, c.y, d.y)) continue;
      if (side(a, b, c) * side(a, b, d) <= 0 && side(c, d, a) * side(c, d, b) <= 0) return true;
    }
  }
  return false;
}

// FastTwoSum splits the exact degree offset into two doubles. The residual
// recovers any low bits lost subtracting coordinates of very different sizes.
function writeExactOffset(writer: Writer, origin: number, value: number) {
  const high = value - origin;
  const low = Math.abs(value) >= Math.abs(origin) ? -origin - (high - value) : value - (high + origin);
  writeNumber(writer, high);
  writer.uint(Number(low !== 0), 1);
  if (low !== 0) writeNumber(writer, low);
  if (value === 0) writer.uint(Number(Object.is(value, -0)), 1);
}

function readExactOffset(reader: Reader, origin: number) {
  const high = readNumber(reader);
  const units = exactUnits(origin) + exactUnits(high) + (reader.uint(1) ? exactUnits(readNumber(reader)) : 0n);
  if (!units) return reader.uint(1) ? -0 : 0;
  const magnitude = units < 0n ? -units : units;
  const shift = Math.max(0, magnitude.toString(2).length - 53);
  const value = Number(magnitude >> BigInt(shift)) * 2 ** (shift - 1074);
  if (!Number.isFinite(value) || exactUnits(value) !== magnitude) throw new Error('Inexact corner coordinate');
  return units < 0n ? -value : value;
}

export function writeCorners(writer: Writer, corners: Corners) {
  const rounded = corners.map(({ latitude, longitude }) => ({
    latitude: Math.round(latitude * scale), longitude: Math.round(longitude * scale),
  }));
  const decoded = rounded.map(({ latitude, longitude }) => ({ latitude: latitude / scale, longitude: longitude / scale }));
  const unique = new Set(rounded.map(({ latitude, longitude }) => latitude + ',' + longitude));
  const invalidArea = !isObservationArea(computeCornerArea(decoded));
  const shapeBroke = invalidArea || (ringCrosses(decoded, true) && !ringCrosses(corners, false));
  if (unique.size !== rounded.length || (shapeBroke && isObservationArea(computeCornerArea(corners)))) {
    writeVarint(writer, corners.length);
    const origin = corners[0];
    writeNumber(writer, origin.latitude);
    writeNumber(writer, origin.longitude);
    for (const corner of corners.slice(1)) {
      writeExactOffset(writer, origin.latitude, corner.latitude);
      writeExactOffset(writer, origin.longitude, corner.longitude);
    }
    return;
  }
  writeVarint(writer, 0);
  writeVarint(writer, corners.length);
  const origin = rounded[0];
  writer.uint(origin.latitude + 90 * scale, 28);
  writer.uint(origin.longitude + 180 * scale, 29);
  for (const corner of rounded.slice(1)) {
    for (const axis of ['latitude', 'longitude'] as const) {
      const delta = corner[axis] - origin[axis];
      writeVarint(writer, zigzag(delta));
    }
  }
}

function readOffset(reader: Reader, limit: number) {
  const value = readVarint(reader, 4 * limit * scale);
  return unzigzag(value);
}

export function readCorners(reader: Reader): Corners {
  const exactCount = readVarint(reader, Number.MAX_SAFE_INTEGER);
  const corners: Corners = [];
  if (exactCount) {
    if (exactCount < 3) throw new Error('Too few Fieldlink area corners');
    const origin = { latitude: readNumber(reader), longitude: readNumber(reader) };
    corners.push(origin);
    for (let i = 1; i < exactCount; i++) corners.push({
      latitude: readExactOffset(reader, origin.latitude), longitude: readExactOffset(reader, origin.longitude),
    });
    return corners;
  }
  const count = readVarint(reader, Number.MAX_SAFE_INTEGER);
  if (count < 3) throw new Error('Too few Fieldlink area corners');
  const latitude = reader.uint(28) - 90 * scale, longitude = reader.uint(29) - 180 * scale;
  corners.push({ latitude: latitude / scale, longitude: longitude / scale });
  for (let i = 1; i < count; i++) corners.push({
    latitude: (latitude + readOffset(reader, 90)) / scale,
    longitude: (longitude + readOffset(reader, 180)) / scale,
  });
  return corners;
}
