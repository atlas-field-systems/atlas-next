// PROTOTYPE, throwaway (issue #110). A stateless, bit-packed Atlas codec driven by schema.ts.
// One header byte, then every field in schema order. No envelope (run, session, sequence).
import { records, recordTypes, type Field, type NumKind, type RecordType } from './schema.ts';
import { bitWidth, decimalForm, nonNegative, readExactNumber, writeExactNumber } from './exact-numbers.ts';
import { combinedProfile, type ExactProfile } from './exact-profiles.ts';

// fixed64: every number is a binary64, like the #110 research layout.
// exact: each number takes its smallest exact form (scaled decimal, binary32 or binary64).
// lossy: numbers rounded to a precision tier (0 = ~1 cm ... 3 = ~10 m).
export type NumberMode =
  | { mode: 'fixed64' }
  | { mode: 'exact' }
  | { mode: 'exact-v2'; profile: ExactProfile }
  | { mode: 'lossy'; tier: 0 | 1 | 2 | 3 };
export type Context = { ids: string[] };   // IDs both ends already know, sent as an 8-bit alias
export type Span = { path: string; bits: number };

export const tierNames = ['~1 cm', '~10 cm', '~1 m', '~10 m'];
const degreeStep = [1e-7, 1e-6, 1e-5, 1e-4];
const metreStep = [0.01, 0.1, 1, 10];
const angleStep = [0.001, 0.01, 0.1, 1];
const percentStep = [0.01, 0.1, 1, 10];
const unitStep = [1e-4, 1e-3, 1e-2, 1e-1];
const metresPerDegree = 111_320;

export function lossyStep(kind: NumKind, tier: number): number {
  switch (kind) {
    case 'lat': case 'lon': return degreeStep[tier];
    case 'metres': case 'error': case 'hError': return metreStep[tier];
    case 'angle360': case 'angle90': case 'angleError': case 'fov': return angleStep[tier];
    case 'percent': return percentStep[tier];
    case 'unit': return unitStep[tier];
  }
}
const bounds: Partial<Record<NumKind, [number, number]>> = {
  lat: [-90, 90], lon: [-180, 180], angle360: [0, 360], angle90: [-90, 90], fov: [0, 180], percent: [0, 100], unit: [0, 1],
};
// Lossy error bounds are rounded up and grow by the worst shift of the value they bound.
function boundGrowth(kind: NumKind, tier: number): number {
  if (kind === 'error') return metreStep[tier] / 2;
  if (kind === 'hError') return Math.SQRT2 * degreeStep[tier] / 2 * metresPerDegree;
  if (kind === 'angleError') return angleStep[tier] / 2;
  return 0;
}

class Writer {
  bytes: number[] = []; bitCount = 0; spans: Span[] = [];
  bit(b: number) {
    if (this.bitCount % 8 === 0) this.bytes.push(0);
    if (b) this.bytes[this.bytes.length - 1] |= 0x80 >> (this.bitCount % 8);
    this.bitCount++;
  }
  uint(value: number, width: number) {     // width up to 53
    for (let i = width - 1; i >= 0; i--) this.bit(Math.floor(value / 2 ** i) % 2);
  }
  uvar(value: number) {                    // 3 data bits + 1 continue bit per group
    const groups: number[] = [];
    do { groups.push(value % 8); value = Math.floor(value / 8); } while (value > 0);
    groups.reverse().forEach((g, i) => { this.bit(i < groups.length - 1 ? 1 : 0); this.uint(g, 3); });
  }
  done() { return Uint8Array.from(this.bytes); }
}
class Reader {
  pos = 0;
  bytes: Uint8Array;
  constructor(bytes: Uint8Array) { this.bytes = bytes; }
  bit() {
    const byte = this.bytes[this.pos >> 3];
    if (byte === undefined) throw new Error('read past end');
    return (byte >> (7 - (this.pos++ % 8))) & 1;
  }
  uint(width: number) { let v = 0; for (let i = 0; i < width; i++) v = v * 2 + this.bit(); return v; }
  uvar() { let v = 0, more = 1; while (more) { more = this.bit(); v = v * 8 + this.uint(3); } return v; }
}

