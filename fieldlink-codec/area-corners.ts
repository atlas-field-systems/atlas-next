import { isObservationArea, type ObservationMeasurement } from '@atlas/protocol';
import { computeCornerArea } from '../shared/observation-area/area.ts';
import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint, zigzag, unzigzag } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

type Corners = Extract<ObservationMeasurement, { type: 'area' }>['corners'];

// Half a microdegree on each axis moves a corner by at most 7.92 cm on WGS84.
const scale = 1_000_000;

// Use the same longitude band as Core's projection. Integer microdegrees allow
// exact orientation tests even at the ends of the coordinate range.
function roundedRingCrosses(corners: Corners) {
  const halfTurn = 180 * scale;
  const points = corners.map(({ latitude, longitude }) => {
    const delta = longitude - corners[0].longitude;
    const wrapped = (delta + 3 * halfTurn) % (2 * halfTurn) - halfTurn;
    return { x: BigInt(wrapped === -halfTurn && delta > 0 ? halfTurn : wrapped), y: BigInt(latitude) };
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

export function writeCorners(writer: Writer, corners: Corners) {
  const rounded = corners.map(({ latitude, longitude }) => ({
    latitude: Math.round(latitude * scale), longitude: Math.round(longitude * scale),
  }));
  const decoded = rounded.map(({ latitude, longitude }) => ({ latitude: latitude / scale, longitude: longitude / scale }));
  const unique = new Set(rounded.map(({ latitude, longitude }) => latitude + ',' + longitude));
  const shapeCollapsed = !isObservationArea(computeCornerArea(decoded)) && isObservationArea(computeCornerArea(corners));
  if (unique.size !== rounded.length || shapeCollapsed || roundedRingCrosses(rounded)) {
    writeVarint(writer, corners.length);
    for (const corner of corners) {
      writeNumber(writer, corner.latitude);
      writeNumber(writer, corner.longitude);
    }
    return;
  }
  // Zero cannot be an exact corner count. Existing exact records remain readable.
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
    for (let i = 0; i < exactCount; i++) corners.push({ latitude: readNumber(reader), longitude: readNumber(reader) });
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
