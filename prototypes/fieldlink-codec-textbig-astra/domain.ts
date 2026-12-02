// Experimental wire layouts. The header selects every option before any body bits are read.
import { Writer, Reader, bitsFor } from './bits.ts';
import { readLength, writeLength, type Compression } from './compression.ts';
import { gridCode, native } from './numbers.ts';
import commonBounds from './bound-indices.json' with {type:'json'};
import type { Field, NumKind, RecordType } from './schema.ts';

export type Profile = {
  name: string; compression?: Compression; units?: boolean; time?: boolean; corners?: 'exact' | 'field';
  precision?: 'field' | 'aware'; part?: 'positions' | 'readings'; confidence?: boolean; select?: 'exact' | 'bounded';
};
const units: Profile = { name: 'Atlas native units', units: true };
export const profiles: Profile[] = [
  units, { name: 'Atlas exact corners', corners: 'exact' }, { name: 'Atlas exact clock', time: true },
  { name: 'Atlas domain exact', units: true, time: true, corners: 'exact' },
  { name: 'Atlas field precision', precision: 'field', corners: 'field', confidence: true },
  { name: 'Atlas stated error', precision: 'aware' },
  { name: 'Atlas bounded exact extras', precision: 'aware', units: true, time: true, corners: 'exact' },
  { name: 'Atlas bounded + field extras', precision: 'aware', units: true, time: true, corners: 'field', confidence: true },
  { name: 'Atlas bounded position only', precision: 'aware', part: 'positions' },
  { name: 'Atlas bounded readings only', precision: 'aware', part: 'readings' },
  { name: 'Atlas field corners only', corners: 'field' },
  { name: 'Atlas confidence only', confidence: true },
  { name: 'Atlas adaptive exact', select: 'exact' },
  { name: 'Atlas adaptive bounded', precision: 'aware', corners: 'field', confidence: true, select: 'bounded' },
];
export function profileFor(type: RecordType, p: Profile) {
  if (p.select) return undefined; // The chosen constituent layout supplies its own header.
  if (type === 'observation') return p;
  if (!p.units) return undefined;
  if (['position', 'camera', 'battery'].includes(type)) return units;
  // Map-click Commands seldom hit native GPS units. Keep the old layout in combined profiles.
  return p === units && (type === 'task' || type === 'command') ? units : undefined;
}

export function writeDomainNumber(w: Writer, v: number, kind: NumKind, p: Profile,
  fallback: (w: Writer, n: number, k: NumKind) => void) {
  if (p.confidence && kind === 'unit') { w.uint(Math.round(v * 100), 7); return; }
  const grid = p.units && native[kind];
  if (grid) {
    const q = gridCode(v, grid);
    const other = new Writer();
    fallback(other, v, kind);
    const use = q !== undefined && grid[2] <= other.bitCount;
    w.bit(+use);
    if (use) w.uint(q, grid[2]);
    else w.append(other);
    return;
  }
  fallback(w, v, kind);
}
export function readDomainNumber(r: Reader, kind: NumKind, p: Profile, fallback: (r: Reader, k: NumKind) => number) {
  if (p.confidence && kind === 'unit') return r.uint(7) / 100;
  const grid = p.units && native[kind];
  if (grid && r.bit()) return (r.uint(grid[2]) + grid[1]) / 10 ** grid[0];
  return fallback(r, kind);
}

type Corner = { latitude: number; longitude: number };
const axes = ['latitude', 'longitude'] as const;
const view = new DataView(new ArrayBuffer(8));
function floatBits(n: number) { view.setFloat64(0, n); return view.getBigUint64(0); }
function bitsFloat(b: bigint) { view.setBigUint64(0, b); return view.getFloat64(0); }
function writeBig(w: Writer, n: bigint, width: number) {
  if (width > 32) w.uint(Number(n >> 32n), width - 32);
  w.uint(Number(n & 0xffffffffn), Math.min(32, width));
}
function readBig(r: Reader, width: number) {
  const high = width > 32 ? BigInt(r.uint(width - 32)) << 32n : 0n;
  return high + BigInt(r.uint(Math.min(width, 32)));
}
function zig(n: number) { return n >= 0 ? 2 * n : -2 * n - 1; }
function unzig(n: number) { return n % 2 === 0 ? n / 2 : -(n + 1) / 2; }

