// PROTOTYPE, throwaway (issue #110). Run with `npm run eval` from this folder.
// Encodes every example with every method, checks each decode, writes results.json and report.html.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { validate } from '../../protocol/index.ts';
import { decode, encode, exactForm, lossyStep, tierNames, type Context, type NumberMode, type Span } from './atlas-codec.ts';
import { binaryCodecs, jsonCodecs, protobufCodec, type Codec } from './comparators.ts';
import { generate, type Example } from './corpus.ts';
import { makeEvaluationCorpus } from './realistic-corpus.ts';
import { records, recordTypes, type Field, type NumKind, type RecordType } from './schema.ts';
import { profiles } from './domain.ts';
import { checkEdges } from './edge-cases.ts';
import { verifyProfile } from './verify.ts';
import { writeD312Reports } from './d312-report.ts';
import { runTailStudy } from './tail-study.ts';
import { runNextStudy } from './next-study.ts';
import { runD312Study } from './d312-study.ts';
import { proposedName } from './d312-codec.ts';
import { runTextbigMeasurements, selectInputs, writeTextbigReport } from './textbig-report.ts';

const selectedTextbig = selectInputs();

const edgeChecks = checkEdges();
const perType = 300;
const work = new URL('./.work/', import.meta.url).pathname;
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });

// Corpus: hand-written plus generated; a separately seeded training set builds the dictionaries.
const evalSet: Example[] = makeEvaluationCorpus();
const trainSet: Example[] = recordTypes.flatMap((t, i) => generate(t, perType, 9000 + i));
const invalid = [...evalSet, ...trainSet].flatMap(e => validate(e.type, e.record).map(p => `${e.type} ${e.name}: ${p}`));
if (invalid.length) throw new Error(`corpus has invalid records:\n${invalid.slice(0, 20).join('\n')}`);

// Shared context, best case: every ID in a record is already known to both ends.
type Obj = Record<string, unknown>;
function idsIn(field: Field, v: unknown, out: string[] = []): string[] {
  switch (field.t) {
    case 'id': if (!out.includes(v as string)) out.push(v as string); break;
    case 'arr': (v as unknown[]).forEach(x => idsIn(field.item, x, out)); break;
    case 'union': idsIn(field.cases[(v as Obj)[field.tag] as string], v, out); break;
    case 'obj': for (const [k, sub] of Object.entries(field.fields)) if (k in (v as Obj)) idsIn(sub, (v as Obj)[k], out); break;
  }
  return out;
}
function mapIds(field: Field, v: unknown, f: (id: unknown) => unknown): unknown {
  switch (field.t) {
    case 'id': return f(v);
    case 'arr': return (v as unknown[]).map(x => mapIds(field.item, x, f));
    case 'union': return mapIds(field.cases[(v as Obj)[field.tag] as string], v, f);
    case 'obj': return Object.fromEntries(Object.entries(v as Obj).map(([k, x]) => [k, k in field.fields ? mapIds(field.fields[k], x, f) : x]));
    default: return v;
  }
}

// Dictionaries trained on the training set only (2 KiB), standalone and aliased forms.
function trainDictionary(name: string, alias: boolean) {
  const dir = `${work}${name}/`; mkdirSync(dir);
  trainSet.forEach((e, i) => {
    const r = alias ? mapIds(records[e.type], e.record, id => idsIn(records[e.type], e.record).indexOf(id as string)) : e.record;
    writeFileSync(`${dir}${i}.json`, JSON.stringify(r));
  });
  execFileSync('zstd', ['--train', '-q', '-r', dir, '--maxdict=2048', '-o', `${work}${name}.dict`]);
  return readFileSync(`${work}${name}.dict`);
}
const dictionaries = { standalone: trainDictionary('standalone', false), context: trainDictionary('context', true) };

