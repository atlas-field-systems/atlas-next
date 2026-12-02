// PROTOTYPE, throwaway (issue #110). Run with `npm run eval` from this folder.
// Encodes every example with every method, checks each decode, writes results.json and report.html.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { validate } from '../../protocol/index.ts';
import { decode, encode, exactForm, lossyStep, tierNames, type Context, type NumberMode, type Span } from './atlas-codec.ts';
import { binaryCodecs, jsonCodecs, protobufCodec, type Codec } from './comparators.ts';
import { handWritten, type Example } from './corpus.ts';
import { records, recordTypes, type Field, type NumKind, type RecordType } from './schema.ts';
import { profiles } from './domain.ts';
import { writeImprovements } from './improvements.ts';
import { decodeCombined, encodeCombined, fitted } from './combined-codec.ts';
import { combinedProfile, methods as combinedMethods, type Version } from './layouts.ts';
import { corpus, evalSeed, perType, trainingSeed, unseenSeeds } from './measurement.ts';
import { focus, sol } from './comparison.ts';
import { ablations } from './ablations.ts';
import { serializedLayouts, train } from './train.ts';
import { checkEdges } from './edge-cases.ts';
import { verifyProfile } from './verify.ts';
import { writeReport } from './report.ts';

const edgeChecks = checkEdges();
const work = new URL('./.work/', import.meta.url).pathname;
rmSync(work, { recursive: true, force: true }); mkdirSync(work, { recursive: true });

// Corpus: hand-written plus generated; a separately seeded training set builds the dictionaries.
const generated = corpus(evalSeed);
const evalSet: Example[] = [...handWritten, ...generated];
const trainSet = corpus(trainingSeed);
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

type Method = { name: string; family: 'json' | 'compressed' | 'dictionary' | 'binary' | 'atlas' | 'lossy' } & (
  {codec: (ctx: boolean) => Codec} | {mode: NumberMode; lossy?: 0 | 1 | 2 | 3} | {wire: 'sol' | Version}
);
const family = (name: string): Method['family'] => (name.startsWith('JSON') ? 'json' : name.includes('dictionary') ? 'dictionary' : 'compressed');
const jsonStandalone = jsonCodecs(dictionaries.standalone), jsonContext = jsonCodecs(dictionaries.context);
const proto = { standalone: protobufCodec(false), context: protobufCodec(true) };
const methods: Method[] = [
  ...Object.keys(jsonStandalone).map(name => ({ name, family: family(name), codec: (c: boolean) => (c ? jsonContext : jsonStandalone)[name] })),
  ...Object.keys(binaryCodecs).map(name => ({ name, family: 'binary' as const, codec: () => binaryCodecs[name] })),
  { name: 'Protocol Buffers', family: 'binary', codec: c => (c ? proto.context : proto.standalone) },
  { name: 'Atlas fixed (binary64)', family: 'atlas', mode: { mode: 'fixed64' } },
  { name: 'Atlas exact', family: 'atlas', mode: { mode: 'exact' } },
  ...([0, 1, 2, 3] as const).map(tier => ({ name: `Atlas lossy ${tierNames[tier]}`, family: 'lossy' as const, mode: { mode: 'lossy' as const, tier }, lossy: tier })),
  ...profiles.map(profile => ({ name: profile.name, family: (profile.precision || profile.confidence || profile.corners === 'field') ? 'lossy' as const : 'atlas' as const, mode: { mode: 'domain' as const, profile } })),
  { name: 'Atlas exact v2', family: 'atlas', wire: 'sol' },
  ...Object.entries(combinedMethods).map(([name, wire]) => ({
    name, family: wire.fidelity === 'bounded' ? 'lossy' as const : 'atlas' as const, wire,
  })),
];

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
    const mode = 'mode' in m ? m.mode : undefined;
    const wire = 'wire' in m ? m.wire : undefined;
    const context: Context | undefined = ctx ? { ids } : undefined;
    try {
      if (wire) {
        bytes = wire === 'sol' ? sol.encode(e.type, e.record, context) : encodeCombined(e.type, e.record, wire, context).bytes;
        const decoded = wire === 'sol' ? sol.decode(bytes, context?.ids) : decodeCombined(bytes, context?.ids);
        if (decoded.type !== e.type) throw new Error('wrong type decoded');
        back = decoded.record;
      } else if ('mode' in m) {
        const {mode} = m;
        const out = encode(e.type, e.record, mode, context);
        bytes = out.bytes;
        if (mode.mode === 'exact' && !ctx && e.source === 'hand') breakdowns[index] = out.spans;
        const decoded = decode(bytes, context?.ids);
        if (decoded.type !== e.type) throw new Error('wrong type decoded');
        back = decoded.record;
      } else if ('codec' in m) {
        const codec = m.codec(ctx);
        const input = ctx ? mapIds(field, e.record, id => ids.indexOf(id as string)) : e.record;
        bytes = codec.encode(e.type, input);
        const decoded = codec.decode(e.type, bytes);
        back = ctx ? mapIds(field, decoded, alias => ids[alias as number]) : decoded;
      } else throw new Error('missing codec');
    } catch (error) {
      rows.push({ example: index, method: m.name, context: ctx, bytes: NaN, ok: false, problem: String(error) });
      continue;
    }
    const problems = validate(e.type, back);
    let ok = problems.length === 0;
    const profile = wire && wire !== 'sol' ? combinedProfile(e.type, wire, fitted)
      : mode?.mode === 'domain' ? mode.profile : undefined;
    if (profile) {
      try { verifyProfile(e.type, e.record, back, profile); }
      catch (error) { ok = false; problems.push(String(error)); }
    } else if ('lossy' in m && m.lossy !== undefined) ok &&= lossyDelta(field, e.record, back, worstByTier[m.lossy], 0);
    else ok &&= same(e.record, back);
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

