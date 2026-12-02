// Check decoded records against the promised accuracy without consulting wire codes or quantizer steps.
import { isDeepStrictEqual } from 'node:util';
import type { ObservationMeasurement } from '../../protocol/index.ts';
import type { Profile } from './domain.ts';
import type { RecordType } from './schema.ts';

type Position = Extract<ObservationMeasurement, {type: 'point'}> | Extract<ObservationMeasurement, {type: 'range'}>['observer'];
type Reading = {value: number; error: number};
export type Accuracy = Partial<Record<'boundFactor' | 'horizontalMetres' | 'altitudeMetres' |
  'rangeMetres' | 'orientationDegrees' | 'azimuthDegrees' | 'elevationDegrees' | 'cornerMetres' | 'confidence', number>>;
function maximum(accuracy: Accuracy | undefined, key: keyof Accuracy, value: number) {
  if (accuracy) accuracy[key] = Math.max(accuracy[key] ?? 0, value);
}
type Obs = { measurement: ObservationMeasurement; confidence?: number };
function check(ok: boolean, message: string) { if (!ok) throw new Error(message); }

function reading(a: Reading, b: Reading, key: keyof Accuracy, p: Profile, accuracy?: Accuracy) {
  if (p.part === 'positions') { check(isDeepStrictEqual(a, b), 'unbudgeted reading changed'); return; }
  const diff = Math.abs(b.value - a.value);
  const shift = key === 'azimuthDegrees' ? Math.min(diff, 360 - diff) : diff;
  check(b.error >= a.error && (b.error === a.error || b.error / a.error <= 1.2 + 2e-15), 'reading bound outside [original, 1.2 × original]');
  check(shift <= b.error - a.error && shift <= b.error / 16, 'reading interval no longer covers input');
  if (p.precision === 'field') check(shift <= 0.05, 'reading exceeds fixed field limit');
  maximum(accuracy, key, shift);
  maximum(accuracy, 'boundFactor', a.error === 0 ? 1 : b.error / a.error);
  b.value = a.value; b.error = a.error;
}
function position(a: Position, b: Position, p: Profile, accuracy?: Accuracy) {
  if (p.part === 'readings') {
    check(Object.is(a.latitude, b.latitude) && Object.is(a.longitude, b.longitude) && isDeepStrictEqual(a.horizontalError, b.horizontalError), 'unbudgeted position changed');
  }
  const shift = Math.hypot(a.latitude - b.latitude, a.longitude - b.longitude) * 112000;
  maximum(accuracy, 'horizontalMetres', shift);
  const h = a.horizontalError, k = b.horizontalError;
  let before: number[], after: number[];
  let arc = 0;
  if (h.type === 'circle' && k.type === 'circle') { before = [h.radius]; after = [k.radius]; }
  else if (h.type === 'ellipse' && k.type === 'ellipse') {
    const diff = Math.abs(h.orientation - k.orientation);
    const angle = Math.min(diff, 360 - diff);
    check(p.compression?.ellipseOrientation ? angle <= 0.125 : Object.is(h.orientation, k.orientation), 'ellipse rotation outside policy');
    before = [h.semiMajor, h.semiMinor];
    after = [k.semiMajor, k.semiMinor];
    arc = angle * Math.PI / 180 * Math.max(...before);
    maximum(accuracy, 'orientationDegrees', angle);
  } else throw new Error('horizontal bound shape changed');
  for (let i = 0; i < before.length; i++) {
    maximum(accuracy, 'boundFactor', before[i] === 0 ? 1 : after[i] / before[i]);
    check(after[i] >= before[i] && (after[i] === before[i] || after[i] / before[i] <= 1.2 + 2e-15), 'horizontal bound grew too far or shrank');
  }
  if (shift || arc) {
    const minAxis = Math.min(...after);
    check(shift <= minAxis / 16 && before.every((v, i) => v <= after[i] * (1 - (shift + arc) / minAxis)),
      'shifted or rotated ellipse/circle does not contain original');
  }
  if (p.precision === 'field') check(shift <= 0.08, 'position exceeds fixed field limit');
  b.latitude = a.latitude; b.longitude = a.longitude; b.horizontalError = h;
  if (a.altitude && b.altitude) reading(a.altitude, b.altitude, 'altitudeMetres', p, accuracy);
}
export function verifyProfile(type: RecordType, original: unknown, back: unknown, p: Profile, accuracy?: Accuracy) {
  if (type !== 'observation' || (!p.precision && !p.confidence && p.corners !== 'field')) {
    check(isDeepStrictEqual(original, back), 'exact round trip changed'); return;
  }
  const a = original as Obs, b = structuredClone(back) as Obs;
  if (p.confidence && a.confidence !== undefined && b.confidence !== undefined) {
    check(Math.abs(a.confidence - b.confidence) <= 0.005 + Number.EPSILON, 'confidence exceeds 0.005');
    maximum(accuracy, 'confidence', Math.abs(a.confidence - b.confidence));
    b.confidence = a.confidence;
  }
  const m = a.measurement, n = b.measurement;
  if (p.precision) {
    if (m.type === 'point' && n.type === 'point') position(m, n, p, accuracy);
    if ('observer' in m && 'observer' in n) position(m.observer, n.observer, p, accuracy);
    if ('azimuth' in m && 'azimuth' in n) reading(m.azimuth, n.azimuth, 'azimuthDegrees', p, accuracy);
    if ('elevation' in m && 'elevation' in n && m.elevation && n.elevation) reading(m.elevation, n.elevation, 'elevationDegrees', p, accuracy);
    if ('range' in m && 'range' in n) reading(m.range, n.range, 'rangeMetres', p, accuracy);
  }
  if (p.corners === 'field' && m.type === 'area' && n.type === 'area') {
    check(n.corners.length === m.corners.length, 'corner count changed');
    for (const [i, c] of m.corners.entries()) {
      const shift = Math.hypot(c.latitude - n.corners[i].latitude, c.longitude - n.corners[i].longitude) * 112000;
      check(shift <= 0.08, 'corner exceeds 0.08 m');
      maximum(accuracy, 'cornerMetres', shift);
    }
    n.corners = m.corners;
  }
  check(isDeepStrictEqual(a, b), 'unbudgeted field changed');
}
