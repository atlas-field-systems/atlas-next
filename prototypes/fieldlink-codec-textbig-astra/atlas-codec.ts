// PROTOTYPE, throwaway (issue #110). A stateless, bit-packed Atlas codec driven by schema.ts.
// One header byte, then every field in schema order. No envelope (run, session, sequence).
import { records, recordTypes, type Field, type NumKind, type RecordType } from './schema.ts';

import { readStaticText, writeStaticText } from './text-codec.ts';
import { readReason, writeReason, type Reason } from './reason-code.ts';
import { readQueue, readRelativeId, writeQueue, writeRelativeId } from './queue-id.ts';
import { checkId, readId, writeId } from './short-id.ts';
import { applicable, tailMethods, type TailMethod, type TailLayout } from './tail-layouts.ts';
import { Writer, Reader, bitsFor } from './bits.ts';
import { numberPlan, readNumber as readCombinedNumber } from './numbers.ts';
import { readLength, writeLength, readSymbol, writeSymbol } from './compression.ts';
import { profiles, profileFor, writeDomainNumber, readDomainNumber, writeGroup, readGroup, writeCorners, readCorners, type Profile } from './domain.ts';

// fixed64: every number is a binary64, like the #110 research layout.
// exact: each number takes its smallest exact form (scaled decimal, binary32 or binary64).
// lossy: numbers rounded to a precision tier (0 = ~1 cm ... 3 = ~10 m).
export type NumberMode = { mode: 'domain'; profile: Profile } | { mode: 'fixed64' } | { mode: 'exact' } | { mode: 'lossy'; tier: 0 | 1 | 2 | 3 };
export type Context = { ids?: string[]; tail?: TailLayout; makerId?: number; encodeText?: (text: string) => string; decodeText?: (bits: string) => string };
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

const f32 = new Float32Array(1);
const f64 = new Float64Array(1);
const u32 = new Uint32Array(f32.buffer);
const u64 = new Uint32Array(f64.buffer);   // little-endian host assumed (prototype)

function decimalForm(v: number): { k: number; n: number } | undefined {
  if (Object.is(v, -0)) return undefined;
  for (let k = 0; k <= 15; k++) {
    const n = Math.round(v * 10 ** k);
    if (!Number.isSafeInteger(n)) return undefined;
    if (n / 10 ** k === v) return { k, n };
  }
  return undefined;
}

export function exactForm(v: number, kind: NumKind): 'decimal' | 'float32' | 'float64' {
  const w = new Writer(); writeNumber(w, v, kind, { mode: 'exact' });
  return ['decimal', 'float32', 'float64'][(w.bytes[0] >> 6) & 3] as 'decimal' | 'float32' | 'float64';
}

function writeNumber(w: Writer, v: number, kind: NumKind, mode: NumberMode) {
  if (mode.mode === 'domain') {
    const tuning = mode.profile.compression;
    if (!(mode.profile.confidence && kind === 'unit')) {
      w.observeNumber?.(v, kind);
      if (tuning?.numbers) return numberPlan(v, kind, tuning.numbers, tuning.tables?.[kind]).write(w);
    }
    return writeDomainNumber(w, v, kind, mode.profile, (dst, n, k) => writeNumber(dst, n, k, { mode: 'exact' }));
  }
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
  if (mode.mode === 'domain') {
    const tuning = mode.profile.compression;
    if (tuning?.numbers && !(mode.profile.confidence && kind === 'unit')) {
      return readCombinedNumber(r, kind, tuning.numbers, tuning.tables?.[kind]);
    }
    return readDomainNumber(r, kind, mode.profile, (src, k) => readNumber(src, k, { mode: 'exact' }));
  }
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

const epoch2026 = Date.UTC(2026, 0, 1);
const epoch2020 = Date.UTC(2020, 0, 1);
const uuid4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function writeText(w: Writer, s: string) {
  // JSON can contain isolated UTF-16 surrogates. UTF-8 conversion would replace them.
  let bytes: Uint8Array;
  if (s.isWellFormed()) bytes = new TextEncoder().encode(s);
  else {
    bytes = new Uint8Array(1 + 2 * s.length);
    bytes[0] = 255;
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < s.length; i++) view.setUint16(1 + i * 2, s.charCodeAt(i));
  }
  w.uvar(bytes.length); bytes.forEach(b => w.uint(b, 8));
}
function readText(r: Reader) {
  const length = r.uvar();
  const bytes = Uint8Array.from({ length }, () => r.uint(8));
  if (bytes[0] !== 255) return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
  if (length % 2 !== 1) throw new Error('invalid UTF-16 length');
  const view = new DataView(bytes.buffer);
  let s = '';
  for (let i = 1; i < length; i += 2) s += String.fromCharCode(view.getUint16(i));
  return s;
}

