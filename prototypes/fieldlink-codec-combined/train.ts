// Fit codebooks and choose features using the separate training seeds only.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeLayout, type Context } from './atlas-codec.ts';
import { astraProfile, type Fidelity, type Layouts } from './layouts.ts';
import { contexts, corpus, trainingSeed } from './measurement.ts';
import { decimal, floatExponent, native, nonNegative, numberPlan, type Grid, type KindTable, type NumberOptions, type Tables } from './numbers.ts';
import { records, recordTypes, type NumKind, type RecordType } from './schema.ts';
import type { Code, Compression } from './compression.ts';
import type { Example } from './corpus.ts';

type Weighted = {value: number; count: number}[];
function histogram(values: number[]): Weighted {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts, ([value, count]) => ({ value, count }));
}

function fitNumbers(values: number[], kind: NumKind, useNative: boolean): KindTable {
  const samples = histogram(values);
  const options: NumberOptions = {
    implicit: true, native: useNative, scales: true, fixed: true, literals: true,
    exponents: true, suffixes: true, rice: true,
  };
  const score = (table: KindTable): number =>
    samples.reduce((sum, {value, count}) => sum + numberPlan(value, kind, options, table).bits * count, 0);
  const decimals = samples.flatMap(({value}) => {
    const form = decimal(value);
    return form ? [form] : [];
  });
  const scales = [...new Set(decimals.map(d => d.scale))].sort((a, b) => a - b);
  const floors = [...new Set(samples.flatMap(({value}) => {
    const exponent = floatExponent(value);
    return exponent === undefined ? [] : Array.from({length: 8}, (_, i) => exponent - i);
  }))].sort((a, b) => a - b);
  const signed = !nonNegative.has(kind);
  const grids: Grid[] = useNative ? [native[kind]] : [];
  for (const scale of scales) {
    const widths = new Set<number>();
    for (const d of decimals) {
      if (d.scale > scale) continue;
      const n = d.n * 10 ** (scale - d.scale);
      if (!Number.isSafeInteger(n)) continue;
      const width = Math.max(1, Math.ceil(Math.log2(Math.max(n + 1, -n))) + Number(signed));
      if (width <= (signed ? 53 : 52)) widths.add(width);
    }
    for (const width of widths) grids.push([scale, signed ? -(2 ** (width - 1)) : 0, width]);
  }

  let table: KindTable = {};
  function choose<K extends keyof KindTable>(key: K, candidates: KindTable[K][]) {
    let bestScore = Infinity;
    for (const candidate of [undefined, ...candidates]) {
      const trial = { ...table, [key]: candidate };
      const trialScore = score(trial);
      if (trialScore < bestScore) {
        bestScore = trialScore;
        table = trial;
      }
    }
  }
  for (let pass = 0; pass < 2; pass++) {
    choose('scale', scales);
    choose('exponent', floors);
    choose('centre', Array.from({length: 54}, (_, i) => i));
    const solo = grids.map(grid => ({grid, score: score({...table, grids: [grid]})}))
      .sort((a, b) => a.score - b.score).slice(0, 8).map(x => x.grid);
    if (useNative && !solo.includes(native[kind])) solo.push(native[kind]);
    choose('grids', [
      ...solo.map(grid => [grid]), ...solo.flatMap((a, i) => solo.slice(i + 1).map(b => [a, b])),
    ]);
    if (['error', 'hError', 'angleError'].includes(kind)) {
      const ordinary = { ...table, literals: undefined };
      const ranked = samples.filter(x => x.count > 1).map(({value, count}) =>
        ({value, saved: count * numberPlan(value, kind, options, ordinary).bits}))
        .sort((a, b) => b.saved - a.saved || a.value - b.value).slice(0, 7);
      choose('literals', ranked.map((_, i) => ranked.slice(0, i + 1).map(x => x.value)));
    }
  }
  return table;
}