type Method = { name: string; family: 'json' | 'compressed' | 'dictionary' | 'binary' | 'atlas' | 'lossy'; codec: (ctx: boolean) => Codec; lossy?: 0 | 1 | 2 | 3 };
const family = (name: string): Method['family'] => (name.startsWith('JSON') ? 'json' : name.includes('dictionary') ? 'dictionary' : 'compressed');
const jsonStandalone = jsonCodecs(dictionaries.standalone), jsonContext = jsonCodecs(dictionaries.context);
const proto = { standalone: protobufCodec(false), context: protobufCodec(true) };
const atlas = (mode: NumberMode): Method['codec'] => () => ({ encode: () => new Uint8Array(), decode: () => undefined, mode } as unknown as Codec);
const methods: Method[] = [
  ...Object.keys(jsonStandalone).map(name => ({ name, family: family(name), codec: (c: boolean) => (c ? jsonContext : jsonStandalone)[name] })),
  ...Object.keys(binaryCodecs).map(name => ({ name, family: 'binary' as const, codec: () => binaryCodecs[name] })),
  { name: 'Protocol Buffers', family: 'binary', codec: c => (c ? proto.context : proto.standalone) },
  { name: 'Atlas fixed (binary64)', family: 'atlas', codec: atlas({ mode: 'fixed64' }) },
  { name: 'Atlas exact', family: 'atlas', codec: atlas({ mode: 'exact' }) },
  ...([0, 1, 2, 3] as const).map(tier => ({ name: `Atlas lossy ${tierNames[tier]}`, family: 'lossy' as const, codec: atlas({ mode: 'lossy', tier }), lossy: tier })),
  ...profiles.map(profile => ({ name: profile.name, family: (profile.precision || profile.confidence || profile.corners === 'field') ? 'lossy' as const : 'atlas' as const, codec: atlas({ mode: 'domain', profile }) })),
];
const atlasMode = (m: Method): NumberMode | undefined => (m.codec(false) as unknown as { mode?: NumberMode }).mode;

// Exact comparison ignores key order; lossy comparison collects the worst change per number kind.
function same(a: unknown, b: unknown): boolean {
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) return Object.is(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every(k => k in b && same((a as Obj)[k], (b as Obj)[k]));
}
type Worst = Partial<Record<NumKind, number>>;
function lossyDelta(field: Field, a: unknown, b: unknown, worst: Worst, lat = 0): boolean {
  switch (field.t) {
    case 'num': {
      const x = a as number, y = b as number;
      if (['error', 'hError', 'angleError'].includes(field.kind) && y < x) return false;   // a bound must never shrink
      const d = field.kind === 'lat' ? Math.abs(y - x) * 111_320 : field.kind === 'lon' ? Math.abs(y - x) * 111_320 * Math.cos(lat * Math.PI / 180) : Math.abs(y - x);
      worst[field.kind] = Math.max(worst[field.kind] ?? 0, d);
      return true;
    }
    case 'arr': return (a as unknown[]).length === (b as unknown[]).length && (a as unknown[]).every((x, i) => lossyDelta(field.item, x, (b as unknown[])[i], worst, lat));
    case 'union': {
      const tag = (a as Obj)[field.tag];
      return tag === (b as Obj)[field.tag] && lossyDelta(field.cases[tag as string], a, b, worst, lat);
    }
    case 'obj': {
      const ao = a as Obj, bo = b as Obj;
      const here = typeof ao.latitude === 'number' ? ao.latitude : lat;
      return Object.keys(ao).length === Object.keys(bo).length
        && Object.entries(field.fields).every(([k, sub]) => (k in ao) === (k in bo) && (!(k in ao) || lossyDelta(sub, ao[k], bo[k], worst, here)));
    }
    default: return same(a, b);
  }
}

export type Row = { example: number; method: string; context: boolean; bytes: number; ok: boolean; problem?: string };
const rows: Row[] = [];
const worstByTier: Worst[] = [{}, {}, {}, {}];
const breakdowns: Record<number, Span[]> = {};
const exactForms = { decimal: 0, float32: 0, float64: 0 } as Record<string, number>;

evalSet.forEach((e, index) => {
  const field = records[e.type];
  const ids = idsIn(field, e.record);
  for (const m of methods) for (const ctx of [false, true]) {
    let bytes: Uint8Array, back: unknown;
    const mode = atlasMode(m);
    try {
      if (mode) {
        const context: Context | undefined = ctx ? { ids } : undefined;
        const out = encode(e.type, e.record, mode, context);
        bytes = out.bytes;
        if (mode.mode === 'exact' && !ctx && e.source === 'hand') breakdowns[index] = out.spans;
        const decoded = decode(bytes, ids);
        if (decoded.type !== e.type) throw new Error('wrong type decoded');
        back = decoded.record;
      } else {
        const codec = m.codec(ctx);
        const input = ctx ? mapIds(field, e.record, id => ids.indexOf(id as string)) : e.record;
        bytes = codec.encode(e.type, input);
        const decoded = codec.decode(e.type, bytes);
        back = ctx ? mapIds(field, decoded, alias => ids[alias as number]) : decoded;
      }
    } catch (error) {
      rows.push({ example: index, method: m.name, context: ctx, bytes: NaN, ok: false, problem: String(error) });
      continue;
    }
    const problems = validate(e.type, back);
    let ok = problems.length === 0;
    if (mode?.mode === 'domain') {
      try { verifyProfile(e.type, e.record, back, mode.profile); }
      catch (error) { ok = false; problems.push(String(error)); }
    } else if (m.lossy === undefined) ok &&= same(e.record, back);
    else ok &&= lossyDelta(field, e.record, back, worstByTier[m.lossy], 0);
    rows.push({ example: index, method: m.name, context: ctx, bytes: bytes.length, ok,
      problem: ok ? undefined : problems.join('; ') || 'decoded record differs from input' });
  }
});