type Json = unknown;
function obj(value: Json): Record<string, Json> { return value as Record<string, Json>; }

function write(w: Writer, field: Field, value: Json, mode: NumberMode, ctx: Context | undefined, path: string) {
  const start = w.bitCount;
  const leaf = () => w.spans.push({ path, bits: w.bitCount - start });
  const profile = mode.mode === 'domain' ? mode.profile : undefined;
  const compression = profile?.compression;
  switch (field.t) {
    case 'num': writeNumber(w, value as number, field.kind, mode); return leaf();
    case 'bool': w.bit(value ? 1 : 0); return leaf();
    case 'enum': w.uint(field.values.indexOf(value as string), bitsFor(field.values.length)); return leaf();
    case 'time': {
      const ms = Date.parse(value as string);
      if (profile?.time) {
        const width = compression?.epoch ?? 40;
        const offset = ms - (compression?.epoch ? epoch2026 : epoch2020);
        const compact = offset >= 0 && offset < 2 ** width;
        w.bit(Number(compact));
        if (compact) { w.uint(offset, width); return leaf(); }
      }
      w.uint(ms + 2 ** 48, 49); return leaf();
    }
    case 'text': {
      if (ctx?.encodeText) {
        for (const bit of ctx.encodeText(value as string)) w.bit(Number(bit));
      } else if (path === 'reason' && ctx?.tail?.reasons) writeReason(w, value as Reason, ctx.tail.text ?? 'raw');
      else if (ctx?.tail?.text) writeStaticText(w, ctx.tail.text, value as string, ctx.tail.terminalText);
      else writeText(w, value as string);
      return leaf();
    }
    case 'id': {
      if (ctx?.tail?.ids) { writeId(w, ctx.tail.ids, value as number); return leaf(); }
      const s = value as string;
      const index = ctx?.ids?.indexOf(s) ?? -1;
      const alias = index < 256 ? index : -1;
      if (ctx?.ids) w.bit(alias >= 0 ? 1 : 0);
      if (alias >= 0) { w.uint(alias, 8); return leaf(); }
      if (compression?.uuid4) {
        const compact = uuid4.test(s);
        w.bit(Number(compact));
        if (compact) {
          const hex = s.replaceAll('-', '');
          for (let i = 0; i < 32; i++) {
            if (i === 12) continue;
            const width = i === 16 ? 2 : 4;
            w.uint(parseInt(hex[i], 16) % 2 ** width, width);
          }
          return leaf();
        }
      }
      const isUuid = uuid.test(s);
      w.bit(isUuid ? 1 : 0);
      if (isUuid) for (const hex of s.replaceAll('-', '').match(/.{8}/g)!) w.uint(parseInt(hex, 16), 32);
      else writeText(w, s);
      return leaf();
    }
    case 'arr': {
      if (profile?.corners && field.item.t === 'obj' && 'latitude' in field.item.fields) {
        writeCorners(w, value as {latitude: number; longitude: number}[], profile, (dst, n, k) => writeNumber(dst, n, k, mode));
        return leaf();
      }
      const items = value as Json[];
      writeLength(w, items.length, compression?.gamma); w.spans.push({ path: path + '.length', bits: w.bitCount - start });
      if (ctx?.tail?.queue && path === 'queue') {
        const payloadStart = w.bitCount;
        writeQueue(w, items as number[], ctx.tail.queue);
        w.spans.push({path: path + '.entries', bits: w.bitCount - payloadStart});
        return;
      }
      items.forEach((item, i) => write(w, field.item, item, mode, ctx, `${path}[${i}]`));
      return;
    }
    case 'union': {
      const tags = Object.keys(field.cases);
      const tag = obj(value)[field.tag] as string;
      const codes = field === records.observation.fields.measurement ? compression?.tags : undefined;
      if (codes) writeSymbol(w, tags.indexOf(tag), codes);
      else w.uint(tags.indexOf(tag), bitsFor(tags.length));
      w.spans.push({ path: `${path}.${field.tag}`, bits: w.bitCount - start });
      writeFields(w, field.cases[tag], value, mode, ctx, path, field.tag);
      return;
    }
    case 'obj': writeFields(w, field, value, mode, ctx, path); return;
  }
}
function orderedFields(field: Field & {t: 'obj'}, ctx: Context | undefined) {
  const entries = Object.entries(field.fields);
  if (ctx?.tail?.terminalText) entries.sort(([, a], [, b]) => Number(a.t === 'text') - Number(b.t === 'text'));
  return entries;
}