export function writeCorners(w: Writer, points: Corner[], p: Profile, num: (w: Writer, n: number, kind: NumKind) => void) {
  // A coarser grid can collapse two corners. Preserve the whole original ring in that case.
  if (p.corners === 'field') {
    const rounded = points.map(c => ({ latitude: Math.round(c.latitude * 1e6) / 1e6, longitude: Math.round(c.longitude * 1e6) / 1e6 }));
    if (new Set(rounded.map(c => c.latitude + '/' + c.longitude)).size === points.length) points = rounded;
  }
  writeLength(w, points.length - 3, p.compression?.gamma);
  if (p.compression?.corners === 'prefix') return writePrefixCorners(w, points, num);
  if (p.compression?.corners === 'adaptive') {
    const astra = new Writer(), prefix = new Writer();
    writeOffsetCorners(astra, points);
    writePrefixCorners(prefix, points, num);
    const usePrefix = prefix.bitCount < astra.bitCount;
    w.bit(Number(usePrefix));
    w.append(usePrefix ? prefix : astra);
  } else writeOffsetCorners(w, points);
}

function writeOffsetCorners(w: Writer, points: Corner[]) {
  const candidates = [1e5, 1e6, 1e7];
  const form = candidates.findIndex(scale => points.every(c => axes.every(a => Object.is(Math.round(c[a] * scale) / scale, c[a]) && !Object.is(c[a], -0))));
  w.uint(form < 0 ? 3 : form, 2);
  for (const axis of axes) {
    const first = points[0][axis];
    if (form < 0) {
      const base = floatBits(first);
      writeBig(w, base, 64);
      const offsets = points.slice(1).map(c => base ^ floatBits(c[axis]));
      const width = offsets.reduce((max, n) => Math.max(max, n === 0n ? 0 : n.toString(2).length), 0);
      w.uint(width, 7);
      for (const n of offsets) writeBig(w, n, width);
    } else {
      const scale = candidates[form], limit = axis === 'latitude' ? 90 : 180;
      const base = Math.round(first * scale);
      w.uint(base + limit * scale, bitsFor(2 * limit * scale + 1));
      const offsets = points.slice(1).map(c => zig(Math.round(c[axis] * scale) - base));
      const width = bitsFor(offsets.reduce((max, n) => Math.max(max, n), 0) + 1);
      w.uint(width, 6);
      for (const n of offsets) w.uint(n, width);
    }
  }
}
export function readCorners(r: Reader, p: Profile, num: (kind: NumKind) => number) {
  const n = readLength(r, p.compression?.gamma) + 3;
  if (p.compression?.corners === 'prefix' || (p.compression?.corners === 'adaptive' && r.bit())) {
    return readPrefixCorners(r, n, num);
  }
  const form = r.uint(2);
  const points = Array.from({ length: n }, () => ({ latitude: 0, longitude: 0 }));
  for (const axis of axes) {
    if (form === 3) {
      const base = readBig(r, 64), width = r.uint(7);
      points[0][axis] = bitsFloat(base);
      for (let i = 1; i < n; i++) points[i][axis] = bitsFloat(base ^ readBig(r, width));
    } else {
      const scale = [1e5, 1e6, 1e7][form], limit = axis === 'latitude' ? 90 : 180;
      const base = r.uint(bitsFor(2 * limit * scale + 1)) - limit * scale, width = r.uint(6);
      points[0][axis] = base / scale;
      for (let i = 1; i < n; i++) points[i][axis] = (base + unzig(r.uint(width))) / scale;
    }
  }
  return points;
}

// Sol's binary64 prefix against the immediately preceding vertex, within this ring only.
function writePrefixCorners(w: Writer, points: Corner[], num: (w: Writer, n: number, kind: NumKind) => void) {
  for (const [i, point] of points.entries()) {
    for (const [axis, kind] of [['latitude', 'lat'], ['longitude', 'lon']] as const) {
      const value = point[axis];
      if (i === 0) {
        num(w, value, kind);
        continue;
      }
      const remainder = floatBits(value) ^ floatBits(points[i - 1][axis]);
      const leading = Math.min(43, 64 - (remainder === 0n ? 0 : remainder.toString(2).length));
      const ordinary = new Writer();
      num(ordinary, value, kind);
      const usePrefix = leading >= 12 && 5 + 64 - leading < ordinary.bitCount;
      w.bit(Number(usePrefix));
      if (usePrefix) {
        w.uint(leading - 12, 5);
        writeBig(w, remainder, 64 - leading);
      } else w.append(ordinary);
    }
  }
}