// Count exact number forms directly.
function countForms(f: Field, v: unknown) {
  switch (f.t) {
    case 'num': {
      exactForms[exactForm(v as number, f.kind)]++;
      break;
    }
    case 'arr': (v as unknown[]).forEach(x => countForms(f.item, x)); break;
    case 'union': countForms(f.cases[(v as Obj)[f.tag] as string], v); break;
    case 'obj': for (const [k, sub] of Object.entries(f.fields)) if (k in (v as Obj)) countForms(sub, (v as Obj)[k]); break;
  }
}
evalSet.filter(e => e.source === 'generated').forEach(e => countForms(records[e.type], e.record));

const tail = runTailStudy(evalSet);
const next = runNextStudy(evalSet);
const d312 = runD312Study(evalSet);
const textbig = runTextbigMeasurements(selectedTextbig);
const failures = [...rows, ...tail.rows, ...next.rows, ...d312.rows].filter(r => !r.ok);
const lossySteps = Object.fromEntries((['lat', 'lon', 'metres', 'error', 'hError', 'angle360', 'angle90', 'angleError', 'fov', 'percent', 'unit'] as NumKind[])
  .map(k => [k, [0, 1, 2, 3].map(t => lossyStep(k, t))]));
const results = {
  tail, next, d312, textbig, generatedAt: new Date().toISOString(), edgeChecks, perType, recordTypes, methods: methods.map(({ name, family }) => ({ name, family })),
  examples: evalSet.map(({ type, name, record, source }) => ({ type, name, record, source })),
  rows, worstByTier, lossySteps, tierNames, breakdowns, exactForms,
  protoBytes: proto.standalone.proto.length, dictionaryBytes: dictionaries.standalone.length,
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results));
writeD312Reports(results, failures.length);
const oldEdges = edgeChecks + tail.edgeChecks + next.edgeChecks + d312.edgeChecks;
const oldRows = rows.length + tail.rows.length + next.rows.length + d312.rows.length;
const oldCounter = proposedName({fidelity: 'bounded', threadIds: 'counter'});
const oversized = d312.rows.filter(row => row.method === oldCounter && row.bytes > 51).length;
writeTextbigReport(textbig, {edges: oldEdges, records: oldRows, failures: failures.length, oversized});
const textbigRows = textbig.measurements.reduce((sum, row) => sum + row.measurement.roundTrips, 0);
const textbigEdges = textbig.measurements.reduce((sum, row) => sum + row.measurement.edgeChecks, 0);
const textbigFailures = textbig.measurements.reduce((sum, row) => sum + row.measurement.failures.length, 0);
console.log(`${oldRows} previous + ${textbigRows} static/D315 round trips, ${oldEdges + textbigEdges} edge checks, ${failures.length + textbigFailures} failed`);
for (const {label, measurement} of textbig.measurements) if (measurement.failures.length) {
  console.log(`  failed: ${label}: ${measurement.failures.length} e.g. ${measurement.failures[0]}`);
}
const byMethod = new Map<string, number>();
failures.forEach(f => byMethod.set(`${f.method}${f.context ? ' (context)' : ''}`, (byMethod.get(`${f.method}${f.context ? ' (context)' : ''}`) ?? 0) + 1));
for (const [k, v] of byMethod) console.log(`  failed: ${k}: ${v}  e.g. ${failures.find(f => `${f.method}${f.context ? ' (context)' : ''}` === k)?.problem}`);
if (failures.length || textbigFailures) process.exitCode = 1;
export type Results = typeof results;