function writeFields(w: Writer, field: Field & { t: 'obj' }, value: Json, mode: NumberMode, ctx: Context | undefined, path: string, skip?: string) {
  const o = obj(value);
  const optional = field.optional ?? [];
  if (optional.length) {
    const start = w.bitCount;
    const codes = mode.mode === 'domain' && field === records.observation ? mode.profile.compression?.presence : undefined;
    if (codes) writeSymbol(w, optional.reduce((mask, name) => 2 * mask + Number(name in o), 0), codes);
    else optional.forEach(name => w.bit(name in o ? 1 : 0));
    w.spans.push({ path: `${path}.(presence)`, bits: w.bitCount - start });
  }
  const groupStart = w.bitCount;
  const handled = mode.mode === 'domain' ? writeGroup(w, field, o, mode.profile, (dst, n, k) => writeNumber(dst, n, k, mode)) : undefined;
  if (mode.mode === 'domain' && mode.profile.compression && w.bitCount > groupStart) {
    w.spans.push({path: path + '.(bounded group)', bits: w.bitCount - groupStart});
  }
  let previousId: number | undefined;
  for (const [name, sub] of orderedFields(field, ctx)) {
    if (handled?.includes(name) || name === skip || (optional.includes(name) && !(name in o))) continue;
    if (name === 'threadId' && ctx?.tail?.threadIds) {
      const start = w.bitCount;
      const thread = obj(o[name]);
      const maker = checkId(thread.makerId);
      if (ctx.tail.threadIds === 'pair') writeId(w, 'varint', maker);
      else if (maker !== checkId(ctx.makerId)) throw new Error('thread maker differs from Fieldlink sender');
      writeId(w, 'varint', checkId(thread.counter));
      w.spans.push({path: name, bits: w.bitCount - start});
      continue;
    }
    if (ctx?.tail?.localIds && sub.t === 'id') {
      const id = o[name] as number;
      if (previousId !== undefined) {
        const start = w.bitCount;
        writeRelativeId(w, previousId, id);
        w.spans.push({path: name, bits: w.bitCount - start});
        previousId = id;
        continue;
      }
      previousId = id;
    }
    write(w, sub, o[name], mode, ctx, path ? `${path}.${name}` : name);
  }
}

