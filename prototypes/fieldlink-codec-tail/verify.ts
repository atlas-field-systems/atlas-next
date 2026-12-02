// Check decoded records against the promised accuracy without consulting wire codes or quantizer steps.
import { isDeepStrictEqual } from 'node:util';
import type { ObservationMeasurement } from '../../protocol/index.ts';
import type { Profile } from './domain.ts';
import type { RecordType } from './schema.ts';

type Position = Extract<ObservationMeasurement, {type: 'point'}> | Extract<ObservationMeasurement, {type: 'range'}>['observer'];
type Reading = {value: number; error: number};
type Obs = { measurement: ObservationMeasurement; confidence?: number };
function check(ok: boolean, message: string) { if (!ok) throw new Error(message); }

function reading(a: Reading, b: Reading, circular: boolean, p: Profile) {
  if (p.part === 'positions') { check(isDeepStrictEqual(a, b), 'unbudgeted reading changed'); return; }
  const diff = Math.abs(b.value - a.value);
  const shift = circular ? Math.min(diff, 360 - diff) : diff;
  check(b.error >= a.error && (b.error === a.error || b.error / a.error <= 1.2 + 2e-15), 'reading bound outside [original, 1.2 × original]');
  check(shift <= b.error - a.error && shift <= b.error / 16, 'reading interval no longer covers input');
  if (p.precision === 'field') check(shift <= 0.05, 'reading exceeds fixed field limit');
  b.value = a.value; b.error = a.error;
}
function position(a: Position, b: Position, p: Profile) {
  if (p.part === 'readings') {
    check(Object.is(a.latitude, b.latitude) && Object.is(a.longitude, b.longitude) && isDeepStrictEqual(a.horizontalError, b.horizontalError), 'unbudgeted position changed');
  }
  const shift = Math.hypot(a.latitude - b.latitude, a.longitude - b.longitude) * 112000;
  const h = a.horizontalError, k = b.horizontalError;
  let before: number[], after: number[];
  if (h.type === 'circle' && k.type === 'circle') { before = [h.radius]; after = [k.radius]; }
  else if (h.type === 'ellipse' && k.type === 'ellipse') {
    check(Object.is(h.orientation, k.orientation), 'ellipse rotated');
    before = [h.semiMajor, h.semiMinor]; after = [k.semiMajor, k.semiMinor];
  } else throw new Error('horizontal bound shape changed');
  for (let i = 0; i < before.length; i++) {
    check(after[i] >= before[i] && (after[i] === before[i] || after[i] / before[i] <= 1.2 + 2e-15), 'horizontal bound grew too far or shrank');
  }
  if (shift) {
    const minAxis = Math.min(...after);
    check(shift <= minAxis / 16 && before.every((v, i) => v <= after[i] * (1 - shift / minAxis)), 'shifted ellipse/circle does not contain original');
  }
  if (p.precision === 'field') check(shift <= 0.08, 'position exceeds fixed field limit');
  b.latitude = a.latitude; b.longitude = a.longitude; b.horizontalError = h;
  if (a.altitude && b.altitude) reading(a.altitude, b.altitude, false, p);
}
export function verifyProfile(type: RecordType, original: unknown, back: unknown, p: Profile) {
  if (type !== 'observation' || (!p.precision && !p.confidence && p.corners !== 'field')) {
    check(isDeepStrictEqual(original, back), 'exact round trip changed'); return;
  }
  const a = original as Obs, b = structuredClone(back) as Obs;
  if (p.confidence && a.confidence !== undefined && b.confidence !== undefined) {
    check(Math.abs(a.confidence - b.confidence) <= 0.005 + Number.EPSILON, 'confidence exceeds 0.005');
    b.confidence = a.confidence;
  }
  const m = a.measurement, n = b.measurement;
  if (p.precision) {
    if (m.type === 'point' && n.type === 'point') position(m, n, p);
    if ('observer' in m && 'observer' in n) position(m.observer, n.observer, p);
    if ('azimuth' in m && 'azimuth' in n) reading(m.azimuth, n.azimuth, true, p);
    if ('elevation' in m && 'elevation' in n && m.elevation && n.elevation) reading(m.elevation, n.elevation, false, p);
    if ('range' in m && 'range' in n) reading(m.range, n.range, false, p);
  }
  if (p.corners === 'field' && m.type === 'area' && n.type === 'area') {
    check(n.corners.length === m.corners.length, 'corner count changed');
    for (const [i, c] of m.corners.entries()) {
      check(Math.hypot(c.latitude - n.corners[i].latitude, c.longitude - n.corners[i].longitude) * 112000 <= 0.08, 'corner exceeds 0.08 m');
    }
    n.corners = m.corners;
  }
  check(isDeepStrictEqual(a, b), 'unbudgeted field changed');
}