const failures = rows.filter(r => !r.ok);
const lossySteps = Object.fromEntries((['lat', 'lon', 'metres', 'error', 'hError', 'angle360', 'angle90', 'angleError', 'fov', 'percent', 'unit'] as NumKind[])
  .map(k => [k, [0, 1, 2, 3].map(t => lossyStep(k, t))]));
console.log(`${evalSet.length} examples x ${methods.length} methods x 2 context modes = ${rows.length} round trips, ${failures.length} failed`);
for (const failure of failures.slice(0, 10)) console.error(failure);
assert.equal(failures.length, 0, 'primary evaluation failed');

const fit = train();
assert.equal(serializedLayouts(fit.layouts), readFileSync(new URL('./fitted.json', import.meta.url), 'utf8'),
  'frozen tables differ from the training-only result. Run npm run train.');
const comparisons = {
  original: focus(generated),
  hand: focus(handWritten),
  unseen: unseenSeeds.map(seed => ({seed, ...focus(corpus(seed))})),
};
const probes = ablations(generated, fit.probes);
const results = {
  generatedAt: new Date().toISOString(), edgeChecks, comparisons, probes, perType, recordTypes, methods: methods.map(({ name, family }) => ({ name, family })),
  examples: evalSet.map(({ type, name, record, source }) => ({ type, name, record, source })),
  rows, worstByTier, lossySteps, tierNames, breakdowns, exactForms,
  protoBytes: proto.standalone.proto.length, dictionaryBytes: dictionaries.standalone.length,
};
writeFileSync(new URL('./results.json', import.meta.url), JSON.stringify(results));
const summary = writeImprovements(results);
writeReport(results, summary);
const extraRounds = comparisons.original.rounds + comparisons.hand.rounds + comparisons.unseen.reduce((sum, s) => sum + s.rounds, 0);
console.log(`${extraRounds} focused round trips, ${probes.rounds} ablation round trips, ${edgeChecks.astra + edgeChecks.sol + edgeChecks.combined + edgeChecks.fuzz} edge and fuzz round trips, and ${edgeChecks.compatibility} header rejection checks, 0 failed`);
export type Results = typeof results;