const bitsFor = (n: number) => (n <= 1 ? 0 : Math.ceil(Math.log2(n)));
const f32 = new Float32Array(1);
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f32.buffer);
const u64 = new Uint32Array(f64.buffer);   // little-endian host assumed (prototype)

export function exactForm(v: number, kind: NumKind): 'decimal' | 'float32' | 'float64' {
  const w = new Writer(); writeNumber(w, v, kind, { mode: 'exact' });
  return ['decimal', 'float32', 'float64'][(w.bytes[0] >> 6) & 3] as 'decimal' | 'float32' | 'float64';
}

function writeNumber(w: Writer, v: number, kind: NumKind, mode: NumberMode, previous?: number) {
  if (mode.mode === 'exact-v2') { writeExactNumber(w, v, kind, mode.profile, previous); return; }
  if (mode.mode === 'fixed64') { f64[0] = v; w.uint(u64[1], 32); w.uint(u64[0], 32); return; }
  if (mode.mode === 'exact') {
    const signed = !nonNegative.has(kind);
    const d = decimalForm(v);
    const decimalBits = d ? 2 + 4 + (signed ? 1 : 0) + 6 + bitsFor(Math.abs(d.n) + 1) : Infinity;
    f32[0] = v;
    const f32Exact = f32[0] === v && !Number.isNaN(v);
    if (d && decimalBits <= (f32Exact ? 34 : 66)) {
      const mag = Math.abs(d.n);
      w.uint(0, 2); w.uint(d.k, 4); if (signed) w.bit(d.n < 0 ? 1 : 0);
      w.uint(bitsFor(mag + 1), 6); w.uint(mag, bitsFor(mag + 1));
    } else if (f32Exact) { w.uint(1, 2); w.uint(u32[0], 32); }
    else { f64[0] = v; w.uint(2, 2); w.uint(u64[1], 32); w.uint(u64[0], 32); }
    return;
  }
  const step = lossyStep(kind, mode.tier);
  const range = bounds[kind];
  const grown = v + boundGrowth(kind, mode.tier);
  let q = boundGrowth(kind, mode.tier) > 0 ? Math.ceil(grown / step - 1e-9) : Math.round(v / step);
  if (range) {
    const [lo, hi] = range;
    const qlo = Math.round(lo / step), qhi = Math.round(hi / step);
    if (kind === 'angle360' && q >= qhi) q = 0;
    if (kind === 'fov') q = Math.min(Math.max(q, 1), qhi - 1);
    q = Math.min(Math.max(q, qlo), qhi);
    w.uint(q - qlo, bitsFor(qhi - qlo + 1));
  } else {
    const mag = Math.abs(q);
    if (!nonNegative.has(kind)) w.bit(q < 0 ? 1 : 0);
    w.uint(bitsFor(mag + 1), 6); w.uint(mag, bitsFor(mag + 1));
  }
}

