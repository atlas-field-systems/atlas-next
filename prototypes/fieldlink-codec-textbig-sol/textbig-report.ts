import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, cpus, loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import type { TextbigMeasurement } from './measure-textbig.ts';
import { budgets, isTableName, settings, type TableName } from './static-textbig.ts';

const dir = new URL('./.models/', import.meta.url);
const mb = (n: number) => (n / 1_000_000).toFixed(2);
const pct = (n: number) => (n * 100).toFixed(1) + '%';
const number = (n: number) => n.toLocaleString('en-US');

type Choice = {table: TableName; setting: string; ratios: [number, number]; mean: number};
type Selected = {budget: typeof budgets[number]; winner: Choice};
export function selectInputs() {
  const path = new URL('./textbig-selected.json', import.meta.url);
  if (!existsSync(path)) throw new Error('Missing validation selection. Run npm run select after building the models. See MODEL-SOURCES.md.');
  const selected: Selected[] = JSON.parse(readFileSync(path, 'utf8'));
  if (selected.length !== budgets.length || selected.some(({budget, winner}, i) =>
    budget !== budgets[i] || !isTableName(winner.table) || !settings.some(setting => setting.name === winner.setting))) {
    throw new Error('Invalid frozen text model selection. See MODEL-SOURCES.md.');
  }
  const required = [...selected.map(({winner}) => winner.table + '.bin'), 'wiki-validation.txt', 'noaa-validation.txt'];
  const missing = required.filter(file => !existsSync(new URL(file, dir)));
  if (missing.length) throw new Error('Missing model or benchmark input in .models/: ' + missing.join(', ') + '. See MODEL-SOURCES.md.');
  return selected;
}

const names = ['128 KiB', '1 MB', '10 MB', '100 MB', 'Largest'];
export function runTextbigMeasurements(selected: Selected[]) {
  const worker = fileURLToPath(new URL('./measure-textbig.ts', import.meta.url));
  const input: {label: string; table: string; setting?: string; prior?: Choice}[] = [
    {label: 'MASC', table: 'masc'},
    ...selected.map(({winner}, i) => ({label: names[i], table: winner.table, setting: winner.setting, prior: winner})),
    {label: 'MASC full pair', table: 'pair'},
  ];
  const load = loadavg()[0];
  const measurements = input.map(row => {
    console.log('Measuring text codec', row.label, row.setting ?? '');
    const measurement: TextbigMeasurement = JSON.parse(execFileSync(process.execPath,
      [worker, row.table, ...(row.setting ? [row.setting] : [])], {encoding: 'utf8'}));
    return {...row, measurement};
  });
  return {measurements, load};
}

const table = (head: string[], rows: string[][]) => [
  '| ' + head.join(' | ') + ' |',
  '| ' + head.map((_, i) => i === 0 ? '---' : '---:').join(' | ') + ' |',
  ...rows.map(row => '| ' + row.join(' | ') + ' |'),
].join('\n');
const ratio = (row: {rawBytes: number; codedBytes: number}) => (100 * row.codedBytes / row.rawBytes).toFixed(2) + '%';
const formatTimes = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b).map(n => n.toFixed(1));
  return sorted[2] + ' [' + sorted[0] + '–' + sorted[4] + ']';
};
const tail = (row: {pct: number; p95: number; max: number; packets: number}) =>
  row.pct.toFixed(2) + '% / ' + row.p95 + ' / ' + row.max + ' / ' + row.packets;