function read(r: Reader, field: Field, mode: NumberMode, ctx: Context | undefined, name?: string): Json {
  const profile = mode.mode === 'domain' ? mode.profile : undefined;
  const compression = profile?.compression;
  switch (field.t) {
    case 'num': return readNumber(r, field.kind, mode);
    case 'bool': return r.bit() === 1;
    case 'enum': return field.values[r.uint(bitsFor(field.values.length))];
    case 'time': return new Date(profile?.time && r.bit()
      ? (compression?.epoch ? epoch2026 : epoch2020) + r.uint(compression?.epoch ?? 40)
      : r.uint(49) - 2 ** 48).toISOString();
    case 'text':
      if (ctx?.decodeText) {
        let bits = '';
        while (r.pos < r.bytes.length * 8) bits += r.bit();
        return ctx.decodeText(bits);
      }
      if (name === 'reason' && ctx?.tail?.reasons) return readReason(r, ctx.tail.text ?? 'raw');
      return ctx?.tail?.text ? readStaticText(r,ctx.tail.text,ctx.tail.terminalText) : readText(r);
    case 'id': {
      if (ctx?.tail?.ids) return readId(r, ctx.tail.ids);
      if (ctx?.ids && r.bit()) {
        const id = ctx.ids[r.uint(8)];
        if (id === undefined) throw new Error('unknown ID alias');
        return id;
      }
      let hex: string;
      if (compression?.uuid4 && r.bit()) {
        hex = Array.from({ length: 32 }, (_, i) => i === 12 ? '4' : (i === 16 ? 8 + r.uint(2) : r.uint(4)).toString(16)).join('');
      } else if (r.bit()) {
        hex = Array.from({ length: 4 }, () => r.uint(32).toString(16).padStart(8, '0')).join('');
      } else return readText(r);
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    case 'arr': if (profile?.corners && field.item.t === 'obj' && 'latitude' in field.item.fields) {
        return readCorners(r, profile, k => readNumber(r, k, mode));
      }
      {
        const count = readLength(r, compression?.gamma);
        return ctx?.tail?.queue && name === 'queue' ? readQueue(r, count, ctx.tail.queue)
          : Array.from({ length: count }, () => read(r, field.item, mode, ctx));
      }
    case 'union': {
      const tags = Object.keys(field.cases);
      const codes = field === records.observation.fields.measurement ? compression?.tags : undefined;
      const tag = tags[codes ? readSymbol(r, codes) : r.uint(bitsFor(tags.length))];
      return { [field.tag]: tag, ...readFields(r, field.cases[tag], mode, ctx) };
    }
    case 'obj': return readFields(r, field, mode, ctx);
  }
}
function readFields(r: Reader, field: Field & { t: 'obj' }, mode: NumberMode, ctx: Context | undefined) {
  const optional = field.optional ?? [];
  const codes = mode.mode === 'domain' && field === records.observation ? mode.profile.compression?.presence : undefined;
  const mask = codes ? readSymbol(r, codes) : 0;
  const present = new Set(codes
    ? optional.filter((_, i, flags) => mask & (1 << (flags.length - i - 1)))
    : optional.filter(() => r.bit() === 1));
  const out: Record<string, Json> = mode.mode === 'domain'
    ? readGroup(r, field, mode.profile, k => readNumber(r, k, mode)) : {};
  let previousId: number | undefined;
  for (const [name, sub] of orderedFields(field, ctx)) {
    if (name in out || (optional.includes(name) && !present.has(name))) continue;
    if (name === 'threadId' && ctx?.tail?.threadIds) {
      const makerId = ctx.tail.threadIds === 'pair' ? readId(r, 'varint') : checkId(ctx.makerId);
      out[name] = {makerId, counter: readId(r, 'varint')};
      continue;
    }
    out[name] = ctx?.tail?.localIds && sub.t === 'id' && previousId !== undefined
      ? readRelativeId(r, previousId) : read(r, sub, mode, ctx, name);
    if (ctx?.tail?.localIds && sub.t === 'id') previousId = out[name] as number;
  }
  return out;
}

// Allocate unused header pairs to experimental layouts. Each byte identifies a complete decoder.
const domainHeaders = new Map<string, number>();
const domainModes = new Map<number, { type: RecordType; profile: Profile }>();
const free = Array.from({ length: 128 }, (_, i) => i * 2).filter(h => (h >> 4) >= recordTypes.length);
for (const type of recordTypes) for (const profile of profiles) {
  if (profileFor(type, profile) !== profile) continue;
  const h = free.shift();
  if (h === undefined) throw new Error('experiment header space exhausted');
  domainHeaders.set(type + profile.name, h);
  domainModes.set(h, { type, profile });
}
// Use unassigned single-byte tags for distinct record layouts. No new profile
// spends a byte on a selector or relies on side information to choose its decoder.
type TailSpec = {type:RecordType; mode:NumberMode; layout:TailLayout; header:number};
const tailByHeader = new Map<number,TailSpec>();
const tailByMethod = new Map<string,TailSpec>();
const uniqueLayouts = new Map<string,TailSpec>();
const unused = Array.from({length:256}, (_,h) => h).filter(h =>
  !domainModes.has(h & 254) && ((h >> 4) >= recordTypes.length || ((h >> 1) & 7) > 5));
for (const method of tailMethods) for (const type of recordTypes) {
  const layout = applicable(type, method);
  if (!layout) continue;
  const profile = profileFor(type,method.base);
  const key = JSON.stringify([type,profile?.name,layout]);
  let spec = uniqueLayouts.get(key);
  if (!spec) {
    const header = unused.shift();
    if (header === undefined) throw new Error('tail header space exhausted');
    spec = {type,mode:profile ? {mode:'domain',profile} : {mode:'exact'},layout,header};
    uniqueLayouts.set(key,spec);
    tailByHeader.set(header,spec);
  }
  tailByMethod.set(type + method.name,spec);
}

export const spareTailHeaders = Object.freeze([...unused]);

export function encodeTail(type:RecordType, record:Json, method:TailMethod): Encoded {
  const spec = tailByMethod.get(type + method.name);
  if (!spec) return encode(type,record,{mode:'domain',profile:method.base});
  const w = new Writer();
  w.uint(spec.header,8);
  w.spans.push({path:'(header)',bits:8});
  write(w,records[type],record,spec.mode,{tail:spec.layout},'');
  return {bytes:w.done(), bits:w.bitCount, spans:w.spans};
}

function header(type: RecordType, mode: NumberMode, ctx: Context | undefined) {
  if (mode.mode === 'domain') return domainHeaders.get(type + mode.profile.name)! + (ctx ? 1 : 0);
  const modeCode = mode.mode === 'fixed64' ? 0 : mode.mode === 'exact' ? 1 : 2 + mode.tier;
  return recordTypes.indexOf(type) * 16 + modeCode * 2 + (ctx ? 1 : 0);
}

type Encoded = { bytes: Uint8Array; bits: number; spans: Span[] };
export function encode(type: RecordType, record: Json, mode: NumberMode, ctx?: Context): Encoded {
  if (mode.mode === 'domain' && mode.profile.select) {
    // Every candidate carries its own header. Prefer an exact payload on a size tie.
    let best = encode(type, record, { mode: 'exact' }, ctx);
    const candidates = profiles.filter(p => !p.select && profileFor(type, p) === p);
    const exact = candidates.filter(p => !p.precision && !p.confidence && p.corners !== 'field');
    const ordered = mode.profile.select === 'exact' ? exact : [...exact, ...candidates.filter(p => !exact.includes(p))];
    for (const profile of ordered) {
      const out = encode(type, record, { mode: 'domain', profile }, ctx);
      if (out.bytes.length < best.bytes.length) best = out;
    }
    return best;
  }
  if (mode.mode === 'domain') {
    const profile = profileFor(type, mode.profile);
    mode = profile ? { mode: 'domain', profile } : { mode: 'exact' };
  }
  return encodeLayout(type, record, mode, header(type, mode, ctx), ctx);
}

export function encodeLayout(type: RecordType, record: Json, mode: NumberMode, h: number,
  ctx?: Context, observeNumber?: (value: number, kind: NumKind) => void): Encoded {
  const w = new Writer(observeNumber);
  w.uint(h, 8); w.spans.push({ path: '(header)', bits: 8 });
  write(w, records[type], record, mode, ctx, '');
  return { bytes: w.done(), bits: w.bitCount, spans: w.spans };
}

export function decodeLayout(r: Reader, type: RecordType, mode: NumberMode, ctx?: Context) {
  const record = read(r, records[type], mode, ctx);
  if (r.bytes.length !== Math.ceil(r.pos / 8)) throw new Error('trailing or missing bytes');
  return { type, record };
}

export function decode(bytes: Uint8Array, ctxIds?: string[]): { type: RecordType; record: Json } {
  const r = new Reader(bytes);
  const h = r.uint(8);
  const tail = tailByHeader.get(h);
  const domain = domainModes.get(h & 254);
  const type = tail?.type ?? domain?.type ?? recordTypes[h >> 4];
  const modeCode = (h >> 1) & 7;
  if (!type || (!tail && !domain && modeCode > 5)) throw new Error('unknown Atlas layout');
  const mode: NumberMode = tail ? tail.mode : domain ? { mode: 'domain', profile: domain.profile } : modeCode === 0 ? { mode: 'fixed64' } : modeCode === 1 ? { mode: 'exact' }
    : { mode: 'lossy', tier: (modeCode - 2) as 0 | 1 | 2 | 3 };
  const ctx = tail ? {tail:tail.layout} : h & 1 ? { ids: ctxIds ?? [] } : undefined;
  return decodeLayout(r, type, mode, ctx);
}