function readPrefixCorners(r: Reader, count: number, num: (kind: NumKind) => number) {
  const points: Corner[] = [];
  for (let i = 0; i < count; i++) {
    const readAxis = (axis: keyof Corner, kind: NumKind) => i > 0 && r.bit()
      ? bitsFloat(floatBits(points[i - 1][axis]) ^ readBig(r, 52 - r.uint(5)))
      : num(kind);
    points.push({ latitude: readAxis('latitude', 'lat'), longitude: readAxis('longitude', 'lon') });
  }
  return points;
}

type Obj = Record<string, unknown>;
type ObjectField = Extract<Field, {t: 'obj'}>;
type WriteN = (dst: Writer, n: number, kind: NumKind) => void;
type ReadN = (kind: NumKind) => number;
const positionFields = ['latitude', 'longitude', 'horizontalError'];
const readingFields = ['value', 'error'];
// Logarithmic bounds use 32 octaves, 8 equally spaced mantissas in each.
// Reserve 1/16 of the decoded bound for rounding the reported centre.
const bounds = Array.from({ length: 256 }, (_, i) => 2 ** ((i >> 3) - 12) * (1 + (i % 8) / 8));
export function boundIndex(error: number) {
  const target = error * (16 / 15);
  if (target < bounds[0] || target > bounds[255]) return -1;
  const i = bounds.findIndex(b => b * 15 / 16 >= error);
  return i >= 0 && bounds[i] <= error * 1.2 ? i : -1;
}
const geoMax = 112000; // upper bound on WGS84 meridional and parallel metres per degree
function writeBound(w: Writer, code: number, kind: keyof typeof commonBounds, compact: boolean | undefined) {
  if (compact) {
    const index = commonBounds[kind].indexOf(code);
    w.bit(Number(index >= 0));
    if (index >= 0) return w.uint(index, 3);
  }
  w.uint(code, 8);
}

function readBound(r: Reader, kind: keyof typeof commonBounds, compact: boolean | undefined) {
  if (compact && r.bit()) {
    const code = commonBounds[kind][r.uint(3)];
    if (code === undefined) throw new Error('invalid compact bound index');
    return bounds[code];
  }
  return bounds[r.uint(8)];
}

function stepFor(bound: number, horizontal: boolean, fixed: boolean, angular = false) {
  const max = horizontal ? bound / (8 * Math.SQRT2 * geoMax) : bound / 8;
  const cap = fixed ? (horizontal ? 1e-6 : 0.1) : Infinity;
  // Dyadic steps reconstruct exactly. Prevent circular/polar endpoints falling between grid lines.
  return 2 ** Math.floor(Math.log2(Math.min(max, cap, horizontal || angular ? 1 : Infinity)));
}
function circularDistance(a: number, b: number) { const d = Math.abs(a - b); return Math.min(d, 360 - d); }
function writeOrientation(w: Writer, original: number, shift: number, axes: number[], expanded: number[],
  compact: boolean | undefined, num: WriteN) {
  if (!compact) return num(w, original, 'angle360');
  const exact = new Writer();
  num(exact, original, 'angle360');
  const index = Math.round(original * 4) % 1440;
  const arc = circularDistance(original, index / 4) * Math.PI / 180 * Math.max(...axes);
  // A disk with radius shift + arc accounts for both transformations. It fits
  // into the margin between the aligned input ellipse and the enlarged ellipse.
  const margin = 1 - (shift + arc) / Math.min(...expanded);
  const useGrid = exact.bitCount > 11 && axes.every((axis, i) => axis <= expanded[i] * margin);
  w.bit(Number(useGrid));
  if (useGrid) w.uint(index, 11);
  else w.append(exact);
}

function readOrientation(r: Reader, compact: boolean | undefined, num: ReadN) {
  if (!compact || !r.bit()) return num('angle360');
  const index = r.uint(11);
  if (index >= 1440) throw new Error('invalid ellipse orientation');
  return index / 4;
}

