import { isObservationArea, type ObservationMeasurement } from '@atlas/protocol';
import { computeCornerArea } from '../shared/observation-area/area.ts';
import { Reader, Writer } from './bits.ts';
import { readVarint, writeVarint } from './literal.ts';
import { readNumber, writeNumber } from './numbers.ts';

type Corners = Extract<ObservationMeasurement, { type: 'area' }>['corners'];

// Half a microdegree on each axis moves a corner by at most 7.92 cm on WGS84.
const scale = 1_000_000;

export function writeCorners(writer: Writer, corners: Corners) {
  const rounded = corners.map(({ latitude, longitude }) => ({
    latitude: Math.round(latitude * scale), longitude: Math.round(longitude * scale),
  }));
  const decoded = rounded.map(({ latitude, longitude }) => ({ latitude: latitude / scale, longitude: longitude / scale }));
  const unique = new Set(rounded.map(({ latitude, longitude }) => latitude + ',' + longitude));
  const shapeCollapsed = !isObservationArea(computeCornerArea(decoded)) && isObservationArea(computeCornerArea(corners));
  if (unique.size !== rounded.length || shapeCollapsed) {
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
      writeVarint(writer, delta < 0 ? -2 * delta - 1 : 2 * delta);
    }
  }
}

function readOffset(reader: Reader, limit: number) {
  const value = readVarint(reader, 4 * limit * scale);
  return value % 2 === 0 ? value / 2 : -(value + 1) / 2;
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