function prefixCodes(counts: number[]): Code[] {
  type Node = { weight: number; first: number; children?: [Node, Node] };
  const queue: Node[] = counts.map((count, symbol) => ({weight: count + 1, first: symbol}));
  while (queue.length > 1) {
    queue.sort((a, b) => a.weight - b.weight || a.first - b.first);
    const [a, b] = queue.splice(0, 2);
    queue.push({weight: a.weight + b.weight, first: Math.min(a.first, b.first), children: [a, b]});
  }
  const codes: Code[] = [];
  function walk(node: Node, code: number, width: number) {
    if (!node.children) codes.push({symbol: node.first, code, width});
    else {
      walk(node.children[0], code * 2, width + 1);
      walk(node.children[1], code * 2 + 1, width + 1);
    }
  }
  walk(queue[0], 0, 0);
  return codes.sort((a, b) => a.symbol - b.symbol);
}

type NumericFeature = Exclude<keyof NumberOptions, 'native'>;
const numericFeatures = ['implicit', 'scales', 'fixed', 'literals', 'exponents', 'suffixes', 'rice'] satisfies NumericFeature[];
export const ideas = [...numericFeatures, 'epoch', 'uuid4', 'gamma', 'presence', 'tags', 'corners'] as const;
export type Idea = typeof ideas[number];
export type Trial = {
  idea: Idea; choice: string; kept: boolean;
  astraSaved: [number, number]; trainingSaved: [number, number];
};
export type Probe = Trial & { alternate: Compression };
type Mutation = { choice: string; apply: (c: Compression) => Compression };
type Row = { record: unknown; contexts: readonly [undefined, Context] };