function readNumber(r: Reader, kind: NumKind, mode: NumberMode, previous?: number): number {
  if (mode.mode === 'exact-v2') return readExactNumber(r, kind, mode.profile, previous);
  if (mode.mode === 'fixed64') { u64[1] = r.uint(32); u64[0] = r.uint(32); return f64[0]; }
  if (mode.mode === 'exact') {
    const form = r.uint(2);
    if (form === 0) {
      const k = r.uint(4); const neg = !nonNegative.has(kind) && r.bit() === 1;
      const mag = r.uint(r.uint(6)); const n = neg ? -mag : mag;
      return n / 10 ** k;
    }
    if (form === 1) { u32[0] = r.uint(32); return f32[0]; }
    u64[1] = r.uint(32); u64[0] = r.uint(32); return f64[0];
  }
  const step = lossyStep(kind, mode.tier);
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const range = bounds[kind];
  let q: number;
  if (range) {
    const qlo = Math.round(range[0] / step), qhi = Math.round(range[1] / step);
    q = r.uint(bitsFor(qhi - qlo + 1)) + qlo;
  } else {
    const neg = !nonNegative.has(kind) && r.bit() === 1;
    const mag = r.uint(r.uint(6)); q = neg ? -mag : mag;
  }
  return Number((q * step).toFixed(decimals)) + 0;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const epoch2026 = Date.UTC(2026, 0, 1);
const fullTimeBias = 2 ** 48;
const measurement = records.observation.fields.measurement;
if (measurement.t !== 'union') throw new Error('expected a union of Observation measurements');
const areaCorners = measurement.cases.area.fields.corners;

function writeText(w: Writer, s: string, exact: boolean) {
  // Protocol text and IDs are nonempty. Reserve zero byte length for raw UTF-16 code units.
  if (exact && (s.length === 0 || !s.isWellFormed())) {
    w.uvar(0);
    w.uvar(s.length);
    for (let i = 0; i < s.length; i++) w.uint(s.charCodeAt(i), 16);
    return;
  }
  const bytes = new TextEncoder().encode(s);
  w.uvar(bytes.length); bytes.forEach(b => w.uint(b, 8));
}
function readText(r: Reader, exact: boolean) {
  const length = r.uvar();
  if (exact && length === 0) return Array.from({ length: r.uvar() }, () => String.fromCharCode(r.uint(16))).join('');
  return new TextDecoder('utf-8', { ignoreBOM: exact }).decode(Uint8Array.from({ length }, () => r.uint(8)));
}

function writeId(w: Writer, s: string, ctx: Context | undefined, profile: ExactProfile | undefined) {
  const index = ctx?.ids.indexOf(s) ?? -1;
  const alias = profile && index > 255 ? -1 : index;
  if (ctx) w.bit(alias >= 0 ? 1 : 0);
  if (alias >= 0) { w.uint(alias, 8); return; }
  if (profile?.uuid4) {
    const compact = uuid4.test(s);
    w.bit(compact ? 0 : 1);
    if (compact) {
      const hex = s.replaceAll('-', '');
      for (let i = 0; i < 32; i++) {
        if (i !== 12) w.uint(parseInt(hex[i], 16) % (i === 16 ? 4 : 16), i === 16 ? 2 : 4);
      }
      return;
    }
  }
  const isUuid = uuid.test(s);
  w.bit(isUuid ? 1 : 0);
  if (isUuid) for (const hex of s.replaceAll('-', '').match(/.{8}/g)!) w.uint(parseInt(hex, 16), 32);
  else writeText(w, s, profile !== undefined);
}

function readId(r: Reader, ctx: Context | undefined, profile: ExactProfile | undefined) {
  if (ctx && r.bit()) return ctx.ids[r.uint(8)];
  let hex: string;
  if (profile?.uuid4 && r.bit() === 0) {
    hex = Array.from({ length: 32 }, (_, i) => i === 12 ? '4' : (i === 16 ? 8 + r.uint(2) : r.uint(4)).toString(16)).join('');
  } else if (r.bit()) {
    hex = Array.from({ length: 4 }, () => r.uint(32).toString(16).padStart(8, '0')).join('');
  } else {
    return readText(r, profile !== undefined);
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function writeGamma(w: Writer, value: number) {
  const width = bitWidth(value + 1);
  w.uint(0, width - 1);
  w.uint(value + 1, width);
}

function readGamma(r: Reader) {
  let suffix = 0;
  while (r.bit() === 0) suffix++;
  return 2 ** suffix + r.uint(suffix) - 1;
}

const observationMasks = [8, 0, 9, 1, 12, 4, 13, 5, 2, 3, 6, 7, 10, 11, 14, 15];
const presenceCodes = observationMasks.map((mask, i) => {
  if (i === 0) return { mask, code: 0, width: 2 };
  if (i < 4) return { mask, code: i + 1, width: 3 };
  if (i < 8) return { mask, code: i + 6, width: 4 };
  return { mask, code: i + 48, width: 6 };
});

function writePresence(w: Writer, flags: boolean[], compact: boolean) {
  if (!compact) {
    for (const flag of flags) w.bit(Number(flag));
    return;
  }
  const mask = flags.reduce((a, flag) => a * 2 + Number(flag), 0);
  const { code, width } = presenceCodes.find(e => e.mask === mask)!;
  w.uint(code, width);
}

function readPresence(r: Reader, optional: readonly string[], compact: boolean) {
  if (!compact) return new Set(optional.filter(() => r.bit() === 1));
  let code = r.uint(2);
  for (let width = 2; width <= 6; width++) {
    const match = presenceCodes.find(e => e.code === code && e.width === width);
    if (match) return new Set(optional.filter((_, i) => match.mask & (8 >> i)));
    if (width < 6) code = code * 2 + r.bit();
  }
  throw new Error('invalid presence mask');
}

type Json = unknown;
function obj(value: Json): Record<string, Json> { return value as Record<string, Json>; }

function write(w: Writer, field: Field, value: Json, mode: NumberMode, ctx: Context | undefined, path: string, previous?: Json) {
  const profile = mode.mode === 'exact-v2' ? mode.profile : undefined;
  const start = w.bitCount;
  const leaf = () => w.spans.push({ path, bits: w.bitCount - start });
  switch (field.t) {
    case 'num': writeNumber(w, value as number, field.kind, mode, typeof previous === 'number' ? previous : undefined); return leaf();
    case 'bool': w.bit(value ? 1 : 0); return leaf();
    case 'enum': w.uint(field.values.indexOf(value as string), bitsFor(field.values.length)); return leaf();
    case 'time': {
      const timestamp = Date.parse(value as string);
      if (profile?.epoch) {
        const offset = timestamp - epoch2026;
        const compact = offset >= 0 && offset < 2 ** profile.epoch;
        w.bit(compact ? 0 : 1);
        if (compact) { w.uint(offset, profile.epoch); return leaf(); }
      }
      w.uint(timestamp + fullTimeBias, 49);
      return leaf();
    }
    case 'text': writeText(w, value as string, profile !== undefined); return leaf();
    case 'id': writeId(w, value as string, ctx, profile); return leaf();
    case 'arr': {
      const items = value as Json[];
      const isArea = field === areaCorners;
      if (profile?.lengths) writeGamma(w, items.length - (isArea ? 3 : 0));
      else w.uvar(items.length);
      w.spans.push({ path: path + '.length', bits: w.bitCount - start });
      items.forEach((item, i) => write(w, field.item, item, mode, ctx, `${path}[${i}]`, profile?.area && isArea ? items[i - 1] : undefined));
      return;
    }
    case 'union': {
      const tags = Object.keys(field.cases);
      const tag = obj(value)[field.tag] as string;
      if (profile?.tags && field === measurement) {
        w.bit(tag === 'point' ? 0 : 1);
        if (tag !== 'point') w.uint(tags.indexOf(tag) - 1, 2);
      } else {
        w.uint(tags.indexOf(tag), bitsFor(tags.length));
      }
      w.spans.push({ path: `${path}.${field.tag}`, bits: w.bitCount - start });
      writeFields(w, field.cases[tag], value, mode, ctx, path, field.tag);
      return;
    }
    case 'obj': writeFields(w, field, value, mode, ctx, path, undefined, previous); return;
  }
}
function writeFields(w: Writer, field: Field & { t: 'obj' }, value: Json, mode: NumberMode, ctx: Context | undefined, path: string, skip?: string, previous?: Json) {
  const o = obj(value);
  const optional = field.optional ?? [];
  if (optional.length) {
    const start = w.bitCount;
    writePresence(w, optional.map(name => name in o), mode.mode === 'exact-v2' && mode.profile.tags === true && field === records.observation);
    w.spans.push({ path: `${path}.(presence)`, bits: w.bitCount - start });
  }
  for (const [name, sub] of Object.entries(field.fields)) {
    if (name === skip || (optional.includes(name) && !(name in o))) continue;
    write(w, sub, o[name], mode, ctx, path ? `${path}.${name}` : name, previous === undefined ? undefined : obj(previous)[name]);
  }
}

function read(r: Reader, field: Field, mode: NumberMode, ctx: Context | undefined, previous?: Json): Json {
  const profile = mode.mode === 'exact-v2' ? mode.profile : undefined;
  switch (field.t) {
    case 'num': return readNumber(r, field.kind, mode, typeof previous === 'number' ? previous : undefined);
    case 'bool': return r.bit() === 1;
    case 'enum': return field.values[r.uint(bitsFor(field.values.length))];
    case 'time': {
      const timestamp = profile?.epoch && r.bit() === 0 ? epoch2026 + r.uint(profile.epoch) : r.uint(49) - fullTimeBias;
      return new Date(timestamp).toISOString();
    }
    case 'text': return readText(r, profile !== undefined);
    case 'id': return readId(r, ctx, profile);
    case 'arr': {
      const isArea = field === areaCorners;
      const length = profile?.lengths ? readGamma(r) + (isArea ? 3 : 0) : r.uvar();
      let previousItem: Json;
      return Array.from({ length }, () => {
        const item = read(r, field.item, mode, ctx, previousItem);
        if (profile?.area && isArea) previousItem = item;
        return item;
      });
    }
    case 'union': {
      const tags = Object.keys(field.cases);
      const index = profile?.tags && field === measurement
        ? (r.bit() === 0 ? 0 : r.uint(2) + 1)
        : r.uint(bitsFor(tags.length));
      const tag = tags[index];
      return { [field.tag]: tag, ...readFields(r, field.cases[tag], mode, ctx) };
    }
    case 'obj': return readFields(r, field, mode, ctx, previous);
  }
}
function readFields(r: Reader, field: Field & { t: 'obj' }, mode: NumberMode, ctx: Context | undefined, previous?: Json) {
  const optional = field.optional ?? [];
  const present = readPresence(r, optional, mode.mode === 'exact-v2' && mode.profile.tags === true && field === records.observation);
  const out: Record<string, Json> = {};
  for (const [name, sub] of Object.entries(field.fields)) {
    if (optional.includes(name) && !present.has(name)) continue;
    out[name] = read(r, sub, mode, ctx, previous === undefined ? undefined : obj(previous)[name]);
  }
  return out;
}

function header(type: RecordType, mode: NumberMode, ctx: Context | undefined) {
  const modeCode = mode.mode === 'fixed64' ? 0 : mode.mode === 'exact' ? 1
    : mode.mode === 'exact-v2' ? (mode.profile === combinedProfile ? 6 : 7) : 2 + mode.tier;
  return recordTypes.indexOf(type) * 16 + modeCode * 2 + (ctx ? 1 : 0);
}

export function encode(type: RecordType, record: Json, mode: NumberMode, ctx?: Context) {
  const w = new Writer();
  w.uint(header(type, mode, ctx), 8); w.spans.push({ path: '(header)', bits: 8 });
  write(w, records[type], record, mode, ctx, '');
  return { bytes: w.done(), bits: w.bitCount, spans: w.spans };
}

export function decode(bytes: Uint8Array, ctxIds?: string[], experiment?: ExactProfile): { type: RecordType; record: Json } {
  const r = new Reader(bytes);
  const h = r.uint(8);
  const type = recordTypes[h >> 4];
  const modeCode = (h >> 1) & 7;
  if (modeCode === 7 && !experiment) throw new Error('experimental format needs its codec profile');
  const mode: NumberMode = modeCode === 0 ? { mode: 'fixed64' } : modeCode === 1 ? { mode: 'exact' }
    : modeCode === 6 ? { mode: 'exact-v2', profile: combinedProfile }
    : modeCode === 7 && experiment ? { mode: 'exact-v2', profile: experiment }
    : { mode: 'lossy', tier: (modeCode - 2) as 0 | 1 | 2 | 3 };
  const ctx = h & 1 ? { ids: ctxIds ?? [] } : undefined;
  const record = read(r, records[type], mode, ctx);
  if (r.pos > bytes.length * 8 || bytes.length !== Math.ceil(r.pos / 8)) throw new Error('trailing or missing bytes');
  return { type, record };
}