function readScalar(r: Reader, kind: NumKind, step: number) {
  if (kind === 'angle360') return r.uint(bitsFor(360 / step)) * step;
  if (kind === 'angle90') return (r.uint(bitsFor(180 / step + 1)) - 90 / step) * step;
  return unzig(r.uvar()) * step;
}
function writeScalar(w: Writer, kind: NumKind, q: number, step: number) {
  if (kind === 'angle360') w.uint(q, bitsFor(360 / step));
  else if (kind === 'angle90') w.uint(q + 90 / step, bitsFor(180 / step + 1));
  else w.uvar(zig(q));
}
export function writeGroup(w: Writer, field: ObjectField, o: Obj, p: Profile, num: WriteN) {
  if (!p.precision) return;
  const fixed = p.precision === 'field';
  if (p.part !== 'readings' && 'horizontalError' in field.fields) {
    const h = o.horizontalError as Obj, circle = h.type === 'circle';
    const values = circle ? [Number(h.radius)] : [Number(h.semiMajor), Number(h.semiMinor)];
    const codes = values.map(boundIndex);
    w.bit(+codes.every(i => i >= 0));
    if (codes.some(i => i < 0)) return;
    w.bit(+!circle);
    for (const code of codes) writeBound(w, code, 'horizontal', p.compression?.compactBounds);
    const expanded = codes.map(i => bounds[i]);
    const step = stepFor(Math.min(...expanded), true, fixed);
    let latitudeShift = 0;
    let longitudeShift = 0;
    for (const [key, limit] of [['latitude', 90], ['longitude', 180]] as const) {
      const original = Number(o[key]);
      const index = Math.round(original / step);
      w.uint(index + limit / step, bitsFor(2 * limit / step + 1));
      if (key === 'latitude') latitudeShift = index * step - original;
      else longitudeShift = index * step - original;
    }
    if (!circle) writeOrientation(w, Number(h.orientation), Math.hypot(latitudeShift, longitudeShift) * geoMax,
      values, expanded, p.compression?.ellipseOrientation, num);
    return positionFields;
  }
  if (p.part === 'positions' || field.fields.value?.t !== 'num' || field.fields.error?.t !== 'num') return;
  const kind = field.fields.value.kind, value = Number(o.value), err = Number(o.error);
  const code = boundIndex(err);
  if (code < 0) { w.bit(0); return; }
  const b = bounds[code];
  const step = stepFor(b, false, fixed, kind !== 'metres');
  let q = Math.round(value / step);
  if (kind === 'angle360' && q === 360 / step) q = 0;
  const delta = kind === 'angle360' ? circularDistance(value, q * step) : Math.abs(value - q * step);
  const use = Number.isSafeInteger(zig(q)) && delta <= b / 16;
  w.bit(+use);
  if (!use) return;
  writeBound(w, code, kind === 'metres' ? 'metres' : 'degrees', p.compression?.compactBounds);
  writeScalar(w, kind, q, step);
  return readingFields;
}
export function readGroup(r: Reader, field: ObjectField, p: Profile, num: ReadN): Obj {
  if (!p.precision) return {};
  const fixed = p.precision === 'field';
  if (p.part !== 'readings' && 'horizontalError' in field.fields) {
    if (!r.bit()) return {};
    const ellipse = r.bit();
    const major = readBound(r, 'horizontal', p.compression?.compactBounds);
    const minor = ellipse ? readBound(r, 'horizontal', p.compression?.compactBounds) : major;
    const step = stepFor(Math.min(major, minor), true, fixed);
    const coord = (limit: number) => (r.uint(bitsFor(2 * limit / step + 1)) - limit / step) * step;
    const latitude = coord(90), longitude = coord(180);
    const horizontalError = ellipse ? {type: 'ellipse', semiMajor: major, semiMinor: minor, orientation: readOrientation(r, p.compression?.ellipseOrientation, num)}
      : {type: 'circle', radius: major};
    return { latitude, longitude, horizontalError };
  }
  if (p.part === 'positions' || field.fields.value?.t !== 'num' || field.fields.error?.t !== 'num' || !r.bit()) return {};
  const kind = field.fields.value.kind;
  const error = readBound(r, kind === 'metres' ? 'metres' : 'degrees', p.compression?.compactBounds);
  return { value: readScalar(r, kind, stepFor(error, false, fixed, kind !== 'metres')), error };
}