function trialLayout(type: RecordType, fidelity: Fidelity, examples: Example[]) {
  const profile = astraProfile(type, fidelity);
  const rows: Row[] = examples.map(e => ({ record: e.record, contexts: contexts(e) }));
  const valuesByKind = new Map<NumKind, number[]>();
  for (const {record} of rows) {
    encodeLayout(type, record, {mode: 'domain', profile}, 0, undefined, (value, kind) => {
      const values = valuesByKind.get(kind) ?? [];
      values.push(value);
      valuesByKind.set(kind, values);
    });
  }
  const tables: Tables = {};
  for (const [kind, values] of valuesByKind) tables[kind] = fitNumbers(values, kind, !!profile.units);
  const variants = new Map<Idea, Mutation[]>();
  if (valuesByKind.size) for (const idea of numericFeatures) {
    const apply = (c: Compression) => ({ ...c, numbers: { native: profile.units, ...c.numbers, [idea]: true }, tables });
    variants.set(idea, [{choice: idea, apply}]);
  }
  if (['observation', 'task', 'taskQueue', 'taskStateReport', 'cancel'].includes(type)) {
    variants.set('uuid4', [{choice: 'UUIDv4', apply: c => ({...c, uuid4: true})}]);
  }
  if (['observation', 'taskQueue', 'registration', 'assetDescription'].includes(type)) {
    variants.set('gamma', [{choice: 'gamma lengths', apply: c => ({...c, gamma: true})}]);
  }
  if (type === 'observation') {
    const keys = records.observation.optional;
    const measurement = records.observation.fields.measurement;
    if (measurement.t !== 'union') throw new Error('missing Observation shape union');
    const tags = Object.keys(measurement.cases);
    const masks = Array.from({length: 2 ** keys.length}, () => 0);
    const shapes = tags.map(() => 0);
    for (const {record} of rows) {
      if (typeof record !== 'object' || record === null || !('measurement' in record)) throw new Error('invalid training Observation');
      const mask = keys.reduce((acc, key) => acc * 2 + Number(key in record), 0);
      masks[mask]++;
      const m = record.measurement;
      if (typeof m !== 'object' || m === null || !('type' in m) || typeof m.type !== 'string') throw new Error('invalid training shape');
      shapes[tags.indexOf(m.type)]++;
    }
    const presence = prefixCodes(masks), tagsTable = prefixCodes(shapes);
    variants.set('presence', [{choice: 'Huffman masks', apply: c => ({...c, presence})}]);
    variants.set('tags', [{choice: 'Huffman shapes', apply: c => ({...c, tags: tagsTable})}]);
    variants.set('epoch', ([36, 35] as const).map(epoch => ({choice: epoch + '-bit 2026 clock', apply: c => ({...c, epoch})})));
    variants.set('corners', (['prefix', 'adaptive'] as const).map(corners => ({choice: corners, apply: c => ({...c, corners})})));
  }

  const score = (compression: Compression): [number, number] => {
    const mode = {mode: 'domain', profile: {...profile, compression}} as const;
    let standalone = 0, shared = 0;
    for (const row of rows) {
      standalone += encodeLayout(type, row.record, mode, 0).bytes.length;
      shared += encodeLayout(type, row.record, mode, 1, row.contexts[1]).bytes.length;
    }
    return [standalone, shared];
  };
  const sum = (pair: [number, number]) => pair[0] + pair[1];
  const choices = new Map<Idea, Mutation>();
  const build = (except?: Idea) => [...choices].reduce<Compression>((c, [idea, variant]) =>
    idea === except ? c : variant.apply(c), {});
  // Coordinate descent on complete padded packets. Every accepted move saves bytes.
  // A second sweep can pick up interactions between representations.
  const astra = score({});
  let current = astra;
  for (let pass = 0; pass < 4; pass++) {
    let changed = false;
    for (const [idea, options] of variants) {
      const other = build(idea);
      const was = choices.get(idea);
      let best = was;
      let bestScore = current;
      const candidates: (Mutation | undefined)[] = was ? [undefined, ...options] : options;
      for (const variant of candidates) {
        if (variant === was) continue;
        const candidate = score(variant ? variant.apply(other) : other);
        if (sum(candidate) < sum(bestScore) || (sum(candidate) === sum(bestScore) && !variant && best)) {
          best = variant;
          bestScore = candidate;
        }
      }
      if (best === was) continue;
      if (best) choices.set(idea, best);
      else choices.delete(idea);
      changed = true;
      current = bestScore;
    }
    if (!changed) break;
  }
  for (const idea of choices.keys()) {
    const without = score(build(idea));
    if (sum(without) <= sum(current)) {
      choices.delete(idea);
      current = without;
    }
  }

  const trials = [...variants].flatMap(([idea, options]) => options.map(({choice, apply}) => {
    const selected = choices.get(idea);
    const kept = selected?.choice === choice;
    const alternate = kept ? build(idea) : apply(build(idea));
    const alt = score(alternate);
    const alone = score(apply({}));
    const astraSaved: [number, number] = [astra[0] - alone[0], astra[1] - alone[1]];
    const trainingSaved: [number, number] = kept ? [alt[0] - current[0], alt[1] - current[1]]
      : [current[0] - alt[0], current[1] - alt[1]];
    return {idea, choice, kept, astraSaved, trainingSaved, alternate};
  }));

  const compression = build();
  const numbers = compression.numbers;
  if (numbers) {
    const active: Tables = {};
    for (const [kind, table] of Object.entries(tables)) {
      const used = {
        ...(numbers.scales && table.scale !== undefined ? {scale: table.scale} : {}),
        ...(numbers.fixed && table.grids ? {grids: table.grids} : {}),
        ...(numbers.literals && table.literals ? {literals: table.literals} : {}),
        ...(numbers.exponents && table.exponent !== undefined ? {exponent: table.exponent} : {}),
        ...(numbers.rice && table.centre !== undefined ? {centre: table.centre} : {}),
      };
      if (Object.keys(used).length) active[kind as NumKind] = used;
    }
    compression.tables = Object.keys(active).length ? active : undefined;
  }
  return { compression, trials };
}

export function train() {
  const training = corpus(trainingSeed);
  const entries = recordTypes.map(type => [type, trialLayout(type, 'exact', training.filter(e => e.type === type))] as const);
  const bounded = trialLayout('observation', 'bounded', training.filter(e => e.type === 'observation'));
  // Every RecordType is visited above.
  const layouts: Layouts = {
    exact: Object.fromEntries(entries.map(([type, r]) => [type, r.compression])) as Layouts['exact'],
    boundedObservation: bounded.compression,
  };
  const probes = entries.flatMap(([type, r]) => [
    {type, fidelity: 'exact' as const, trials: r.trials},
    ...(type === 'observation' ? [{type, fidelity: 'bounded' as const, trials: bounded.trials}] : []),
  ]);
  return { layouts, probes };
}

export function serializedLayouts(layouts: Layouts) {
  return JSON.stringify(layouts, null, 2) + '\n';
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(new URL('./fitted.json', import.meta.url), serializedLayouts(train().layouts));
  console.log('Wrote fitted.json from training seeds ' + trainingSeed + ' to ' + (trainingSeed + recordTypes.length - 1));
}
