import { writeFileSync } from 'node:fs';
import { proposedMethods, proposedName } from './d312-codec.ts';
import type { Results, Row } from './eval.ts';
import { bestMethods, methodName } from './next-codec.ts';
import { fieldsFor, html, markdown, textOf } from './next-report.ts';
import { freshText } from './realistic-corpus.ts';
import type { RecordType } from './schema.ts';
import { sizeStats } from './tail-study.ts';

type Table = {head: string[]; rows: string[][]};
type Section = {title: string; paragraphs: string[]; table?: Table; collapsed?: boolean};
const packet = 51;
const mainTypes = ['observation', 'task', 'taskQueue', 'taskStateReport'] satisfies RecordType[];
const proposed = proposedMethods.map(method => ({name: proposedName(method), label: proposedName(method)}));
const historical = [
  {name: 'Atlas exact', label: 'Atlas exact baseline'},
  ...bestMethods.map(method => ({name: methodName(method), label: 'Previous next best ' + method.fidelity
    + (method.fields === 'current' ? ' (current IDs)' : ' (historical flat IDs)')})),
];
const methods = [...historical, ...proposed];
const tailHead = ['Layout', 'Observation', 'Task', 'Task queue', 'Task state report'];

function summary(stats: ReturnType<typeof sizeStats>) {
  return [stats.pct.toFixed(1) + '%', stats.p95, stats.max, stats.packets].join(' / ');
}

function inventoryFields(example: Results['examples'][number]) {
  const record = example.record as Record<string, unknown>;
  if (example.type === 'observation') return [record.sensor, record.detectedKind, fieldsFor(example)].join(', ');
  if (example.type === 'taskStateReport') return String(record.state) + ', Task ID';
  if (example.type === 'command') return String(record.name);
  return fieldsFor(example);
}

function textInfo(examples: Results['examples'], key: 'description' | 'reason') {
  const lengths = examples.flatMap(e => {
    if (e.source !== 'generated') return [];
    const value = (e.record as Record<string, unknown>)[key];
    return typeof value === 'string' ? [Array.from(value).length] : [];
  }).sort((a, b) => a - b);
  const p50 = lengths[Math.floor(lengths.length / 2)];
  const p95 = lengths[Math.ceil(lengths.length * .95) - 1];
  return [lengths[0], p50, p95, lengths.at(-1)].join(' / ');
}