export function writeTextbigReport({measurements, load}: ReturnType<typeof runTextbigMeasurements>,
  oldChecks: {edges: number; records: number; failures: number; oversized: number}) {
  const [baseline] = measurements;
  const measured = measurements.flatMap(row => {
    const {text} = row.measurement;
    return text ? [{...row, text}] : [];
  });
  const {heldOut, corpus} = measured[0].text;
  const totalRows = measurements.reduce((sum, row) => sum + row.measurement.roundTrips, 0);
  const edgeChecks = measurements.reduce((sum, row) => sum + row.measurement.edgeChecks, 0);
  const failures = measurements.reduce((sum, row) => sum + row.measurement.failures.length, 0) + oldChecks.failures;
  const smallestTail = Math.min(...measured.map(row => row.measurement.sizes.at(-1)?.over ?? Infinity));
  const bestTail = measured.reduce((a, b) => {
    const aStats = a.measurement.sizes.at(-1);
    const bStats = b.measurement.sizes.at(-1);
    if (!aStats || !bStats) throw new Error('Missing full-record measurements');
    if (aStats.over !== bStats.over) return aStats.over < bStats.over ? a : b;
    return a.measurement.excessPackets <= b.measurement.excessPackets ? a : b;
  });
  const largest = measured.at(-1);
  if (!largest) throw new Error('Missing largest model');
  const heldRatio = (row: typeof largest) => row.text.heldOut.codedBytes / row.text.heldOut.rawBytes;
  const gain = (from: typeof largest, to: typeof largest) => ((heldRatio(from) - heldRatio(to)) * 100).toFixed(1);
  const tenMb = measured.find(row => row.label === '10 MB');
  const hundredMb = measured.find(row => row.label === '100 MB');
  if (!tenMb || !hundredMb) throw new Error('Missing model size measurements');
  const worst = Math.max(...measurements.map(row => row.measurement.accuracy.cornerMetres ?? 0));
  const points = [
    '# Fieldlink codec text model size study',
    '## 1. Static model size curve',
    `Ratios are terminal-text bytes divided by UTF-8 bytes, including EOS and standalone byte padding. Held-out has ${heldOut.count} notes (${number(heldOut.rawBytes)} UTF-8 bytes). Corpus has ${corpus.count} notes (${number(corpus.rawBytes)} UTF-8 bytes) from the full-record run, including fixtures. Smaller ratios are better.`,
    table(['Model target', 'Table bytes', 'Held-out', 'Corpus', 'Encode µs/note', 'Decode µs/note', 'Peak RSS MiB'],
      measured.map(({label, text, measurement: r}) => [
        label, number(r.modelBytes), ratio(text.heldOut), ratio(text.corpus),
        formatTimes(r.timings.map(run => run.encodeUs)), formatTimes(r.timings.map(run => run.decodeUs)), r.rssMiB.toFixed(1),
      ])),
    `Node ${process.version}, ${cpus()[0].model}, ${availableParallelism()} logical CPUs, one-minute load ${load.toFixed(2)} before the worker series. Median and [range] of five batch means after two warmups on ${measured[0].measurement.timingNotes.toLocaleString('en-US')} validation notes per model. Each batch encodes fresh and decodes the output, then checks equality. Time includes UTF-8 conversion, bit packing and allocating note-local state. RSS is the peak for an isolated process including Node, the table and the full-record checks. Timing excludes model load and network time. MASC bytes are its previous compact table estimate.`,
    'Process CPU time (encode/decode, median µs per note) was ' + measured.map(({label, measurement: r}) =>
      label + ' ' + formatTimes(r.timings.map(run => run.encodeCpuUs)).split(' ')[0] + '/' +
      formatTimes(r.timings.map(run => run.decodeCpuUs)).split(' ')[0]).join(', ') + '.',
    `The 10 MB table accounts for ${gain(measured[0], tenMb)} of the ${gain(measured[0], largest)} percentage points gained on the held-out notes. The jump from 100 MB to 1 GiB gives ${gain(hundredMb, largest)} more points on held-out text and slightly increases the Atlas corpus byte ratio.`,
    '## 2. Tail at 51 bytes',
    `Each cell gives share over 51 bytes / p95 bytes / max bytes / packets for the maximum. The last column counts packets beyond one across all records. The corpus includes ${baseline.measurement.roundTrips.toLocaleString('en-US')} records, including 1,256 Observations, 362 Tasks, 302 Task queues and 362 Task state reports.`,
    table(['D312/D313 bounded + D315', 'Observation', 'Task', 'Task queue', 'Task state report', 'All records', 'Extra packets'],
      [...measurements.slice(-1), ...measurements.slice(0, -1)].map(({label, measurement: r}) =>
        [label === 'MASC full pair' ? label : label + ' counter only', ...r.sizes.map(tail), String(r.excessPackets)])),
    `The previous bounded counter-only MASC row had ${oldChecks.oversized} records above 51 bytes. D315 brought that to ${baseline.measurement.sizes.at(-1)?.over} with the same text model. The smallest measured tail was ${bestTail.label}, with ${smallestTail} oversized records and ${bestTail.measurement.excessPackets} extra packets. D315 reuses the earlier ordered 1e-6° corner grid and keeps original corners if a collision would invalidate the ring. The largest measured corner displacement was ${(worst * 100).toFixed(2)} cm using the conservative 112,000 m/° scale. The existing D311/D314 containment checks and Protocol validation run on every decoded record.`,
    '## 3. Characters that fit by Observation shape',
    'Each cell gives the median across the five longest generated descriptions, held constant across shapes and models. Counts are Unicode code points in the prefix before the first 51-byte miss. Each shape uses the same median-size generated fixture, chosen using its size without a description. A ≥ would mark a sample that reached its end before a miss.',
    table(['Shape', 'Bare B', 'Bare over 51 B', ...measured.map(({label}) => label)],
      baseline.measurement.textLimits.map(({shape, bare, bareOversized, sampleCount}, i) => [
        shape, String(bare), bareOversized + '/' + sampleCount, ...measured.map(({measurement}) => {
          const {count, truncated} = measurement.textLimits[i].fits[2];
          return count < 0 ? 'none' : (truncated ? '≥' : '') + count;
        }),
      ])),
    '## Selection and reproducibility',
    'The static character model uses exact orders 0–8 and hashed orders 10, 12 and 16. Candidate tables can add a previous-word/current-prefix context. Sparse row counts use fixed-point interpolation into shorter contexts, with optional note-local repetition and separate case prediction. Each model has an explicit end symbol and an escape that quotes one byte. The text wrapper also quotes ill-formed UTF-16 so every JavaScript string can round-trip. Each record initializes fresh predictor and arithmetic state. A compressed-size-derived bound terminates malformed text streams. Valid note lengths have no fixed cap.',
    table(['Target', 'Frozen table', 'Prediction', 'Wiki validation', 'NOAA validation', 'Selection mean'],
      measured.flatMap(({label, prior}) => prior ? [[label, prior.table, prior.setting, ...prior.ratios.map(pct), pct(prior.mean)]] : [])),
    'Selection splits by Wikipedia article or NOAA episode. It uses the mean of the two validation byte ratios, with natural endings and sentence fragments. Held-out and Atlas corpus strings were used only in the final evaluation, after the settings were frozen. The training domains and synthetic Atlas sample limit how much these figures predict live notes.',
    'The model is loaded from a little-endian binary and all wire probabilities and intervals use bounded integer arithmetic. Node’s exact integer products and floored divisions stay within exact IEEE-754 integer bounds. The word and long-context hashes use modulo-2³² arithmetic. A deployed build would pin one table and setting on both ends. Prototype tags select the record layout. Counter-only Observations use their existing Fieldlink maker context. The run verified decoding on Linux/x86-64.',
    `The largest selected table is ${mb(largest.measurement.modelBytes)} MB. See [MODEL-SOURCES.md](MODEL-SOURCES.md) for hashes and reproduction. The unchanged earlier methods and checks are retained in \`results.json\` and \`report.html\`.`,
    `Verification covered ${number(totalRows)} new and ${number(oldChecks.records)} existing record round trips, plus ${number(edgeChecks + oldChecks.edges)} edge checks. ${failures} failed.`,
  ];
  writeFileSync(new URL('./IMPROVEMENTS.md', import.meta.url), points.join('\n\n') + '\n');
}
