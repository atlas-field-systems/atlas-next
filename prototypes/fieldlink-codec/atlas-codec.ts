// PROTOTYPE, throwaway (issue #110). A stateless, bit-packed Atlas codec driven by schema.ts.
// One header byte, then every field in schema order. No envelope (run, session, sequence).
import { records, recordTypes, type Field, type NumKind, type RecordType } from './schema.ts';

// fixed64: every number is a binary64, like the #110 research layout.
// exact: each number takes its smallest exact form (scaled decimal, binary32 or binary64).
// lossy: numbers rounded to a precision tier (0 = ~1 cm ... 3 = ~10 m).
export type NumberMode = { mode: 'fixed64' } | { mode: 'exact' } | { mode: 'lossy'; tier: 0 | 1 | 2 | 3 };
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
const nonNegative = new Set<NumKind>(['error', 'hError', 'angleError', 'angle360', 'fov', 'percent', 'unit']);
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

function decimalForm(v: number): { k: number; n: number } | undefined {
  if (Object.is(v, -0)) return undefined;
  for (let k = 0; k <= 15; k++) {
    const n = Math.round(v * 10 ** k);
    if (Math.abs(n) > 2 ** 53) return undefined;
    if (n / 10 ** k === v) return { k, n };
  }
  return undefined;
}

export function exactForm(v: number, kind: NumKind): 'decimal' | 'float32' | 'float64' {
  const w = new Writer(); writeNumber(w, v, kind, { mode: 'exact' });
  return ['decimal', 'float32', 'float64'][(w.bytes[0] >> 6) & 3] as 'decimal' | 'float32' | 'float64';
}