function sections(r: Results, failures: number): Section[] {
  const roundTrips = r.rows.length + r.tail.rows.length + r.next.rows.length + r.d312.rows.length;
  const edgeChecks = r.edgeChecks + r.tail.edgeChecks + r.next.edgeChecks + r.d312.edgeChecks;
  const index = new Map<string, Map<number, Row>>(methods.map(({name}) => [name, new Map()]));
  for (const row of [...r.rows, ...r.next.rows, ...r.d312.rows]) {
    if (!row.context) index.get(row.method)?.set(row.example, row);
  }

  const samples = (type: RecordType) => r.examples.flatMap((e, i) => e.type === type ? [i] : []);
  const bytes = (name: string, i: number) => index.get(name)?.get(i)?.bytes ?? Number.NaN;
  const statistics = (name: string, type: RecordType) => sizeStats(samples(type).map(i => bytes(name, i)));
  const packetCell = (n: number) => n > packet ? n + ' B / ' + Math.ceil(n / packet) : '-';
  const inventoryHead = ['Record', 'Fields', 'Free text (characters)', ...proposed.map(m => m.label.replace('D312/D313 ', ''))];
  const otherHead = ['Record', 'Fields', 'Free text (characters)', ...historical.map(m => m.label)];
  const inventory = r.examples.map((example, i) => ({
    example, i, sizes: proposed.map(m => bytes(m.name, i)), old: historical.map(m => bytes(m.name, i)),
  }));
  const cells = (example: Results['examples'][number]) => {
    const text = textOf(example);
    return [example.name, inventoryFields(example), text === undefined ? '-' : Array.from(text).length + ' · ' + text];
  };
  const selectOversized = (filter: (sizes: number[]) => boolean) => inventory
    .filter(({sizes}) => filter(sizes))
    .sort((a, b) => Math.max(...b.sizes) - Math.max(...a.sizes) || a.i - b.i)
    .map(({example, sizes}) => [...cells(example), ...sizes.map(packetCell)]);
  const remainingBounded = selectOversized(sizes => sizes.slice(2).some(n => n > packet));
  const remainingExact = selectOversized(sizes => sizes.slice(2).every(n => n <= packet)
    && sizes.slice(0, 2).some(n => n > packet));
  const remainingHistorical = inventory.filter(({old}) => old.some(n => n > packet))
    .sort((a, b) => Math.max(...b.old) - Math.max(...a.old) || a.i - b.i)
    .map(({example, old}) => [...cells(example), ...old.map(packetCell)]);
  const joint = sizeStats(inventory.map(({sizes}) => sizes[3]));
  const withoutNewLoss = sizeStats(inventory.map(({sizes}) => sizes[0]));
  const {accuracy, queueSensitivity, textLimits, threadCounterWidths} = r.d312;
  const limit = (x: {fit: number; firstMiss: number | null}) =>
    x.fit < 0 ? 'none' : x.firstMiss === null ? '≥' + x.fit : String(x.fit);
  const limitsRows = textLimits.map(({shape, method, limits, fixture, sensor, bare, bareOversized, sampleCount}) => [
    shape, method.replace('D312/D313 ', ''), fixture + ' · ' + sensor, String(bare),
    limit(limits[2]), limits[4].fit < 0 ? 'none' : limit(limits[0]) + '–' + limit(limits[4]), bareOversized + '/' + sampleCount,
  ]);
  const n = (value = 0) => Number(value.toPrecision(5));
  const boring = r.recordTypes.filter(type => !mainTypes.some(main => type === main));
  const observationCount = samples('observation').length;

  return [
    {
      title: 'One-packet tail',
      paragraphs: [
        'Each cell gives share over 51 B / p95 bytes / maximum bytes / packets for the maximum. The table uses all fixtures and generated records (' +
          samples('observation').length + ' Observations, ' + samples('task').length + ' Tasks, ' +
          samples('taskQueue').length + ' Task queues, ' + samples('taskStateReport').length + ' Task state reports).',
        'D312/D313 rows are a proposed Protocol change. Historical flat IDs use the prior experiment’s Core-sequential thread IDs. The D312/D313 bounded rows apply D315 area corners and retain exact confidence.',
      ],
      table: {head: tailHead, rows: methods.map(({name, label}) => [label, ...mainTypes.map(type => summary(statistics(name, type)))])},
    },
    {
      title: 'Every remaining oversized record',
      paragraphs: [
        remainingBounded.length + ' records exceed 51 B in at least one D312/D313 bounded form. ' + joint.over + ' exceed it with bounded counter only across all ' +
          r.examples.length.toLocaleString('en-US') + ' records. The exact full pair has ' + withoutNewLoss.over + ' misses.',
        'Each cell gives payload bytes / packets. A dash marks a fit. The next two tables include every exact-only miss and every miss in the historical headline rows.',
      ],
      table: {head: inventoryHead, rows: remainingBounded},
    },
    {
      title: 'D312/D313 exact-only misses (' + remainingExact.length + ')', paragraphs: [],
      table: {head: inventoryHead, rows: remainingExact}, collapsed: true,
    },
    {
      title: 'Baseline and previous next best misses (' + remainingHistorical.length + ')', paragraphs: [],
      table: {head: otherHead, rows: remainingHistorical}, collapsed: true,
    },
    {
      title: 'Description length at the packet limit',
      paragraphs: [
        'For each shape and fidelity, both thread forms use the generated Observation at the median encoded size with empty text in the full-pair form. The fixture keeps its geometry, timestamp, confidence and IDs. Each probe uses a different original note from the fixture’s sensor and carries the note’s detected kind.',
        'The limit is the median longest fitting prefix before the first miss across the five longest fresh notes for that sensor, counted in Unicode characters. The range shows the smallest and largest measured limits. “None” means even empty text misses. “≥” marks a note that fit in full. These limits describe the measured fixtures and note prefixes. The bare misses column shows how many generated records still exceed one packet with their description removed.',
      ],
      table: {head: ['Shape', 'Wire form', 'Reference Observation', 'Bare B', 'Typical characters', 'Range across notes', 'Bare misses / sample'], rows: limitsRows},
    },
    {
      title: 'Non-consecutive Task ID issuance',
      paragraphs: [
        'All queue rows use the same 300 generated queues and keep their original order. The corpus allocates IDs while walking each queue, so as-issued Task IDs are consecutive by construction. The other scenarios change the numeric IDs while preserving the same queues. Queue compression work is local to each record. The shortest-form encoder chooses among absolute varints, signed gaps, consecutive runs and offsets from the minimum ID.',
      ],
      table: {head: ['Issuance scenario', 'Encoding', 'Share over / p95 B / max B / packets'],
        rows: queueSensitivity.map(s => [s.scenario, s.method === 'Combined layouts' ? 'Absolute varints' : s.method, summary(s)])},
    },
    {
      title: 'Queue stress misses using the shortest form',
      paragraphs: [],
      table: {head: ['Issuance scenario', 'Record', 'Task IDs', 'Bytes', 'Packets'], rows: queueSensitivity
        .filter(s => s.method === 'Queue shortest form').flatMap(s => s.outliers.map(row =>
          [s.scenario, row.name, String(row.count), String(row.bytes), String(Math.ceil(row.bytes / packet))]))},
      collapsed: true,
    },
    {
      title: 'ID model and measured precision',
      paragraphs: [
        'Proposed Protocol change (D312, D313). Core issues the short uint32 Asset, Task and Object IDs. It also gives each Observation maker a unique short identity. A maker allocates its own thread counter and keeps the same counter for every Observation in that thread. Keep the counter across reconnects and maker restarts for the run. Specify exhaustion before adopting uint32. A Plugin maker needs an equally unique Core-issued maker ID across the same identity space.',
        'The full pair carries unsigned varints for the maker and counter and decodes from the record alone. Counter only carries the counter and requires reliable Fieldlink sender attribution to the originating maker within the run. Relays and multi-maker streams need the full pair unless the record’s sender identity still identifies its origin. Object IDs, Task IDs and Asset IDs on their respective records remain explicit.',
        'The corpus models ' + r.d312.makers + ' Asset makers with one-byte maker IDs and starting counters of ' + r.d312.firstCounters.join(', ') +
          '. Threaded records use one-, two- and three-byte counters ' + threadCounterWidths.join(' / ') +
          ' times. Larger maker IDs increase full-pair size by the maker varint width. Edge checks include 1–5 byte values, independent makers using the same counter, and a missing or mismatched sender.',
        'D311 permits position and scalar centre rounding by at most 1/16 of the decoded bound. The decoded error can grow by at most 20% and must still enclose the original position or interval. D314 permits circular orientation change up to 0.125° when the rotated, enlarged ellipse still contains the original. D315 allows ordered area corners to move by 8 cm. Altitude bands, confidence and all unbudgeted values stay exact.',
        'Worst observed shifts were ' + n(accuracy.horizontalMetres) + ' m horizontal (conservative bound), ' + n(accuracy.altitudeMetres) +
          ' m altitude, ' + n(accuracy.rangeMetres) + ' m range, ' + n(accuracy.azimuthDegrees) + '° azimuth, ' +
          n(accuracy.elevationDegrees) + '° elevation and ' + n(accuracy.orientationDegrees) +
          '° ellipse orientation. The largest error-growth factor was ' + n(accuracy.boundFactor) + '×.',
      ],
    },
    {
      title: 'Corpus and reproduction',
      paragraphs: [
        'This rerun fixes corpus realism. It uses ' + freshText.descriptions + ' fresh descriptions across ' + (observationCount - r.examples.filter(e => e.type === 'observation' && e.source === 'hand').length).toLocaleString('en-US') +
          ' generated Observations and ' + freshText.reasons + ' fresh reasons across generated failed Tasks and Task state reports. Each fresh string appears once. The prior hand-written fixtures remain comparison cases. Notes match the sensor and detected kind. Reasons match the Command when one is present.',
        'Generated text lengths (min / median / p95 / max characters) are ' + textInfo(r.examples, 'description') + ' for descriptions and ' +
          textInfo(r.examples, 'reason') + ' for failure reasons. The mix is synthetic. These are corpus maxima. The Protocol permits longer text and larger areas.',
        'The MASC text models and fitted layout tables are frozen. The legacy zstd comparator is rebuilt from the unchanged separate training seed. The new evaluation text and held-out references stay outside training. Every headline row uses the same example set.',
        'Run npm ci and npm run eval here with Node 24 and zstd. The run checked ' + roundTrips.toLocaleString('en-US') + ' round trips across legacy baselines, prior ablations and proposed methods, plus ' +
          edgeChecks.toLocaleString('en-US') + ' edge checks. ' + failures + ' round trips failed. The evaluator restores current Protocol IDs only to validate decoding against the source fixtures.',
      ],
    },
    {
      title: 'Other record types',
      paragraphs: ['Same tail metrics, using all fixtures and generated records.'],
      table: {head: ['Layout', ...boring], rows: methods.map(({name, label}) => [label, ...boring.map(type => summary(statistics(name, type)))])},
      collapsed: true,
    },
  ];
}

const escape = (s: string) => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export function writeD312Reports(results: Results, failures: number) {
  const title = 'Fieldlink codec D312/D313';
  const content = sections(results, failures);
  const md = content.map(({title, paragraphs, table, collapsed}) => [
    collapsed ? '<details><summary>' + title + '</summary>' : '## ' + title,
    ...paragraphs,
    ...(table ? [markdown(table)] : []),
    ...(collapsed ? ['</details>'] : []),
  ].join('\n\n')).join('\n\n');
  writeFileSync(new URL('./.work/d312-details.md', import.meta.url), '# ' + title + '\n\n' + md + '\n');
  const parts = content.map(({title, paragraphs, table, collapsed}) =>
    (collapsed ? '<details><summary>' + escape(title) + '</summary>' : '<section><h2>' + escape(title) + '</h2>') +
    paragraphs.map(p => '<p>' + escape(p) + '</p>').join('\n') +
    (table ? html(table) : '') + (collapsed ? '</details>' : '</section>')).join('\n');
  writeFileSync(new URL('./report.html', import.meta.url), `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><style>
:root { color-scheme:light dark; }
body { margin:24px auto 64px; max-width:1200px; padding:0 16px; font:15px/1.5 system-ui,sans-serif; }
h1 { font-size:25px; } h2 { font-size:19px; margin:26px 0 6px; }
p { max-width:90ch; margin:8px 0; }
table { width:100%; border-collapse:collapse; font-variant-numeric:tabular-nums; font-size:13px; }
th,td { border-bottom:1px solid color-mix(in srgb,currentColor 22%,transparent); padding:6px 10px; text-align:left; vertical-align:top; }
thead { background:color-mix(in srgb,currentColor 8%,transparent); }
tbody th { font-weight:550; min-width:110px; }
td { min-width:50px; }
.scroll { overflow:auto; margin:12px 0; }
details { margin:12px 0; }
summary { cursor:pointer; }
</style></head><body><h1>${title}</h1>
${parts}
</body></html>\n`);
}