function writeNumber(w: Writer, v: number, kind: NumKind, mode: NumberMode) {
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

function readNumber(r: Reader, kind: NumKind, mode: NumberMode): number {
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
function writeText(w: Writer, s: string) {
  const bytes = new TextEncoder().encode(s);
  w.uvar(bytes.length); bytes.forEach(b => w.uint(b, 8));
}
function readText(r: Reader) {
  const length = r.uvar();
  return new TextDecoder().decode(Uint8Array.from({ length }, () => r.uint(8)));
}

type Json = unknown;
function obj(value: Json): Record<string, Json> { return value as Record<string, Json>; }

function write(w: Writer, field: Field, value: Json, mode: NumberMode, ctx: Context | undefined, path: string) {
  const start = w.bitCount;
  const leaf = () => w.spans.push({ path, bits: w.bitCount - start });
  switch (field.t) {
    case 'num': writeNumber(w, value as number, field.kind, mode); return leaf();
    case 'bool': w.bit(value ? 1 : 0); return leaf();
    case 'enum': w.uint(field.values.indexOf(value as string), bitsFor(field.values.length)); return leaf();
    case 'time': w.uint(Date.parse(value as string) + 2 ** 48, 49); return leaf();
    case 'text': writeText(w, value as string); return leaf();
    case 'id': {
      const s = value as string;
      const alias = ctx?.ids.indexOf(s) ?? -1;
      if (ctx) w.bit(alias >= 0 ? 1 : 0);
      if (alias >= 0) { w.uint(alias, 8); return leaf(); }
      const isUuid = uuid.test(s);
      w.bit(isUuid ? 1 : 0);
      if (isUuid) for (const hex of s.replaceAll('-', '').match(/.{8}/g)!) w.uint(parseInt(hex, 16), 32);
      else writeText(w, s);
      return leaf();
    }
    case 'arr': {
      const items = value as Json[];
      w.uvar(items.length); w.spans.push({ path: path + '.length', bits: w.bitCount - start });
      items.forEach((item, i) => write(w, field.item, item, mode, ctx, `${path}[${i}]`));
      return;
    }
    case 'union': {
      const tags = Object.keys(field.cases);
      const tag = obj(value)[field.tag] as string;
      w.uint(tags.indexOf(tag), bitsFor(tags.length)); w.spans.push({ path: `${path}.${field.tag}`, bits: w.bitCount - start });
      writeFields(w, field.cases[tag], value, mode, ctx, path, field.tag);
      return;
    }
    case 'obj': writeFields(w, field, value, mode, ctx, path); return;
  }
}
function writeFields(w: Writer, field: Field & { t: 'obj' }, value: Json, mode: NumberMode, ctx: Context | undefined, path: string, skip?: string) {
  const o = obj(value);
  const optional = field.optional ?? [];
  if (optional.length) {
    const start = w.bitCount;
    optional.forEach(name => w.bit(name in o ? 1 : 0));
    w.spans.push({ path: `${path}.(presence)`, bits: w.bitCount - start });
  }
  for (const [name, sub] of Object.entries(field.fields)) {
    if (name === skip || (optional.includes(name) && !(name in o))) continue;
    write(w, sub, o[name], mode, ctx, path ? `${path}.${name}` : name);
  }
}

function read(r: Reader, field: Field, mode: NumberMode, ctx: Context | undefined): Json {
  switch (field.t) {
    case 'num': return readNumber(r, field.kind, mode);
    case 'bool': return r.bit() === 1;
    case 'enum': return field.values[r.uint(bitsFor(field.values.length))];
    case 'time': return new Date(r.uint(49) - 2 ** 48).toISOString();
    case 'text': return readText(r);
    case 'id': {
      if (ctx && r.bit()) return ctx.ids[r.uint(8)];
      if (r.bit()) {
        const hex = Array.from({ length: 4 }, () => r.uint(32).toString(16).padStart(8, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
      }
      return readText(r);
    }
    case 'arr': return Array.from({ length: r.uvar() }, () => read(r, field.item, mode, ctx));
    case 'union': {
      const tag = Object.keys(field.cases)[r.uint(bitsFor(Object.keys(field.cases).length))];
      return { [field.tag]: tag, ...readFields(r, field.cases[tag], mode, ctx) };
    }
    case 'obj': return readFields(r, field, mode, ctx);
  }
}
function readFields(r: Reader, field: Field & { t: 'obj' }, mode: NumberMode, ctx: Context | undefined) {
  const optional = field.optional ?? [];
  const present = new Set(optional.filter(() => r.bit() === 1));
  const out: Record<string, Json> = {};
  for (const [name, sub] of Object.entries(field.fields)) {
    if (optional.includes(name) && !present.has(name)) continue;
    out[name] = read(r, sub, mode, ctx);
  }
  return out;
}

function header(type: RecordType, mode: NumberMode, ctx: Context | undefined) {
  const modeCode = mode.mode === 'fixed64' ? 0 : mode.mode === 'exact' ? 1 : 2 + mode.tier;
  return recordTypes.indexOf(type) * 16 + modeCode * 2 + (ctx ? 1 : 0);
}

export function encode(type: RecordType, record: Json, mode: NumberMode, ctx?: Context) {
  const w = new Writer();
  w.uint(header(type, mode, ctx), 8); w.spans.push({ path: '(header)', bits: 8 });
  write(w, records[type], record, mode, ctx, '');
  return { bytes: w.done(), bits: w.bitCount, spans: w.spans };
}

export function decode(bytes: Uint8Array, ctxIds?: string[]): { type: RecordType; record: Json } {
  const r = new Reader(bytes);
  const h = r.uint(8);
  const type = recordTypes[h >> 4];
  const modeCode = (h >> 1) & 7;
  const mode: NumberMode = modeCode === 0 ? { mode: 'fixed64' } : modeCode === 1 ? { mode: 'exact' }
    : { mode: 'lossy', tier: (modeCode - 2) as 0 | 1 | 2 | 3 };
  const ctx = h & 1 ? { ids: ctxIds ?? [] } : undefined;
  const record = read(r, records[type], mode, ctx);
  if (r.pos > bytes.length * 8 || bytes.length !== Math.ceil(r.pos / 8)) throw new Error('trailing or missing bytes');
  return { type, record };
}
